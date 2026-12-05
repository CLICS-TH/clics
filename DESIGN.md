---
version: 1.0
name: CLICS
description: The design system of CLICS, a Thai-first platform shown in Thai or English, one language at a time, where physicians reason with an AI and experts score the dialogue. A warm cream canvas, near-black ink, and a single coral accent that marks the human physician; a slate-blue treatment marks anything the AI wrote or scored, and a deep teal marks irreversible "finish" actions. Cormorant Garamond (Noto Serif Thai) is the brand voice for headings and key numbers; Inter (Noto Sans Thai) sets running text. The mark is a pulse-C, an open coral ring with an ECG spark escaping through its mouth.
source:
  portal-tokens: physician-ui/public/css/main.css
  dashboard-tokens: audit-dashboard/app/globals.css
  chart-colors: audit-dashboard/lib/chart-colors.ts
  logo: physician-ui/public/favicon.svg

colors:
  canvas: "#faf9f5"
  surface-soft: "#f5f0e8"
  surface-card: "#efe9de"
  surface-dark: "#181715"
  surface-dark-elevated: "#252320"
  ink: "#141413"
  body: "#3d3d3a"
  muted: "#6b6964"
  on-primary: "#ffffff"
  on-dark: "#faf9f5"
  hairline: "#e6dfd8"
  field-border: "#857f75"
  coral: "#cc785c"
  coral-active: "#a9583e"
  coral-text: "#a25238"
  coral-on-card: "#8f4629"
  ai-bg: "#eef2f9"
  ai-border: "#4f72ad"
  ai-text: "#2c4673"
  finish: "#2f8f7d"
  finish-active: "#1f6d5e"
  success: "#5db872"
  success-bg: "#d1f5dc"
  success-text: "#1a6630"
  warning: "#d4a017"
  warning-bg: "#fef3cd"
  warning-text: "#7a5900"
  error: "#c64545"
  error-bg: "#fde8e8"
  error-text: "#7a1c1c"
  teal-bg: "#d3f0ea"
  teal-text: "#1a6056"
  chart-human: "#b8654a"
  chart-ai: "#5b7fb9"
  chart-peer: "#8d6fc9"
  chart-threshold: "#b8741a"

colors-dark:
  canvas: "#181715"
  surface-soft: "#211f1c"
  surface-card: "#252320"
  ink: "#faf9f5"
  body: "#e4e1da"
  muted: "#a09d96"
  hairline: "#34312c"
  ai-bg: "#1b2536"
  ai-border: "#7f9fd4"
  ai-text: "#c9d9f4"

typography:
  font-display: "'Cormorant Garamond','Noto Serif Thai',Georgia,serif"
  font-body: "'Inter','Noto Sans Thai',-apple-system,BlinkMacSystemFont,sans-serif"
  font-mono: "'JetBrains Mono',ui-monospace,monospace"
  display-minimum: 24px at weight 600
  thai-body-floor: 15.36px (11.5pt)
  micro-label: 12px (9pt)

floors:
  thai-body-text: 15.36px
  micro-text: 12px
  contrast: 4.5:1
  touch-target: 44x44px at phone width

radius:
  sm: 6px
  md: 8px
  lg: 12px
  xl: 16px
  pill: 9999px
---

# CLICS design system

This document governs both front-ends: the Portal (`physician-ui/`) and the audit-dashboard
(`audit-dashboard/`). Booth Mode follows its own kiosk rules (the Booth ADRs in [docs/adr/](docs/adr/), the
files named `*-booth-*`, and [docs/BOOTH-RUNBOOK.th.md](docs/BOOTH-RUNBOOK.th.md)) and is out of its scope.
Where an interface follows or deliberately departs from the conventions of the common AI chat products, the row in [docs/convention-checklist.md](docs/convention-checklist.md) says which, and its browser
check enforces it. `DESIGN-claude.md` is an older style analysis kept for reference only.

## Floors

Every control and every line of text on either app meets these. They are measured, not eyeballed: the
checklist runner (`scripts/conventions/lib/floors.mjs`) asserts the text and touch floors on every control a
check names, with no exemption for plain links or checkboxes; contrast is pinned by the contrast tests
(`audit-dashboard` jest, `npm run test:readability`).

| Floor | Value | Measured as |
|---|---|---|
| Thai body text | 15.36px (11.5pt) | the computed font size of every visible text run that contains Thai |
| Micro text | 12px (9pt) | the smallest any text may be: timestamps, counters, captions a check declares micro |
| Contrast | 4.5:1 | WCAG AA, every text/background pair, light and dark themes |
| Touch target | 44 x 44px | at phone width, the control's hit area; a checkbox or radio counts with its label |

A floor is never met by shrinking what it measures: a control that cannot fit its label at the floor gets a
shorter label or a second line, not smaller text. A control on master that misses a floor is brought up to it by the ticket that moves or rebuilds
it (#548 did so for the chat's reply actions, which were 12px Thai).

## Overview

CLICS reads like a calm clinical journal, not a dashboard: cream paper, black ink, one warm
accent. Thai comes first; English terms of art (PLE, PIS-7, ICC) stay in Latin inline.

Colour carries meaning, never decoration:

- **Coral** (`coral`) is the human physician — their messages, their primary action, their
  scores in charts (`chart-human`). Small coral text uses `coral-text`, never bright coral.
- **Slate blue** (`ai-*`) is anything the AI produced or scored. Never coral for AI.
- **Teal** (`finish`) is the irreversible step (End & submit), so it never looks like Send.
- Status uses tinted pairs: `success-bg`/`success-text`, `warning-bg`/`warning-text`,
  `error-bg`/`error-text`.

## Colors

The canvas is `canvas`; grouped content sits on `surface-soft` or `surface-card` with a
`hairline` border. Body text is `ink` or `body`; secondary text `muted` (≥4.5:1 on every light
surface). The coral accent appears once or twice per screen: a heading rule, the key number, the
primary button. Every text/background pair clears WCAG AA 4.5:1; contrast is pinned in tests.

## Typography

The serif (`font-display`) is the brand voice for headings and key numbers, never below 24px /
600 — a thin serif on cream turns grey. Running text is `font-body`. Thai running text is never
smaller than 11.5pt; micro labels never below 9pt. Thai lines break at word boundaries only.

## Layout

Generous margins, one idea per block, cards with 12px radius and a hairline border, no heavy
shadows. Numbers are big serif figures with a small sans caption under them.

## Components

Cards (`surface-soft`, hairline, radius lg), pills for status (tinted pair, radius pill),
numbered step circles in coral, AI callouts on `ai-bg` with an `ai-border` left rule.

## Imagery and icons

Line icons, 1.5–2px stroke, in `ink` or the semantic colour of their meaning. No stock photos
of doctors; no decorative gradients. The pulse-C mark (`physician-ui/public/favicon.svg`) is
the only logo.

## Sidebar shell

Every signed-in page of both apps sits in one shell: a left sidebar and the page beside it. Defined once
per app and mounted once; no page draws its own top bar.

- Top to bottom: the logo; the primary action (new PLE in the Portal); search and history (the Portal's PLE
  list, folders kept); section links (dashboard only); the profile button, pinned to the bottom left.
- The profile button shows the avatar (the photo, else initials on a token colour) and the shown name on one
  line with an ellipsis: the display name, else the registered name in the reader's language. Stored data,
  never translated.
- Portal: the sidebar body holds only the physician's cases. The section links (Progress, Identity, Payments,
  Manual, and the auditor console link only for an account that can audit) live in the profile console.
- Portal profile console, a dialog opened by the profile button, in this order: email; avatar, shown name
  (two lines at most, then an ellipsis) and specialty · position; Edit profile; divider; the section links
  (the current page carries `aria-current`); divider; theme and view toggles, then the language switch; the
  AI allowance meter; Link Google and Request auditor role, under their own conditions; divider; Sign out. Tab
  is trapped inside; Escape or an outside click closes it and returns focus to its button. It scrolls inside
  when taller than the viewport, so Sign out is always reachable.
- Portal usage ring: about 24px at the right of the profile button and part of it (one tab stop). The same
  figure and thresholds as the allowance meter: green below 80%, amber from 80%, red when full. No number
  inside (it would fall below the text floor); the percentage and state are in the button's accessible name
  and tooltip. It follows the account after each chat turn without polling.
- Portal Edit profile: a centred dialog (full width on a phone) with the photo (Choose photo, Remove photo),
  the Display name field (registered name as placeholder, a counter n/60, empty means the registered name)
  and Save / Cancel. A chosen photo is centre-cropped to a square and re-encoded as a 256px JPEG in the
  browser, which drops its camera and location data. Focus is trapped; Escape closes it. A save updates the
  button, the console and the start screen's greeting without a reload.
- Dashboard profile menu: the email on top, then theme, view, language, the way back to the Portal (dual-role
  accounts) and sign out. No usage ring (the auditor allowance is a separate pool) and no edit dialog.
- A history entry shows only what identifies the case: title, folder, open or ended. Never a score, a criteria
  result, a token count or a study arm.
- Collapsible on desktop; the collapsed state is remembered on the device. The Portal's collapsed rail keeps a
  44px avatar button with the usage ring around it at its foot, opening the same console. At phone width the sidebar is an
  overlay drawer over the page: it traps focus, closes on Escape and on a backdrop tap, and returns focus to
  the control that opened it.
- The shell has one `main` landmark and a skip link to it. Role decides which links are drawn; it never
  replaces a guard on the page or the API.
- Sidebar surface: `surface-soft` with a `hairline` right border; the current page's link is marked by weight
  and a `coral` rule, never by colour alone.

## Chat column

The conversation is one centred column, the same width rules on the Portal chat and the auditor discussion.

- Column: centred, `max-width` about 760px of reading width, the composer aligned to it.
- Composer: rounded, grows with its text up to about six lines, then scrolls. A visible Send button with an
  accessible name. Desktop Enter sends and Shift+Enter adds a line; on a phone Enter adds a line and only Send
  sends (a deliberate deviation, see the checklist).
- From send until the first content a thinking indicator shows, in streamed and whole replies alike, and is
  announced to assistive technology once per turn.
- Replies stream as they are written where the backend streams. Rescue turns and the auditor discussion
  arrive whole.
- Under each AI reply: Copy, Report and, in the Portal, thumbs up and thumbs down (the reply rating). Code
  blocks carry their own copy button. No Edit, Regenerate, Stop, attachments, voice input or suggestion chips
  inside a conversation (deliberate deviations, see the checklist).
- Physician messages are `coral`; AI replies are slate blue (`ai-*`) with the AI chip. The case card above
  the conversation is not a message: it is a `surface-card` panel with the chief complaint, never styled as a
  bubble.

## Start screen

The signed-in home of the Portal: the place a PLE starts.

- A centred greeting (display serif, at least 24px / 600) over one composer-shaped box for the chief
  complaint, 500 characters at most, with the same Send rules as the chat composer.
- Three example sentence frames under the box. A click fills the box and moves focus into it; it never
  sends. Example frames appear here only, never inside a conversation.
- The consent dialog and every refusal the server gives (consent, identity, budget, the three-PLE limit)
  show on this screen, each with its own message, never a generic error.

## Single-language display

Each page shows one language at a time, Thai or English. Thai is the default.

- No stacked second-language label: a control, heading or message shows one language.
- The choice is stored on the device under one key that the Portal and the audit-dashboard both read, and the
  page's `lang` attribute follows it.
- Protected text (the consent dialog, the Privacy page, the acceptability survey, the reflection questions)
  shows only wording that already exists in that language; a protected line with no approved English stays
  Thai. Nothing protected is translated anew.
- Stored content (PLE titles, chief complaints, messages, names, council and specialty names) is shown as
  stored and marked as content, whatever the interface language.
- The marker (`data-content`) wraps stored text and nothing else: a label, an `aria-label` or a placeholder
  around it stays outside, and names stored data through `aria-describedby`, never by quoting it. On a text
  field the marker covers the value only. Text the server words itself (an interpretation, a reason) is
  interface text and is never marked.
- Thai script means Thai letters and marks. The baht sign and Thai digits are symbols
  (`audit-dashboard/lib/i18n/thai.ts`, the one rule the jest guard, the page scan and the API client share).
- The AI's reply language does not follow the interface language.
- English labels are often longer than Thai: a control is sized for the longer of the two, and neither wraps
  a button at 320px.
- In the Portal both languages stay in the document as a pair, `<span data-lang="th">…</span><span
  data-lang="en">…</span>` (`clicsLang.pair(th, en)` in a script), and one rule keyed on `<html lang>` shows one
  half, so a switch redraws nothing and loses no draft. An attribute takes both values (`data-label-th/-en`,
  `data-placeholder-th/-en`, `data-alt-th/-en`, `data-title-th/-en`) and `js/lang.js` writes the current one.
- Two markers, and only these, exempt an element from the one-language scan: `data-content` on stored data,
  and `data-protected="<line id>"` on a line of protected text, valid only when
  `physician-ui/protected-text.json` names that id.

## Do's and Don'ts

- Do keep coral for the human and slate blue for the AI, everywhere, including charts.
- Do state what is NOT shown as plainly as what is (small-n results carry their interval).
- Don't put bright coral text on cream at small sizes; use `coral-text`.
- Don't set Thai below the floor or break a Thai word across lines.
- Don't stack two languages in one label; show the reader's language.
- Don't use more than one accent colour per block.
