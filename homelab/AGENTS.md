# Rules for this plugin

- **Phone and desktop alike.** Both are used daily. Nothing may be reachable or readable by hovering alone: a hover only changes
  a colour or lifts something. A value, a word or a button is always shown; what a right click opens, a long press or a
  button opens too. Text that matters wraps; it is never cut with "…".
- **Look at both before it goes live**: about 390 px wide with touch, and a desktop, in light and dark. Scroll, tap and pinch
  with real touch events.
- **Approvals**: only the commands in `guard.ts` ask. Don't add one unasked.
- **No layout that jumps**: the Coding / Homelab switch stays at one spot on every page.
- Colours are `theme.module.css`'s (`grey-teal`, `pi-jade`, from nixfiles' `desktop/theme.nix`); none of their own elsewhere.
