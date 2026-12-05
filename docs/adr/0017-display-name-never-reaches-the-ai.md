# The display name never reaches the AI

Status: accepted 2026-12-05 (owner, spec #564).

A physician can set a **display name**: the name the Portal shows them, separate from the registered Thai and English names (`professionals.display_name`, set through `PATCH /auth/me/profile`, #565). The Portal greets them by it. No request to the AI carries it, on any route: PLE chat, guest chat, auditor discussion, the evaluator, the criteria classifier and the booth. No system prompt, message or request body names it. RIMPL, the prompts and the manifest are unchanged. "The AI remembers my name" is delivered by the Portal greeting the physician by the display name; no model request carries it.

We chose this for three reasons; the fourth point of the spec's reasoning, the rejected placeholder swap, is under Considered options:

- **The chat system prompt does not pass through the de-identification filter.** RIMPL filters the physician's messages and the transcript, not the system prompt. Any per-user text in the prompt would reach the cloud model unfiltered, against critical rule 1 (PII never leaves the on-premise RIMPL layer).
- **A per-user prompt would break the fixed set of prompt variants in the manifest.** The model manifest and the Model Lock pin a known set of system prompts. A prompt that carries a name is a different prompt for every physician, so the stimulus is no longer the same for everyone and the scored PLEs stop being comparable.
- **A name the AI writes into a reply would reach the cloud evaluator and the blinded auditors whenever the filter misses it.** A bare "หมอ…" or an untitled English name is a known miss. Once the model has said the name, the name is in the transcript that the evaluator scores and the auditor reads.

The photo follows the same rule: it lives in `profile_photos`, is returned only to its owner (`GET /auth/me/avatar`), and is sent to no model.

## Considered options

- **A reversible placeholder swap in RIMPL** (send `[DISPLAY_NAME]` to the model, swap the real name back into the reply): rejected. It is a new reversible map across four RIMPL routes. It changes the scored stimulus, because the prompt now addresses the physician. And it leaves the raw name in the stored messages, which the evaluator and the auditors read after de-identification that may miss it.
- **Put the name in the system prompt as-is**: rejected by all three reasons above.

## Consequences

- `tests/profile-privacy.test.js` (backend) drives every exported function of `services/rimpl-client.js` through its production caller with a display name and a photo set, and fails if a request URL, header or body carries the name, the field names or the photo. It enumerates the exports, so a new RIMPL call must be added to it.
- The same test drives every route in `routes/auditor.js` and `routes/booth-audits.js`, enumerated from their routers, and fails if a response carries them.
- Admin APIs that already return the whole account row may carry the display name. That is accepted, since admins already see the registered name.
- The registered names stay the legal names used by the licence check, the payout export and the purge confirmation. Only a superadmin edits them.
- The erase procedure (`services/retention.js`) nulls the display name and deletes the photo row.
- Revisit only with a new ADR, and only if a de-identification path is built for the system prompt.
