'use client';
// Auditor AI discussion chat — appears on the post-submit reveal pane. The auditor asks an AI
// calibration tutor about the evaluation (why the AI scored a domain a certain way, where they
// diverge). Metered against the auditor's SEPARATE budget pool (POST /auditor/ples/:id/discuss).
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, REQUEST_TIMEOUT_CODE } from '@/lib/api';
import { Markdown } from './Markdown';
import { Check, Copy, SendHorizontal } from 'lucide-react';
import { BiLabel } from './BiLabel';
import { AiOutput } from './ui/ai-output';
import { StateMessage } from './ui/state-message';
import { AuditorUsageBar } from './AuditorUsageBar';
import type { ApiResult } from '@/lib/types';

type Msg = { role: string; content: string };

// The backend gives rimpl up to RIMPL_CHAT_TIMEOUT_MS (default 100000ms,
// backend/src/services/rimpl-client.js) for /audit-discuss; rimpl's own provider limit is longer
// (150s). This client timeout MUST stay above RIMPL_CHAT_TIMEOUT_MS, or the page gives up on a call
// the backend is still allowed to finish and store. If that env var is raised, raise this too.
// 130s also matches the physician portal's client limit.
export const DISCUSS_TIMEOUT_MS = 130_000;
// Within this many px of the bottom counts as "reading the latest message".
const NEAR_BOTTOM_PX = 80;

const TIMEOUT_MSG =
  'ใช้เวลานานเกินไป คำถามของคุณอาจถูกบันทึกไว้แล้ว รีเฟรชหน้าเพื่อดูการสนทนาล่าสุดก่อนส่งซ้ำ / '
  + 'This is taking too long. Your question may already have been saved — reload the page to see the latest discussion before sending again.';
const SEND_FAILED_MSG = 'ส่งไม่สำเร็จ กรุณาลองใหม่ / Could not send. Please try again.';

// The Portal's Enter rule (physician-ui/public/js/ui.js enterSends): on a fine pointer Enter sends and Shift+Enter
// adds a line; on a coarse pointer (a phone or tablet keyboard, which has no Shift+Enter) Enter adds a line and
// only Send sends. Enter that CONFIRMS an IME candidate (Thai, Japanese, …) never sends: isComposing is the
// standard flag, keyCode 229 covers browsers that fire the keydown after composition ends. Evaluated per keypress,
// so a rotation or an external keyboard that changes the primary pointer is honoured.
export const COMPOSER_TOUCH_QUERY = '(pointer: coarse)';
export function enterSends(e: { key: string; shiftKey: boolean; keyCode?: number; nativeEvent?: { isComposing?: boolean } }): boolean {
  if (e.key !== 'Enter' || e.shiftKey) return false;
  if (e.nativeEvent?.isComposing || e.keyCode === 229) return false;
  try {
    return !(typeof matchMedia === 'function' && matchMedia(COMPOSER_TOUCH_QUERY).matches);
  } catch {
    return true;
  }
}

// The composer grows with its text up to about six lines (the Portal's 168px cap), then scrolls.
const COMPOSER_MAX_PX = 168;
const THINKING = 'กำลังคิด… / Thinking…';

// Smooth scrolling is motion: honour the OS reduced-motion setting.
function scrollBehavior(): ScrollBehavior {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  } catch {
    return 'auto';
  }
}

// Under each AI reply: copies that reply's text, then says so for a moment.
function CopyReply({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    timer.current = setTimeout(() => setState('idle'), 2000);
  }
  const copied = state === 'copied';
  return (
    <>
    <button type="button" onClick={copy} data-reply-copy
      className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-base text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
      {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      {copied ? <BiLabel th="คัดลอกแล้ว" en="Copied" /> : state === 'failed' ? <BiLabel th="คัดลอกไม่สำเร็จ" en="Copy failed" /> : <BiLabel th="คัดลอก" en="Copy" />}
    </button>
    {/* Outside the button, so it does not join the button's name; present before the click, so it is read. */}
    <span role="status" className="sr-only">{copied ? 'คัดลอกแล้ว / Copied' : state === 'failed' ? 'คัดลอกไม่สำเร็จ / Copy failed' : ''}</span>
    </>
  );
}

export function AuditorChatBox({ pleId }: { pleId: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  // A failed history load must not read as "no discussion yet" (apiFetch never rejects: a failure is a
  // non-array {error} body).
  const [loadErr, setLoadErr] = useState(false);
  const [usageVersion, setUsageVersion] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  // Whether the reader is at the bottom. A reader who scrolled up to re-read an earlier answer must not
  // be yanked down when a new message lands.
  const follow = useRef(true);

  const loadDiscussion = useCallback(() => {
    apiFetch<Msg[]>(`/auditor/ples/${pleId}/discussion`)
      .then(d => { if (Array.isArray(d)) setMsgs(d); else setLoadErr(true); })
      .catch(() => setLoadErr(true));
  }, [pleId]);
  useEffect(() => { loadDiscussion(); }, [loadDiscussion]);
  // Retry is a user event, so resetting the error here is not a setState-in-effect.
  const retryLoad = () => { setLoadErr(false); loadDiscussion(); };
  // Scrolls the LIST only (scrollIntoView on a sentinel also scrolled the whole page).
  useEffect(() => {
    const el = listRef.current;
    if (!el || !follow.current) return;
    el.scrollTo?.({ top: el.scrollHeight, behavior: scrollBehavior() });
  }, [msgs.length, sending]);
  // Auto-grow: re-measured whenever the text changes (typing, a send clearing it, a failure putting it back).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, COMPOSER_MAX_PX) + 'px';
  }, [input]);
  function onListScroll() {
    const el = listRef.current;
    if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
  }

  async function send() {
    const text = input.trim();
    if (!text || sending) return;
    setErr(''); setSending(true);
    follow.current = true; // the auditor's own message always comes into view
    setMsgs(m => [...m, { role: 'auditor', content: text }]); // optimistic
    setInput('');
    try {
      const res = await apiFetch<ApiResult<{ content: string }>>(`/auditor/ples/${pleId}/discuss`, {
        method: 'POST', body: JSON.stringify({ message: text }), timeoutMs: DISCUSS_TIMEOUT_MS,
      });
      const content = (res as { content?: string })?.content;
      if (content && !(res as { error?: unknown })?.error) {
        setMsgs(m => [...m, { role: 'assistant', content }]);
        setUsageVersion(v => v + 1); // refresh the usage bar
      } else {
        // Retract the optimistic message (the turn wasn't saved) and restore the text so they can retry.
        setMsgs(m => m.slice(0, -1));
        setInput(text);
        const code = (res as { code?: string })?.code;
        // A timeout is NOT "not sent": the server may finish and store the exchange after we gave up.
        // The text is put back so nothing is lost, but nothing is re-sent for the auditor.
        setErr(code === 'budget_exceeded'
          ? 'ใช้โควตา AI ครบแล้ว — ติดต่อผู้ดูแลระบบ / AI allowance used up — contact an administrator.'
          : code === REQUEST_TIMEOUT_CODE ? TIMEOUT_MSG : SEND_FAILED_MSG);
      }
    } catch {
      setMsgs(m => m.slice(0, -1));
      setInput(text);
      setErr(SEND_FAILED_MSG);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-3 border-t pt-4">
      <h3 className="text-base font-medium">พูดคุยกับ AI เกี่ยวกับผลการประเมิน / Discuss this evaluation with AI</h3>
      <AuditorUsageBar version={usageVersion} />
      <div ref={listRef} onScroll={onListScroll} data-discussion-list
        className="flex h-[32rem] max-h-[70vh] flex-col gap-3 overflow-y-auto rounded-lg border bg-background p-3">
        {loadErr && (
          <StateMessage kind="error" className="px-3 py-2 text-sm" onRetry={retryLoad}
            title="โหลดการสนทนาก่อนหน้าไม่สำเร็จ / Could not load the earlier discussion." />
        )}
        {!loadErr && msgs.length === 0 && (
          <StateMessage kind="empty" className="py-0 text-sm"
            title={<>ถามได้ เช่น “ทำไม AI ให้คะแนนหมวด Critical Appraisal สูงกว่าฉัน?” / Ask e.g. &ldquo;Why did the AI score Critical Appraisal higher than I did?&rdquo;</>} />
        )}
        {msgs.map((m, i) => m.role === 'auditor'
          // The auditor's own words, styled like the Portal's physician message: coral, no AI chrome.
          ? <div key={i} data-msg="auditor"
              className="max-w-[85%] self-end rounded-[18px_18px_5px_18px] bg-coral-active px-4 py-3 text-primary-foreground">
              <p className="text-base whitespace-pre-wrap [overflow-wrap:anywhere]">{m.content}</p>
            </div>
          : <div key={i} data-msg="ai" className="max-w-[90%] self-start">
              <AiOutput variant="bubble" className="rounded-[18px_18px_18px_5px] px-4 py-3"><Markdown>{m.content}</Markdown></AiOutput>
              <CopyReply text={m.content} />
            </div>)}
        {sending && (
          <div data-thinking aria-hidden="true" className="flex items-center gap-2 self-start text-base text-muted-foreground">
            <span className="flex gap-1">
              <span className="size-1.5 motion-safe:animate-pulse rounded-full bg-current" />
              <span className="size-1.5 motion-safe:animate-pulse rounded-full bg-current [animation-delay:150ms]" />
              <span className="size-1.5 motion-safe:animate-pulse rounded-full bg-current [animation-delay:300ms]" />
            </span>
            {THINKING}
          </div>
        )}
      </div>
      {/* The one announcer for the wait: always mounted, so a turn is announced once when its text appears,
          rather than by a fresh live region each render (which screen readers may not hear at all). */}
      <p role="status" aria-live="polite" data-discussion-live className="sr-only">{sending ? THINKING : ''}</p>
      {err && <StateMessage kind="error" className="px-3 py-2 text-sm" title={err} />}
      <div className="flex items-end gap-2 rounded-2xl border border-field bg-background p-2 focus-within:ring-2 focus-within:ring-ring">
        <textarea ref={boxRef} rows={1} data-discussion-box aria-label="คำถามถึง AI / Your question for the AI"
          placeholder="พิมพ์คำถาม… / Type your question…" value={input}
          className="min-h-11 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2.5 text-base leading-relaxed outline-none placeholder:text-muted-foreground disabled:opacity-60"
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (enterSends(e)) { e.preventDefault(); send(); } }}
          disabled={sending} />
        <button type="button" onClick={send} disabled={sending || !input.trim()} data-discussion-send aria-label="ส่ง / Send"
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-coral-active px-4 text-base font-medium text-primary-foreground transition-colors hover:bg-coral-active/90 disabled:opacity-50">
          <SendHorizontal className="size-4" aria-hidden="true" />
          <BiLabel th="ส่ง" en="Send" />
        </button>
      </div>
    </div>
  );
}
