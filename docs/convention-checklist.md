# Convention checklist

What "standard" means for the CLICS interface (spec #545). Each row is a convention of the common AI chat
products that CLICS follows, or a **deliberate deviation** from one, with the reason. Every row names the
browser check that enforces it. [DESIGN.md](../DESIGN.md) holds the visual rules and the floors; this file
holds the behaviour.

## How to read and change it

- **Check** is the id of the row's browser check, in `scripts/conventions/checks/<surface>.mjs`, where
  `<surface>` is the part before the slash. One file per surface, so tickets that build different surfaces
  never edit the same file.
- **Stance** is `follow` or `deliberate deviation`. **Reason** says why CLICS keeps the row.
- **Source** cites the product evidence, by the keys in [Sources](#sources), with the date it was checked.
- **State** is `active` (the check runs and must pass) or `pending #<ticket>` (the interface is not built
  yet; the named ticket builds it, writes the check and sets the row to `active`).
- `npm run test:conventions` reads this table and fails when a row has no check, a check has no row, a
  pending row names no ticket, or a row's state disagrees with its check (a pending row with a written check,
  or an active row whose check is still a placeholder). It then runs every active check against the Portal,
  served from `physician-ui/public` with a stub API, and the audit-dashboard, a production build served on
  :3002 with a stored session and a stub API (`scripts/conventions/lib/dashboard.mjs`), in the bundled
  Chromium, headless. A check calls the floor assertions (`scripts/conventions/lib/floors.mjs`) on every
  control it names. The dashboard's language rows read every route with no data and with the populated
  bodies of `scripts/conventions/fixtures/dashboard.mjs`, whose stored values are Thai, at 1280px and 320px.
- To change a row, change the check in the same PR.

### Which conventions count

The common ground of ChatGPT, Claude and Gemini (Open WebUI as a fourth reference). Where they differ, the
majority of ChatGPT, Claude and Gemini (two of three) wins. Where a convention could not be confirmed for
two of the three on an official help page or the live product, the row says **Unconfirmed** and makes no
product claim; by the spec's tie-break CLICS then keeps its own behaviour, which for an active row is the
behaviour on master that its check pins, and for a pending row is the behaviour the owner set in the spec
(#545), not a market claim.

Checked 2026-12-01 against official help pages and, for Gemini, the live product signed out (desktop 1280px
and a 375px touch phone). ChatGPT's live site refused the automated check and Claude needs a sign-in, so
their evidence is help pages only.

## Checklist

| Check | Convention | Stance | Reason | Surfaces | Source | State |
|---|---|---|---|---|---|---|
| `portal-shell/sidebar` | A left sidebar on every signed-in page holds the history and the navigation, its section links inside the profile console at its foot (#564); no page has its own top bar | follow | Navigation sits where every product puts it, so it is found without looking | Portal, every signed-in page | Confirmed 3/3: O2, C1, G1 (checked 2026-12-01) | active |
| `portal-shell/new-ple-top` | The new-conversation action is at the top of the sidebar | follow | Starting a case is the most common action; it is reachable from any page | Portal sidebar | Unconfirmed: Gemini live, top of the sidebar; ChatGPT (O10) and Claude (C9) name a New chat control without its place (checked 2026-12-01) | active |
| `portal-shell/history-search` | The history can be searched | follow | An old case is found by typing, not by scrolling | Portal sidebar | Confirmed 2/3: O1, G1 (checked 2026-12-01) | active |
| `portal-shell/history-manage` | Conversations can be renamed, deleted and grouped from the sidebar | follow | Keeps what the old home page offered (folders, rename, move, delete) where products put it | Portal sidebar | Confirmed 2/3: rename and delete C1, G1; grouping O8, C6, G7 (checked 2026-12-01) | active |
| `portal-shell/profile-menu` | A profile button at the bottom left opens the profile console, which holds theme, AI usage and sign out; the language switch is in it too (`portal-language/switch-in-profile`), and #564 adds the email, Edit profile and the section links (`portal-shell/console-order`) | follow | Account controls sit where products put them | Portal sidebar | Unconfirmed: C2 (profile icon in the lower left); Gemini live signed out shows Settings at the bottom left, not a profile menu; ChatGPT not found (checked 2026-12-01) | active |
| `portal-shell/collapse` | The sidebar collapses to a rail that keeps New PLE and the avatar button (`portal-shell/rail-avatar`), and stays collapsed after a reload | follow | Gives the conversation the full width on demand | Portal sidebar | Unconfirmed: Gemini live (Close sidebar); G1 partial; ChatGPT and Claude not found (checked 2026-12-01) | active |
| `portal-shell/phone-drawer` | On a phone the sidebar opens as an overlay drawer that traps focus and closes on Escape and a backdrop tap | follow | The sidebar must not squeeze the chat on a phone | Portal sidebar, phone width | Unconfirmed: Gemini live (overlay, Escape closes); O2 and G6 describe the app menu only (checked 2026-12-01) | active |
| `portal-shell/skip-link` | The shell has a main landmark and a skip link to it | follow | Keyboard and screen-reader users reach the page content first | Portal, every signed-in page | WCAG 2.2 SC 2.4.1, W1 (checked 2026-12-01); not a product convention | active |
| `portal-shell/console-links` | The section links (Progress, Identity, Payments, Manual, and Audit for an account that can audit) are in the profile console, not the sidebar body; the page being read is marked | follow | The sidebar holds only the physician's cases, as in the products; the links stay one click from any page | Portal profile console | Unconfirmed: C2 (profile icon in the lower left), as for `portal-shell/profile-menu`; no product page found that lists section links there. The owner's decision on #564 | active |
| `portal-shell/console-order` | The profile console reads, top to bottom: the account email, the avatar with the shown name and specialty · position, Edit profile, the section links, theme and view then language, the AI allowance, Link Google and Request auditor rights, Sign out | follow | One console, as Claude's account menu: email on top, profile, menu rows, then sign out; nothing the menu held is lost | Portal profile console | Unconfirmed: C2 (profile icon in the lower left); the order is the owner's, spec #564 | active |
| `portal-shell/console-name` | A long shown name wraps to two lines in the console, then an ellipsis, and is one line with an ellipsis in the profile button; it is stored data, never translated, and with no display name the registered name follows the language | follow | A long name stays readable where there is room and never breaks the button | Portal profile button, profile console | Not a product convention: spec #564 | active |
| `portal-shell/console-dialog` | The profile console is a dialog: Tab and Shift+Tab stay inside it, Escape and a click outside close it and give focus back to its button, and it scrolls when taller than the screen | follow | Keyboard users never lose their place, and Sign out is always reachable on a phone | Portal profile console, 1280px and 320x568 | WAI-ARIA modal dialog pattern, W3; not a product convention | active |
| `portal-shell/usage-ring` | A small ring inside the profile button shows how much of the AI allowance is used, in the meter's figure and colours (green, amber from 80%, red when full), with no number in it; the figure is in the button's name and tooltip; it follows a chat turn with at most one /auth/me read and without polling, on the start screen and the chat page; its colours hold 3:1 on the sidebar and on the button's hover background | follow | The allowance is seen at a glance without opening anything, and is never colour-only | Portal profile button | Not a product convention: the owner's decision on #564 | active |
| `portal-shell/rail-avatar` | The collapsed rail keeps a 44px avatar button at its foot, the usage ring around it (3:1 on the sidebar), the initials at the text floor and 4.5:1, that opens the same console on screen with every control reachable; measured at 1280px and at 320px in the computer view (`clics_view=desktop`), in both themes, Thai and English | follow | The links and account stay reachable without expanding the sidebar | Portal sidebar, collapsed (computer view, any width) | Not a product convention: the owner's decision on #564 | active |
| `portal-shell/edit-profile` | Edit profile opens a dialog over the page: the photo (Choose photo, Remove photo), a display-name field with the registered name as placeholder and a counter x/60, Save and Cancel; a saved name and photo show in the sidebar, the console and the start screen's greeting without a reload; clearing the name returns to the registered name | follow | The physician is addressed as they prefer without leaving an open PLE; the registered name stays for identity checks and payments | Portal Edit profile dialog, profile console, start screen | Not a product convention: spec #564 | active |
| `portal-shell/edit-refusals` | Each refusal of the profile API shows its own line in the reader's language, following a live switch; any other answer reads the page's generic line; a file over 10 MB, or whose content (its first bytes, not its declared type) is not JPEG, PNG or WebP, is refused before it is sent | follow | The physician learns what to fix, and never reads the server's own sentence | Portal Edit profile dialog | Not a product convention: spec #564 | active |
| `portal-shell/avatar-upload` | The photo is cropped to a square and uploaded as a 256x256 JPEG re-encoded through a canvas, which drops its EXIF camera and GPS data | follow | The photo reveals nothing beyond the face and stays small enough to store in the database | Portal Edit profile dialog | Not a product convention: spec #564 | active |
| `portal-shell/avatar-fetch` | The photo is fetched with the session's Authorization header and shown as a blob URL, again only when it changes; a failed fetch keeps the photo shown and is tried again at the next /auth/me-driven render, not on a timer; with no photo the avatar shows the shown name's initials, by the rule the dashboard shares (`scripts/conventions/fixtures/initials-cases.json`), in a token colour at 4.5:1 | follow | An image tag cannot carry the bearer token, and a photo is not fetched on every redraw | Portal profile button, rail, profile console | Not a product convention: spec #564 | active |
| `start-screen/greeting-composer` | A new conversation opens on a centred greeting and one message box | follow | Starting a case looks like starting a chat | Portal start screen | Unconfirmed: Gemini live (greeting over a centred box); O10 and C9 name the box only (checked 2026-12-01) | active |
| `start-screen/example-prompts` | The start screen offers example prompts; a click fills the box and never sends | follow | Shows what a chief complaint looks like without sending an example by accident | Portal start screen | Unconfirmed: O11 names suggestions without the click behaviour; Gemini live showed none signed out; Claude not found (checked 2026-12-01) | active |
| `start-screen/counts-on-progress` | The start screen carries no statistics; the physician's Total and Passed episode counts are on the progress page (`/lpdp`), also before the first score, and read unavailable, never 0, when the list fails to load | follow | The start screen stays a greeting and a box, and the two counts the old home page showed stay one click away, in the profile console's Progress link (#564) | Portal start screen, progress page | Not a product convention: the owner's decision on #558 (2026-12-02), which moved the counts when #548 removed the home page's strip | active |
| `portal-chat/centred-column` | The conversation is one centred column | follow | Long replies stay readable on a wide screen | Portal chat | Unconfirmed: no official page found for any; Gemini live centres its message box on the start screen (checked 2026-12-01) | active |
| `portal-chat/streamed-reply` | A reply appears as it is written, a corrected reply too: the draft stays, dimmed, until the correction streams in | follow | The physician never faces a silent screen | Portal chat | Unconfirmed: O12 partial ("a response may begin while ChatGPT continues thinking"); Gemini live inconclusive; Claude not found. CLICS keeps its behaviour on master: the Portal shows a streamed reply as it arrives (checked 2026-12-01). #562 keeps a corrected draft on screen, dimmed, and streams the correction | active |
| `guest-chat/streamed-reply` | A reply appears as it is written | follow | A guest never faces a silent screen | Guest chat | Unconfirmed: O12 partial ("a response may begin while ChatGPT continues thinking"); Gemini live inconclusive; Claude not found (checked 2026-12-01). On master the guest reply came whole; #562 streams it as the Portal chat does | active |
| `portal-chat/thinking-indicator` | A thinking indicator shows from send until the first content | follow | The physician sees at once that the message was received | Portal chat | Unconfirmed: O4 (Thinking… and Generating… states); C8 shows Claude's thinking summary, not a wait indicator; Gemini live showed a Stop control at once, no indicator confirmed (checked 2026-12-01) | active |
| `portal-chat/code-copy` | Each code block has a copy button | follow | A snippet is taken without selecting text | Portal chat | Confirmed 2/3: O5, G2, Gemini live (checked 2026-12-01) | active |
| `portal-chat/reply-copy` | Each AI reply has a Copy action that copies its text | follow | Lets the physician keep a reply | Portal chat | Unconfirmed: Gemini live (Copy in the reply's action row); O3 names Copy below a reply in the ChatGPT app only; Claude not found (checked 2026-12-01). #548 rebuilt the reply's action row (Copy, Report, thumbs up, thumbs down) to the text and touch floors | active |
| `portal-chat/reply-rating` | Thumbs up and thumbs down under each AI reply; the rating can be changed or removed | follow | The physician can say whether a reply helped, as elsewhere | Portal chat | Unconfirmed for both buttons: G13 (Good response and Bad response); C10 and O9 name thumbs down only; changing a rating not found for any (checked 2026-12-01) | active |
| `portal-chat/enter-sends-desktop` | On a desktop, Enter sends and Shift+Enter adds a line | follow | The key habits of every chat box carry over | Portal chat | Unconfirmed: Gemini live (Enter sends, Shift+Enter adds a line); no official page found for any (checked 2026-12-01). CLICS keeps its behaviour on master, which is the same | active |
| `portal-chat/composer-grows` | The message box grows with its text | follow | A long clinical question stays fully visible while it is typed | Portal chat | Unconfirmed: no official page found (checked 2026-12-01). CLICS keeps its behaviour on master: the box grows to about six lines | active |
| `portal-chat/phone-enter-newline` | On a phone, Enter adds a line and only the Send button sends | deliberate deviation | Desktop Enter sends; on a phone a stray Enter would send half a message, so a phone keeps Enter for new lines | Portal chat, phone | Gemini live on a touch phone also adds a line; ChatGPT and Claude not found (checked 2026-12-01) | active |
| `portal-chat/no-edit-regenerate` | No Edit on a sent message and no Regenerate on a reply | deliberate deviation | The transcript of a PLE is scored evidence and must match what the physician saw | Portal chat | Products offer both: edit C5, G2; regenerate O4, G3; Gemini live shows Edit and Redo (checked 2026-12-01) | active |
| `portal-chat/no-stop` | No Stop control while a reply is written | deliberate deviation | A stopped reply would be stored and billed in full while the physician saw part of it; a truthful Stop is backend and research-data work outside this spec | Portal chat | Products offer it: O4, Gemini live (Stop response) (checked 2026-12-01) | active |
| `portal-chat/no-attachments-voice` | No file attachments and no voice input in the composer | deliberate deviation | Files and audio cannot pass the de-identification filter | Portal chat | Products offer both: files O7, C3, G2; voice C4, G6, Gemini live (checked 2026-12-01) | active |
| `portal-chat/no-chat-chips` | No suggestion chips inside a conversation | deliberate deviation | A suggested question would prompt the physician's scored reasoning | Portal chat | Unconfirmed that the products show them: none found on an official page, and Gemini live showed none after two replies (checked 2026-12-01) | active |
| `portal-language/one-language` | Each page shows one interface language at a time, Thai or English | follow | The reader reads one language instead of two stacked ones | Portal, every page but Booth | Confirmed 2/3: one chosen interface language, O6, C2 (checked 2026-12-01) | active |
| `portal-language/switch-in-profile` | The language switch is in the profile console, and on the public pages | follow | Products keep the language with the account settings | Portal profile console, public pages | Confirmed 2/3: O6, C2 (settings) (checked 2026-12-01) | active |
| `portal-language/choice-remembered` | The language choice is remembered on the device and carries to the audit-dashboard | follow | The reader chooses once | Portal, every page but Booth | Confirmed 2/3: a stored setting, O6, C2 (checked 2026-12-01) | active |
| `portal-language/html-lang` | The page's `lang` attribute follows the chosen language | follow | Screen readers and line breaking use the right language | Portal, every page but Booth | WCAG 2.2 SC 3.1.1, W2 (checked 2026-12-01); not a product convention | active |
| `portal-language/reply-language-independent` | The AI's reply language does not follow the interface language | follow | Switching the interface must not change the tutoring | Portal chat | Confirmed 3/3: O6, C2, G4 (checked 2026-12-01) | active |
| `portal-language/protected-text` | The consent, privacy notice, acceptability questions and reflection prompts show the wording `physician-ui/protected-text.json` holds, taken from master `19b35bac`: a marked line shows that line, each listed line is on its page, and a line with no English there stays Thai | follow | The research instruments and the notices a physician agrees to keep the wording that was approved | Portal consent dialog, `/privacy`, `/acceptability`, `/ple-reflect` | Not a product convention: CREC082 research instruments and the PDPA notice; no product checked | active |
| `portal-language/portal-rows-in-english` | Every other active Portal row passes with the language set to English | follow | A convention holds in both languages | Portal, every page but Booth | Not a product convention: the rows above, run a second time (#550) | active |
| `dashboard-shell/sidebar` | A left sidebar, grouped by role, on every signed-in dashboard page; no top bar | follow | Staff crossing from the Portal meet the same layout | audit-dashboard, every signed-in route | Confirmed 3/3: O2, C1, G1 (checked 2026-12-01) | active |
| `dashboard-shell/profile-menu` | A profile menu at the bottom left holds theme, language and sign out; its button shows the shown name (display name, else the registered name), the profile photo or the name's initials, and the menu the account email (#564, held by the Jest tests in `audit-dashboard/__tests__/Sidebar.test.tsx`) | follow | Account controls sit where products put them | audit-dashboard sidebar | Unconfirmed: C2 only; Gemini live signed out shows Settings at the bottom left (checked 2026-12-01) | active |
| `dashboard-shell/collapse` | The sidebar collapses, and stays collapsed after a reload | follow | Wide tables and charts get the full width | audit-dashboard sidebar | Unconfirmed: Gemini live only (checked 2026-12-01) | active |
| `dashboard-shell/phone-drawer` | On a phone the sidebar is an overlay drawer that traps focus and closes on Escape and a backdrop tap | follow | The sidebar must not squeeze a page on a phone | audit-dashboard sidebar, phone width | Unconfirmed: Gemini live only (checked 2026-12-01) | active |
| `dashboard-shell/skip-link` | The shell has a main landmark and a skip link to it | follow | Keyboard and screen-reader users reach the page content first | audit-dashboard, every signed-in route | WCAG 2.2 SC 2.4.1, W1 (checked 2026-12-01); not a product convention | active |
| `auditor-discussion/composer-grows` | The discussion box grows with its text | follow | Matches the Portal chat the auditor knows | Auditor AI discussion | Unconfirmed: no official page found (checked 2026-12-01). The discussion takes the Portal chat's behaviour on master | active |
| `auditor-discussion/enter-rule` | Desktop Enter sends, Shift+Enter adds a line, phone Enter adds a line, and a visible Send button sends | follow | One Enter rule across both apps | Auditor AI discussion | Unconfirmed: Gemini live only (checked 2026-12-01). The discussion takes the Portal chat's behaviour on master | active |
| `auditor-discussion/reply-copy` | Each AI reply has a Copy action | follow | Matches the Portal chat | Auditor AI discussion | Unconfirmed: Gemini live; O3 app only (checked 2026-12-01). The discussion takes the Portal chat's Copy, which exists on master | active |
| `auditor-discussion/thinking-indicator` | A thinking indicator shows from send until the reply arrives | follow | The auditor sees at once that the question was received | Auditor AI discussion | Unconfirmed: O4 only; C8 is a thinking summary, not a wait indicator (checked 2026-12-01). The discussion takes the Portal chat's behaviour | active |
| `dashboard-language/one-language` | Each dashboard page shows one interface language at a time | follow | Reads like the Portal | audit-dashboard, every route | Confirmed 2/3: O6, C2 (checked 2026-12-01) | active |
| `dashboard-language/shared-choice` | The dashboard reads and writes the same stored language choice as the Portal | follow | Staff choose once across both apps | audit-dashboard, every route | Confirmed 2/3 for a stored setting: O6, C2; sharing it across the two apps is the spec's own decision (#545) (checked 2026-12-01) | active |
| `dashboard-language/html-lang` | The page's `lang` attribute follows the chosen language | follow | Screen readers and line breaking use the right language | audit-dashboard, every route | WCAG 2.2 SC 3.1.1, W2 (checked 2026-12-01); not a product convention | active |

## Sources

All checked 2026-12-01. "Gemini live" is gemini.google.com used signed out on that date.

- O1 https://help.openai.com/en/articles/10056348
- O2 https://help.openai.com/en/articles/8142208-using-the-chatgpt-mobile-app-classic-experience
- O3 https://help.openai.com/en/articles/7885016-chatgpt-ios-app-faq
- O4 https://help.openai.com/en/articles/7996703-troubleshooting-chatgpt-error-messages
- O5 https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt
- O6 https://help.openai.com/en/articles/8357869-how-to-change-your-language-setting-in-chatgpt
- O7 https://help.openai.com/en/articles/8555545-file-uploads-faq
- O8 https://help.openai.com/en/articles/10169521-projects-in-chatgpt
- O9 https://help.openai.com/en/articles/6783457-what-is-chatgpt
- O10 https://help.openai.com/en/articles/9125172
- O11 https://help.openai.com/en/articles/6825453-chatgpt-release-notes (14 Aug 2026 entry)
- O12 https://help.openai.com/en/articles/11909943-gpt-5-5-in-chatgpt
- C1 https://support.claude.com/en/articles/8230524-delete-or-rename-a-conversation
- C2 https://support.claude.com/en/articles/10769299-how-to-use-claude-in-your-preferred-language
- C3 https://support.claude.com/en/articles/8241126-upload-files-to-claude
- C4 https://support.claude.com/en/articles/10065434-use-dictation-on-claude-mobile
- C5 https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them
- C6 https://support.claude.com/en/articles/9519177-how-can-i-create-and-manage-projects
- C8 https://support.claude.com/en/articles/8664678-change-the-model-effort-and-thinking-settings
- C9 https://academy.claude.com/courses/claude-101/your-first-conversation-with-claude
- C10 https://support.claude.com/en/articles/8525154-claude-is-providing-incorrect-or-misleading-responses-what-s-going-on
- G1 https://support.google.com/gemini/answer/13666746
- G2 https://support.google.com/gemini/answer/13275745
- G3 https://support.google.com/gemini/answer/14262426
- G4 https://support.google.com/gemini/answer/15984485
- G6 https://support.google.com/gemini/answer/14554984
- G7 https://support.google.com/gemini/answer/15146780
- G13 https://support.google.com/gemini/answer/13275746
- W1 https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks
- W2 https://www.w3.org/WAI/WCAG22/Understanding/language-of-page
- W3 https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
