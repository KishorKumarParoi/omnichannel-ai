# 001 — Remove Command Palette Open/Close and Arrow-Navigation Motion

- **Status**: DONE
- **Commit**: `145027f`
- **Severity**: HIGH
- **Category**: Purpose & frequency
- **Estimated scope**: 1 file (`workspace-ui/src/components/base/command-palette/command-palette.tsx`), ~25 lines edited

## Problem

The `⌘K` Command Palette is a keyboard-initiated navigation tool in the 100+ times/day frequency tier. Every time the user presses `⌘K` / `Ctrl+K`, it currently plays a 200ms entrance/exit animation with vertical translation, scale, and 4px blur, a 150ms scrim fade, a 200ms list-height transition while typing, and a 150ms highlight-gliding transition on arrow-key movement. Power-user command palettes (like Raycast) should appear and respond instantaneously with zero animation delay.

`workspace-ui/src/components/base/command-palette/command-palette.tsx:255-266` — current:
```tsx
      <div
        aria-hidden
        className="absolute inset-0 bg-black/20 transition-opacity duration-150 ease-out group-data-[entering]/palette:opacity-0 group-data-[exiting]/palette:opacity-0"
      />
      <AriaModal
        className={cx(
          "relative flex max-h-[min(520px,76vh)] w-full max-w-[520px] flex-col outline-none",
          "transition-[opacity,translate,scale,filter] duration-200 ease-out",
          "data-[entering]:opacity-0 data-[exiting]:opacity-0",
          "motion-safe:data-[entering]:translate-y-2.5 motion-safe:data-[entering]:scale-[0.98] motion-safe:data-[entering]:blur-[4px]",
          "motion-safe:data-[exiting]:translate-y-2 motion-safe:data-[exiting]:scale-[0.98] motion-safe:data-[exiting]:blur-[3px]",
        )}
      >
```

`workspace-ui/src/components/base/command-palette/command-palette.tsx:309-321` — current:
```tsx
            <div
              ref={frameRef}
              className="relative flex min-h-0 flex-col transition-[height] duration-200 ease-out motion-reduce:transition-none"
            >
              {/* The highlight rides a track that follows the list's scroll,
                  behind the transparent list. */}
              <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
                <div ref={trackRef} className="absolute inset-x-0 top-0">
                  <div
                    ref={glowRef}
                    className="absolute top-0 left-0 rounded-2lg bg-dropdown-item-hover-background opacity-0 transition-[transform,height,width,opacity] duration-150 ease-out motion-reduce:transition-none"
                  />
                </div>
              </div>
```

## Target

Instant open, instant close, instant list resizing on keystroke, and instant highlight snapping on arrow keys:

```tsx
      <div
        aria-hidden
        className="absolute inset-0 bg-black/20"
      />
      <AriaModal
        className="relative flex max-h-[min(520px,76vh)] w-full max-w-[520px] flex-col outline-none"
      >
```

```tsx
            <div
              ref={frameRef}
              className="relative flex min-h-0 flex-col"
            >
              {/* The highlight rides a track that follows the list's scroll,
                  behind the transparent list. */}
              <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
                <div ref={trackRef} className="absolute inset-x-0 top-0">
                  <div
                    ref={glowRef}
                    className="absolute top-0 left-0 rounded-2lg bg-dropdown-item-hover-background opacity-0"
                  />
                </div>
              </div>
```

## Repo conventions to follow

- High-frequency navigation cells in `workspace-ui/src/components/base/pagination/pagination.tsx:69` explicitly omit transitions so rapid stepping never lags behind input.
- Keep `AriaModalOverlay` and React Aria keyboard behavior intact; only strip the transition/animation classes and forced-reflow animation timing.

## Steps

1. In `workspace-ui/src/components/base/command-palette/command-palette.tsx:255-266`, remove `transition-opacity duration-150 ease-out group-data-[entering]/palette:opacity-0 group-data-[exiting]/palette:opacity-0` from the scrim `<div>` and remove all `transition-[opacity,translate,scale,filter]`, `duration-200`, `data-[entering]:*`, and `data-[exiting]:*` classes from `<AriaModal>`.
2. In `workspace-ui/src/components/base/command-palette/command-palette.tsx:309-321`, remove `transition-[height] duration-200 ease-out motion-reduce:transition-none` from the `frameRef` wrapper `<div>`, and remove `transition-[transform,height,width,opacity] duration-150 ease-out motion-reduce:transition-none` from the `glowRef` highlight `<div>`.
3. In `workspace-ui/src/components/base/command-palette/command-palette.tsx:205-221`, simplify `resize(settled)` to always pass `resize(false)` (or remove the 240ms `settle` timeout) since the list no longer animates height.

## Boundaries

- Do NOT touch `WorkspaceShell.tsx` or any other modal/dialog component.
- Do NOT alter React Aria focus management, `⌘K` shortcut binding, filtering, or `ScrollFade`.
- Do NOT add new dependencies.
- If a step doesn't match the code you find (drift since commit `145027f`), STOP and report instead of improvising.

## Verification

- **Mechanical**: Run `npm.cmd run lint` (`tsc --noEmit`) and `npm.cmd run build` (`vite build`) in `workspace-ui/`; both must exit `0`.
- **Feel check**: Run the app at `http://localhost:3000/`, press `⌘K` / `Ctrl+K` and `Escape` rapidly 5 times in a row, type a query, and hold the Down Arrow key:
  - The palette appears and disappears on the exact frame the key is pressed with zero blur, slide, or fade lag.
  - Arrow-key highlight snaps cleanly from row to row without trailing behind fast key repeats.
  - Typing to filter resizes the list cleanly with no rubbery height delay.
- **Done when**: Zero open/close/height/highlight CSS transitions remain in `command-palette.tsx`, and lint + build exit `0`.
