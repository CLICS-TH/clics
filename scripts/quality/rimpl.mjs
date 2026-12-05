// The single bridge from the tutor-reply audit into rimpl's PRODUCTION code.
//
// Everything a judgement here depends on — the system prompts, the prompt hash, the citation and ❓
// detectors, the rescue post-check, the PII filter that runs before any model sees a turn, and the
// artifact-fence strip — is IMPORTED, never copied. A copy would let the audit pass a model on rules
// production no longer applies.
//
// Package-free: CI's quality job has no npm install. Every module below loads without node_modules
// EXCEPT services/rescue.js, which requires services/ai.js (the provider registry, which pulls the
// Anthropic SDK) only so that its assessQualifying() can make a classifier call. The audit needs
// checkRescueReply — a pure function — and nothing else from that file. So ai.js is replaced in the
// require cache with a stub BEFORE rescue.js loads. The stub throws if anything ever calls it, so a
// future change that made the audit route a call through rescue.js would fail loudly rather than
// spend money or reach a model. If ai.js is already genuinely loaded in this process, it is left alone.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const aiPath = require.resolve('../../rimpl/src/services/ai.js');
if (!require.cache[aiPath]) {
  const Module = require('node:module');
  const stub = new Module(aiPath);
  stub.filename = aiPath;
  stub.loaded = true;
  const refuse = async () => {
    throw new Error('scripts/quality: rimpl services/ai.js is stubbed here — the audit never makes a call through rescue.js');
  };
  stub.exports = { callAI: refuse, embedText: refuse, ragEnabled: () => false };
  require.cache[aiPath] = stub;
}

const prompts = require('../../rimpl/src/lib/prompts.js');
const versions = require('../../rimpl/src/lib/versions.js');
const postFilter = require('../../rimpl/src/services/post-filter.js');
const pii = require('../../rimpl/src/services/pii-filter.js');
const transcript = require('../../rimpl/src/lib/transcript.js');
const rescue = require('../../rimpl/src/services/rescue.js');
// The reasoning-markup rule the local transport applies to every reply (providers/local-factory.js
// re-exports it). Package-free: lib/think-markup.js requires nothing.
const thinkMarkup = require('../../rimpl/src/lib/think-markup.js');
const turnLimits = require('../../rimpl/src/lib/turn-limits.js');
// The fast/deep chat router (services/router.js): pure, and package-free like everything above — it
// requires only Node built-ins and its keyword file. IMPORTED, so a routed audit arm runs production's
// rules, and its provenance carries the version and the keyword file's sha256.
const router = require('../../rimpl/src/services/router.js');
// The routing policy and the pinned Anthropic model id (providers/anthropic.js sends exactly this).
// Package-free: lib/provider-policy.js requires nothing.
const providerPolicy = require('../../rimpl/src/lib/provider-policy.js');

export const {
  RIMPL_SYSTEM_PROMPT_NATURAL, RIMPL_SYSTEM_PROMPT_EXAMINER, RIMPL_SYSTEM_PROMPT_RESCUE, ARTIFACT_GUIDANCE,
  // The evidence-level marker (CCME R5; setting chat_evidence_marker): the guidance per mode, its share
  // of the single corrective retry, and the one label table the prompt and the parser are built from.
  EVIDENCE_GUIDANCE, EVIDENCE_RETRY_PROMPT, EVIDENCE_LEVELS, evidenceLineFor,
  // The ONE assembly of a chat turn's system prompt (chat.js calls it; so does request.mjs).
  chatSystemPrompt,
  // The closing line of a Thai turn's last user message (chat.js buildMessages; request.mjs replicates the wiring).
  THAI_REPLY_DIRECTIVE,
  // The per-mode citation line closing every non-rescue turn, before the Thai line (same wiring).
  CITATION_DIRECTIVE,
} = prompts;
export const { promptLabel } = versions;
export const {
  hasCitation, extractSocraticQuestion, extractReferences,
  // The production language guard (#109) — ONE definition of "answered in Thai", shared with
  // scripts/probe/thai-probe.mjs. Package-free.
  thaiShare, isLanguageMismatch, isThaiMessage, stripNonProse, THAI_MIN_SHARE, MIN_JUDGED_LETTERS,
  // The evidence-marker parser chat.js checks with (one marker line outside any fence, else null), the
  // splice, the near-miss detector the splice removes with, and the placement fix (chat.js placeMarker).
  extractEvidenceLevel, findEvidenceMarkers, parseEvidenceLine, spliceEvidenceLine,
  isEvidenceStatementLine, isRemovableEvidenceStatement, findEvidenceStatements, evidenceMarkerPlaced, placeEvidenceLine,
} = postFilter;
// The marker-only call's ceiling and the optional-retry cutoff (routes/chat.js reads both from here), and
// the deep tier's ceiling (the router's larger max_tokens: reasoning tokens count against it).
export const { EVIDENCE_LINE_MAX_TOKENS, CHAT_OPTIONAL_RETRY_CUTOFF_MS, CHAT_MAX_TOKENS, CHAT_DEEP_MAX_TOKENS } = turnLimits;
export const { ANTHROPIC_MODEL } = providerPolicy;
export const { routeTurn, ROUTER_VERSION, ROUTER_LABEL, ROUTER_RULES_SHA256, ROUTER_KEYWORDS_SHA256, REASONS: ROUTER_REASONS } = router;
export const { stripPii, stripHistoryPii, deriveHintTokens, makeRegistry } = pii;
export const { stripArtifactDelimiters } = transcript;
export const { checkRescueReply, RESCUE_AFTER_EXCHANGES, MAX_RESCUE_QUESTIONS, RESCUE_RETRY_PROMPT } = rescue;
export const { stripThink, createThinkFilter } = thinkMarkup;

/** Absolute paths of the production files this module mirrors behaviour from (for drift tests). */
export const RIMPL_FILES = {
  chatRoute: require.resolve('../../rimpl/src/routes/chat.js'),
  turnLimits: require.resolve('../../rimpl/src/lib/turn-limits.js'),
  router: require.resolve('../../rimpl/src/services/router.js'),
  // The pinned Claude id is IMPORTED (ANTHROPIC_MODEL above), never read out of providers/anthropic.js.
  providerPolicy: require.resolve('../../rimpl/src/lib/provider-policy.js'),
};
