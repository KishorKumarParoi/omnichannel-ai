# 005 — Add Tactile `:active` Press Feedback to `IconButton` and DatePicker Trigger

- **Status**: DONE
- **Commit**: `145027f`
- **Severity**: MEDIUM
- **Category**: Physicality & Accessibility
- **Estimated scope**: 2 files (`workspace-ui/src/components/base/buttons/icon-button.tsx`, `workspace-ui/src/components/base/date-picker/shared.tsx`), ~6 lines edited

## Problem

BoardUI's `IconButton` and DatePicker's `triggerButtonClassName` lack `:active` scale press feedback (`scale(0.97)`) and `touch-manipulation`. Adjacent controls (`ui/button.tsx`, `BoardPillAction`, `SegmentedControlItem`) respond immediately on pointer-down, making icon-only toolbar buttons and the Dashboard `Custom range` button feel noticeably flat by comparison.

`workspace-ui/src/components/base/buttons/icon-button.tsx:55-60` — current:
```tsx
    "select-none cursor-pointer",
    "transition-[background-color,border-color,box-shadow,color] duration-150 ease",
    "outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-border-focus-ring",
    "hover:bg-background-primary-hover hover:border-border-button-hover",
    "active:bg-background-primary-active active:border-border-button-active",
    "disabled:cursor-not-allowed disabled:bg-background-primary-disabled disabled:border-border-button-default disabled:text-icon-button-disabled-foreground disabled:opacity-60 disabled:shadow-none",
```

`workspace-ui/src/components/base/date-picker/shared.tsx:313-319` — current:
```tsx
export const triggerButtonClassName = cx(
  "inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-2lg border border-border-button-default bg-background-primary-default p-2 shadow-xs outline-none",
  "transition-[background-color,border-color,box-shadow] duration-150 ease",
  "hover:bg-background-primary-hover hover:border-border-button-hover",
  "focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-border-focus-ring",
  "disabled:cursor-not-allowed disabled:bg-background-primary-disabled disabled:text-text-tertiary disabled:shadow-none",
);
```

## Target

Consistent `scale-[0.97]` pointer-down detent at `160ms cubic-bezier(0.23, 1, 0.32, 1)` with `touch-manipulation` and `motion-reduce:active:scale-100`:

```tsx
    "select-none cursor-pointer touch-manipulation",
    "transition-[transform,background-color,border-color,box-shadow,color] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)]",
    "outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-border-focus-ring",
    "hover:bg-background-primary-hover hover:border-border-button-hover",
    "active:scale-[0.97] active:bg-background-primary-active active:border-border-button-active motion-reduce:active:scale-100",
    "disabled:cursor-not-allowed disabled:active:scale-100 disabled:bg-background-primary-disabled disabled:border-border-button-default disabled:text-icon-button-disabled-foreground disabled:opacity-60 disabled:shadow-none",
```

```tsx
export const triggerButtonClassName = cx(
  "inline-flex shrink-0 cursor-pointer touch-manipulation select-none items-center gap-0.5 rounded-2lg border border-border-button-default bg-background-primary-default p-2 shadow-xs outline-none",
  "transition-[transform,background-color,border-color,box-shadow] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)]",
  "hover:bg-background-primary-hover hover:border-border-button-hover",
  "active:scale-[0.97] motion-reduce:active:scale-100",
  "focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-border-focus-ring",
  "disabled:cursor-not-allowed disabled:active:scale-100 disabled:bg-background-primary-disabled disabled:text-text-tertiary disabled:shadow-none",
);
```

## Repo conventions to follow

- `workspace-ui/src/components/ui/button.tsx:6` uses `touch-manipulation transition-[transform,color,background-color,border-color,box-shadow,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:not-aria-[haspopup]:scale-[0.97] motion-reduce:transition-colors motion-reduce:active:scale-100`.

## Steps

1. In `workspace-ui/src/components/base/buttons/icon-button.tsx:55-60`, update `styles.base` with `touch-manipulation`, `transition-[transform,background-color,border-color,box-shadow,color] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)]`, `active:scale-[0.97] motion-reduce:active:scale-100`, and `disabled:active:scale-100`.
2. In `workspace-ui/src/components/base/date-picker/shared.tsx:313-319`, update `triggerButtonClassName` with the same press feedback and `touch-manipulation`.

## Boundaries

- Do NOT modify `ui/button.tsx` or `BoardPillAction` (already compliant).
- Do NOT alter button sizing, padding, or icon dimensions.
- Do NOT add new dependencies.
- If a step doesn't match the code you find (drift since commit `145027f`), STOP and report instead of improvising.

## Verification

- **Mechanical**: Run `npm.cmd run lint` and `npm.cmd run build` in `workspace-ui/`; both must exit `0`.
- **Feel check**: Press and hold `Custom range` on Dashboard and any `IconButton` in data tables:
  - Both depress subtly to `0.97` immediately on pointer-down (before release) and spring cleanly back on pointer-up.
  - Disabled buttons do not scale on press.
  - Under `prefers-reduced-motion: reduce`, scale stays `1` while background/border state still responds.
- **Done when**: Both `icon-button.tsx` and `date-picker/shared.tsx` have `active:scale-[0.97]` + `motion-reduce:active:scale-100` + `touch-manipulation`, and lint + build exit `0`.
