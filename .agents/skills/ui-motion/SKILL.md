---
name: ui-motion
description: Motion and call-state animation guidelines for the salon WebRTC studio and dashboard in web/ and public/.
---
# UI Motion Guidelines

When designing or updating animations in `web/` and `public/`:

1. **Voice call states:** Give distinct, smooth visual feedback for `idle`, `connecting`, `listening`, `thinking`, and `speaking`.
2. **Performance:** Animate only `transform` and `opacity` where possible; avoid layout-thrashing properties (`width`, `height`, `top`, `left`).
3. **Accessibility:** Wrap non-essential motion in `@media (prefers-reduced-motion: no-preference)` or provide a static fallback under `prefers-reduced-motion: reduce`.
4. **Consistency:** Keep micro-interaction durations between `150ms–300ms` with `cubic-bezier(0.22, 1, 0.36, 1)` easing.
