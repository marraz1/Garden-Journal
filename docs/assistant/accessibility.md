# Assistant: accessibility and language pass (AI-24, #350)

What was checked, what was changed, and what was NOT tested. No real screen reader, real device or
real browser zoom was used for this pass: everything below is source review, jsdom tests and computed
colour values. A person still has to do the real-device checks listed at the end.

## Changed in this pass

| Area | Finding | Change |
| --- | --- | --- |
| Announcing | The conversation was `role="log"`, which is live by default: steps, the working card and each new bubble were all read out as they changed. | The log is `aria-live="off"` and `aria-busy` while a turn runs. One separate polite region (`ReplyAnnouncer`, `assistant-conversation.tsx`) gets the finished reply once (plain text, links keep their label, cut at 600 characters), a stop, or an error. History present at open is not read. Replies are not streamed word by word today; this keeps it true if they ever are. |
| Focus | The send/stop button and the message box had no visible focus; the PlanList source link had none; half-transparent rings (`ring-ring/50`) on the chat button, settings back button and key toggles. | Ring on the send/stop button, `focus-within` ring on the message form, ring on the source link, solid `ring-2 ring-ring` elsewhere. |
| Focus | Scrolling plan lists with nothing focusable (read-only plan, saved plan) could not be scrolled by keyboard. | `tabIndex={0}` on those lists, with a ring. |
| Contrast | Hover `bg-primary/90` under white text was 3.9:1 (light); error text on the muted bubble was 4.49:1 (dark); error text on its own tint was 3.9:1 (dark) and 4.3:1 (light, found by QA); the docked header button at 20% was below 3:1 for its icon. | Hover keeps `bg-primary` and adds a shadow; new additive token `--destructive-text` (light `oklch(0.50 0.19 27)`, dark `oklch(0.72 0.16 25)`) for error text on the bubble, the details box and the settings/setup error boxes; docked state at 15%. `--destructive` itself is unchanged. |
| Motion | The welcome skeleton pulsed regardless of the setting; the window, overlay and every `transition-*` did not honour reduced motion. | `motion-safe:` on every animation, `motion-reduce:transition-none` on every transition. |
| Tap area | Inline links in replies are about 21 px tall (AI-17 known limit). | Padding on an inline link cannot fix this: the padded boxes of neighbouring lines overlap, so a link with another link under it owns only about half of the area (found by QA in a real browser, so the first `py-3.5` attempt was removed). Instead every link of a reply is also listed under it as a full-width `min-h-11` row ("Links in this reply", up to 5, one per address, external ones marked as opening a new tab). The sentence keeps its inline links with a focus ring. |
| Phone sheet | Following an in-app link closes the sheet and so declines an open card silently. | The always-mounted notice region says "Change declined. The window closed, so the change was declined. Nothing was saved." and a visible card with the same words appears beside the chat button (dismissible, no badge); both clear when the window opens. The behaviour itself is unchanged. |
| Focus after a control goes away | Undo and the care plan Add button unmount when pressed, so focus fell to the page. | Both hand focus to the message box, as Confirm and Decline already did (`assistant-focus.dom.test.ts`). |
| Repeated and Undo announcements | Two identical replies in a row changed no DOM text, so the second was not announced; the Undo result was silent. | The announcer alternates a zero-width space, so each line changes the text node; Undo done, failed and refused are told through the same single region (the Undo texts are no longer live regions of their own). |
| Shared Button focus ring | The shadcn `Button` draws a 50% ring (about 2.1:1 on the light page). | One rule scoped to `[data-assistant-window]` in `globals.css` sets the solid ring colour and an offset, and switches the Button's fade and press nudge off for reduced motion. The shared Button is unchanged. |
| Copy | A stale sr-only "Available in a later update" (`assistant.comingSoon`) was read inside the window. | Removed with its key. |
| Lithuanian | `confirm.titleMany` used the `one` form without the number, so 21 read "Atlikti šį pakeitimą?". Two step sentences said "Sustota" where all others say "Sustabdyta". | `=1` for the number-less form, `one` now `Atlikti šiuos # pakeitimą?`; sentences made consistent. |

## Checks made (all automated, all in `npm test`)

- Copy in catalogs: `assistant-a11y.scan.test.ts` parses every assistant `.tsx` and fails on JSX text or on `aria-label`, `title`, `placeholder`, `alt` literals (only `https://` is allowed). Parity, unused and usage tests of the catalogs stay green. No hardcoded string was found in components or in `src/lib/assistant`; the step sentences, notice, hint and welcome text were already catalog keys. A few labels live under `errors.*` on purpose (action refusals, `assistant-conversation.tsx`, `care-plan-review.tsx`).
- Keyboard and focus: scan test requires a focus ring beside every `outline-none` (two named exceptions: the dialog surface and the message box, whose form draws the ring). The existing window tests cover Esc, focus on open, focus return, the web window not trapping Tab and the sheet being modal (`assistant-window.dom.test.ts`, `assistant-dock.dom.test.ts`, `assistant-notice` in `assistant-background.dom.test.ts`); the confirmation and review cards take focus when they appear.
- Live regions: `assistant-a11y.dom.test.ts`: the log is not live, there is exactly one live region in the conversation, nothing is announced while a turn runs or for history, the finished reply is announced once as plain text, stop and error are announced in the app language, long replies are cut.
- Step states as text: `assistant-a11y.dom.test.ts` renders every registry tool (and an unknown tool) in the five states in English and Lithuanian and requires five different sentences; the icon is `aria-hidden`; a failed step also shows the action's error sentence.
- Contrast: `assistant-contrast.test.ts` reads `--*` values from `globals.css` (light and dark), converts OKLCH to linear sRGB (calculator checked against black/white and the known #767676 pair). Translucent fills (error box, suggestion hover, spraying notice, code on the bubble, docked icon) are composited in gamma-encoded sRGB, as CSS does; the first version blended in linear light and passed one pair wrongly and requires 4.5:1 for every text pair the assistant uses (bubbles, muted text, links, error text, buttons, hint, chat button, badge, tints) and 3:1 for icons and the focus ring.
- Text size: scan test over all assistant files (no `text-xs`, `text-sm`, or an arbitrary size under 16 px); the shared `touch-targets.test.ts` guard still covers the whole of `src/`.
- Touch targets: existing assertions on the window, notice, hint, cards (`min-h-11`, `size-11`) stay; the link rows are asserted by class (`min-h-11`, `w-full`, ring) and by content (one per address, unsafe addresses never become rows). jsdom has no layout, so the real 44 px height of a row is a class check only.
- 360 px and 200% zoom: class review plus assertions (`overflow-x-hidden` on the log, `[overflow-wrap:anywhere]` on message text, `max-w-[calc(100vw-3rem)]` on the floating window, a sheet that is full width, `min-w-0` flex children, wrapping header text). This is a CSS review, not a rendering.
- Reduced motion: scan test requires `motion-safe:` before every animation utility and `motion-reduce:transition-none` in every class list that has a `transition-*`; no smooth scrolling.
- Lithuanian plurals: `assistant-lt-plurals.test.ts` (1, 2, 9, 10, 11, 21, 22, 101).

## NOT tested

- Any real screen reader (NVDA, JAWS, VoiceOver, TalkBack). Live region behaviour is asserted from the DOM only; how a given reader voices a polite region, a `role="log"` with `aria-live="off"`, or a `role="group"` focused card is unverified.
- Any real browser or device: actual layout at 360 px and 200% zoom (including the on-screen keyboard and `dvh` on phones), real focus-ring rendering, real tap accuracy on the padded inline links, forced-colors / high-contrast mode.
- Contrast of text over the page behind the translucent overlay or glass layers, and of the browser's own default link focus outline; contrast of placeholder text was assumed to be `muted-foreground` (covered above) and of input borders against the page (`--input` is about 1.2:1; WCAG 1.4.11 asks 3:1 for the edge of a control, which was left as a global token and is reported, not retuned).
- Lithuanian wording was reviewed for plural forms and consistency only; I cannot judge tone or idiom natively. Worth a native read: "Perkeliu darbą", "Sudarau priežiūros planą", "Įrašau pasirinktus darbus", the confirmation card text and the new notice sentence.
- Keyboard reaching the phone sheet's controls behind the keyboard, and the Esc key inside the settings screen on a real device.
- Show-key toggles keep a changing label together with `aria-pressed` (the state is spoken twice by some readers). Left as is.
- Hover/active states of shared shadcn primitives (`Button`, `Checkbox`) used in settings and the review card were not retuned (global).

## For a manual pass on a real device

1. Phone (360 px wide, then 200% browser zoom): open the window, send a message, check no sideways scroll and that every button is fully visible.
2. Keyboard only: open with the chat button, Tab through the header, suggestions, a card, the message box; Esc; check focus returns to the chat button.
3. Screen reader: ask a question; the reply should be read once at the end; the confirmation card should be read when it appears; follow a link on the phone with a card open and listen for the "declined" sentence.
4. Turn on "reduce motion" in the OS and confirm nothing pulses, slides or fades.
