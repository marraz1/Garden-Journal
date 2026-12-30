# Screenshots (AW-49)

Page content only (no browser chrome, no OS). Taken from `public/agent/` served locally, with headless Edge driven over the DevTools protocol.

## How they were made, honestly

- **The chat reply comes from a scripted local stub, not a live model.** A throwaway local server on 127.0.0.1 answered the chat endpoint with fixed replies and the two tool calls `website_preview_care_plan` (apples and pears, 2027-03-01 to 2027-05-31) and `website_apply_care_plan`. No live model, router or real key was used.
- The key form was filled with the fake value `test-not-a-key`. The settings panel is closed in every image, so no key field or text is visible.
- **Date pinned to 2027-01-15** (the header reads "Today: January 15, 2027") by overriding `Date` in the browser before the page loaded, so the demo garden has overdue tasks and the plan is not empty. No repository file was changed for this.
- The demo garden data is synthetic. No profile names, emails or paths appear.
- In `chat-plan-preview-desktop.png` the sticky top bar was set to static for the capture so it does not overlay the tall page. Nothing else on the page was changed.

## Files

| File | Viewport | Shows |
| --- | --- | --- |
| `garden-desktop.png` | 1280x800 @1x | The garden (beds, plants, varieties) and the task list |
| `garden-mobile.png` | 390x844 @2x | The garden on a phone |
| `garden-desktop-lt.png` | 1280x800 @1x | The same garden in Lithuanian |
| `plan-preview-desktop.png` | 1280x800 @1x | The proposed care plan table (date, task, why, source) from `website_preview_care_plan` |
| `plan-preview-mobile.png` | 390x844 @2x | The same plan as cards on a phone |
| `chat-desktop.png` | 1280x800 @1x | The chat after the request "Plan my spring work for the fruit trees" and the (scripted) reply |
| `chat-mobile.png` | 390x844 @2x | The same chat on a phone |
| `chat-plan-preview-desktop.png` | 1280 wide, tall | Plan table and chat together in one image (16 tasks) |
| `confirm-dialog-desktop.png` | 1280x800 @1x | The confirmation dialog for `website_apply_care_plan` (16 tasks, "Add 16 tasks" / "Don't add") |
| `confirm-dialog-mobile.png` | 390x844 @2x | The same dialog on a phone |
