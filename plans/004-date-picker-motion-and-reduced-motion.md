# 004 — Fix Date Picker Popover Transitions and Reduced-Motion Support

- **Status**: DONE
- **Commit**: `145027f`
- **Severity**: MEDIUM
- **Category**: Performance & Accessibility
- **Estimated scope**: 2 files (`workspace-ui/src/components/base/date-picker/shared.tsx`, `workspace-ui/src/components/base/date-picker/date-range-picker.tsx`), ~15 lines edited

## Problem

1. `popoverClassName` in `shared.tsx` uses Tailwind's bare `transition` utility (which animates non-composited properties by default), uses built-in `ease-out` instead of the strong UI ease-out curve, and has no `motion-reduce:` handling for its `scale-95` and `blur-[2px]` entrance/exit states.
2. `DateRangePicker` range summary animates in with an overshoot curve `[0.34, 1.2, 0.64, 1]` and `y: -12`, which clashes with the crisp non-bouncy dashboard personality and ignores `prefers-reduced-motion`.

`workspace-ui/src/components/base/date-picker/shared.tsx:323-329` — current:
```tsx
export const popoverClassName = cx(
  // Above the modal layer (z-100), like the menu surfaces.
  "z-110 origin-top rounded-3xl bg-background-secondary-default shadow-dropdown",
  "transition duration-150 ease-out",
  "data-[entering]:opacity-0 data-[entering]:scale-95 data-[entering]:blur-[2px]",
  "data-[exiting]:opacity-0 data-[exiting]:scale-95 data-[exiting]:blur-[2px]",
);
```

`workspace-ui/src/components/base/date-picker/date-range-picker.tsx:162-168` — current:
```tsx
            <motion.div
              key="range-summary"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: [0.34, 1.2, 0.64, 1] }}
              className="flex items-center gap-2.5"
            >
```

## Target

Explicit `transition-[transform,opacity,filter]` with `150ms cubic-bezier(0.23, 1, 0.32, 1)` and reduced-motion opacity-only fallback on `popoverClassName`; crisp `[0.23, 1, 0.32, 1]` easing with `useReducedMotion()` and full `transform` string on `DateRangePicker`:

```tsx
export const popoverClassName = cx(
  // Above the modal layer (z-100), like the menu surfaces.
  "z-110 origin-top rounded-3xl bg-background-secondary-default shadow-dropdown",
  "transition-[transform,opacity,filter] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
  "data-[entering]:opacity-0 data-[entering]:scale-95 data-[entering]:blur-[2px]",
  "data-[exiting]:opacity-0 data-[exiting]:scale-95 data-[exiting]:blur-[2px]",
  "motion-reduce:transition-opacity motion-reduce:data-[entering]:scale-100 motion-reduce:data-[entering]:blur-0 motion-reduce:data-[exiting]:scale-100 motion-reduce:data-[exiting]:blur-0",
);
```

```tsx
            <motion.div
              key="range-summary"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, transform: "translateY(-8px)" }
              }
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, transform: "translateY(-8px)" }
              }
              transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              className="flex items-center gap-2.5"
            >
```

## Repo conventions to follow

- `workspace-ui/src/components/base/tooltip/tooltip.tsx:94-97` already implements the exact reduced-motion pattern for blur + scale popovers:
  `"transition-[transform,opacity,filter] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]"` + `"motion-reduce:transition-opacity motion-reduce:data-[entering]:scale-100 motion-reduce:data-[entering]:blur-0 motion-reduce:data-[exiting]:scale-100 motion-reduce:data-[exiting]:blur-0"`.

## Steps

1. In `workspace-ui/src/components/base/date-picker/shared.tsx:323-329`, update `popoverClassName` to use `transition-[transform,opacity,filter] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]` and add the `motion-reduce:` classes shown in Target.
2. In `workspace-ui/src/components/base/date-picker/date-range-picker.tsx`, import `useReducedMotion` from `"motion/react"`, call `const prefersReducedMotion = useReducedMotion();` inside the footer component, and replace lines 162–168 with the Target `<motion.div>` props.

## Boundaries

- Do NOT modify calendar day-cell range-selection transitions in `shared.tsx:120-139`.
- Do NOT alter date parsing, ARIA labels, or `useDismissOnOutsidePress`.
- Do NOT add new dependencies.
- If a step doesn't match the code you find (drift since commit `145027f`), STOP and report instead of improvising.

## Verification

- **Mechanical**: Run `npm.cmd run lint` and `npm.cmd run build` in `workspace-ui/`; both must exit `0`.
- **Feel check**: Open the Dashboard and click `Custom range` to open the DateRangePicker:
  - In DevTools Animations panel at 10% playback, confirm the popover scales smoothly from `origin-top` (`0.95 → 1`) with crisp deceleration and zero overshoot.
  - Select a date range and confirm the footer summary slides down smoothly without bouncing.
  - Toggle `prefers-reduced-motion: reduce` in DevTools Rendering panel and confirm both popover and range summary cross-fade in opacity with zero scale, blur, or vertical movement.
- **Done when**: Bare `transition` and `[0.34, 1.2, 0.64, 1]` are removed from `shared.tsx` and `date-range-picker.tsx`, reduced-motion is handled in both, and lint + build exit `0`.
