# 006 — Consolidate Shared Easing Tokens and Align `Sheet` to Drawer Curve

- **Status**: DONE
- **Commit**: `145027f`
- **Severity**: MEDIUM
- **Category**: Cohesion & tokens
- **Estimated scope**: 4 files (`workspace-ui/src/index.css`, `workspace-ui/src/components/ui/sheet.tsx`, `workspace-ui/src/components/Navbar.tsx`, `workspace-ui/src/styles/theme.css`), ~20 lines edited

## Problem

Four near-identical hand-typed ease-out curves coexist across the codebase (`cubic-bezier(0.23, 1, 0.32, 1)`, `cubic-bezier(0.22, 1, 0.36, 1)`, `cubic-bezier(0.4, 0, 0.2, 1)`, and bare `ease-out`). Specifically:
- `SheetContent` uses `cubic-bezier(0.22, 1, 0.36, 1)` instead of the standard iOS-like drawer curve `cubic-bezier(0.32, 0.72, 0, 1)`.
- `Navbar` links transition color over `duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]` (too sluggish for a hover color change; hover color should be `150ms ease`).
- `Navbar` logo hover scale is `duration-300` without `@media (hover: hover) and (pointer: fine)` gating.

`workspace-ui/src/components/ui/sheet.tsx:56` — current:
```tsx
          "fixed z-50 flex flex-col gap-4 bg-popover bg-clip-padding text-sm text-popover-foreground shadow-lg transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-opacity motion-reduce:duration-150 ...
```

`workspace-ui/src/components/Navbar.tsx:82, 98, 112` — current:
```tsx
className="inline-flex rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.03] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
```
```tsx
'title-4 relative shrink-0 whitespace-nowrap transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-brand active:scale-[0.98] focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
```
```tsx
className="title-4 shrink-0 cursor-pointer whitespace-nowrap text-foreground/80 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-brand active:scale-[0.98] focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
```

## Target

1. Define three canonical motion easing tokens in `:root` inside `workspace-ui/src/index.css`:
```css
:root {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
}
```
2. Update `workspace-ui/src/components/ui/sheet.tsx:56` to use `duration-350 ease-[var(--ease-drawer)]` (iOS drawer feel).
3. Update `workspace-ui/src/components/Navbar.tsx`:
   - Line 82: `transition-transform duration-160 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:hover:scale-[1.03] active:scale-[0.98] motion-reduce:active:scale-100`
   - Lines 98 & 112: `transition-[color,transform] duration-150 ease active:scale-[0.98] motion-reduce:active:scale-100`

## Repo conventions to follow

- `workspace-ui/src/components/workspace/BoardSurface.tsx` already references CSS custom properties inside Tailwind arbitrary easing classes (`ease-[var(--ease-out-ui)]`). Defining `--ease-out`, `--ease-in-out`, and `--ease-drawer` in `src/index.css` lets every Tailwind and CSS consumer share the exact same 3 curves.

## Steps

1. In `workspace-ui/src/index.css`, add `--ease-out: cubic-bezier(0.23, 1, 0.32, 1);`, `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);`, and `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);` inside `:root`.
2. In `workspace-ui/src/components/ui/sheet.tsx:56`, replace `duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]` with `duration-350 ease-[var(--ease-drawer)]`.
3. In `workspace-ui/src/components/Navbar.tsx:82, 98, 112`, tighten link hover transitions to `duration-150 ease` and gate the logo `hover:scale-[1.03]` behind `[@media(hover:hover)_and_(pointer:fine)]` with `duration-160 ease-[var(--ease-out)]`.

## Boundaries

- Do NOT touch marketing scroll-reveal curves in `TaglineRevealSection.tsx` (marketing copy reveals are allowed longer durations).
- Do NOT change any layout, color, or spacing classes.
- Do NOT add new dependencies.
- If a step doesn't match the code you find (drift since commit `145027f`), STOP and report instead of improvising.

## Verification

- **Mechanical**: Run `npm.cmd run lint` and `npm.cmd run build` in `workspace-ui/`; both must exit `0`.
- **Feel check**:
  - Open and close the Workspace Inbox `Sheet` at 10% speed in DevTools Animations panel: verify it enters and exits smoothly with iOS-like deceleration (`cubic-bezier(0.32, 0.72, 0, 1)`).
  - Switch to the Public Landing Page (`Public Site`) and hover across `Navbar` links: color changes feel crisp (`150ms`) instead of sluggish (`300ms`).
  - Emulate a touch device in DevTools and tap the Navbar logo: no sticky hover scale remains after tap.
- **Done when**: `--ease-out`, `--ease-in-out`, and `--ease-drawer` live in `src/index.css`, `Sheet` uses `--ease-drawer`, `Navbar` links use `150ms ease`, and lint + build exit `0`.
