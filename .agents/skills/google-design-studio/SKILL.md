---
name: google-design-studio
description: Compact Google frontend craft, modern web APIs, DESIGN.md prompt structuring, and a11y debugging checklist. Use when designing, building, or auditing UI in web/ or public/.
---

# Google Design Studio (Token-Lean Nectar)

Follow these 4 distilled rulesets when building or auditing UI in this repo:

## 1. Visual Craft (`gemini-frontend-design`)
- **Read `DESIGN.md` first:** Ground every color, surface, radius, and font in `DESIGN.md` tokens (`--bg-primary`, `--accent-cyan`, `Fraunces`, `Geist`, `Geist Mono`) — never generic AI templates or un-tokenized colors.
- **Typography & Hero Discipline:** Max 2–3 font families from `DESIGN.md`; earn the hero layout from the product brief (no filler gradient cards).
- **Calibrated Motion:** Animate only `transform` and `opacity`; respect `@media (prefers-reduced-motion: reduce)`.

## 2. Prompt Structuring (`enhance-prompt`)
- Before building from a vague request, expand it into:
  1. **Target & Platform** (e.g., mobile `390px` + desktop `1440px` web).
  2. **`DESIGN.md` System Block** (exact tokens).
  3. **Numbered Section Hierarchy** (header, hero, studio/action, proof, footer).
  4. **Preservation Rule:** Keep existing working layout/IDs intact on incremental edits.

## 3. Modern Web Platform (`modern-web-guidance`)
- Prefer native browser APIs over JS polyfills: `<dialog>`, `popover`, CSS View Transitions, scroll-driven CSS animations, `min-height: 100dvh`, `decoding="async"`, `loading="lazy"`, and `content-visibility: auto`.

## 4. Accessibility Debugging (`a11y-debugging`)
- Verify the **semantic accessibility tree** (not just visual DOM):
  - Every `<input>`/`<select>` has a matching `<label>`, `aria-label`, or `aria-labelledby`.
  - Interactive buttons/links meet **>= 44×44px** tap target size on mobile.
  - Visible `:focus-visible` outlines, full `Tab` / `Escape` keyboard navigation, and WCAG AA contrast (`>= 4.5:1` body, `>= 3:1` large text).
- Run a quick mobile (`390x844`) + desktop (`1440x900`) check for zero horizontal overflow and zero console errors before finishing.
