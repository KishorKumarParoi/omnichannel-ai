# 003 — Make `SegmentedControl` and `WorkspaceShell` View Transitions Compositor-Safe

- **Status**: DONE
- **Commit**: `145027f`
- **Severity**: HIGH
- **Category**: Performance
- **Estimated scope**: 3 files (`workspace-ui/package.json` OR `segmented-control.tsx` + `WorkspaceShell.tsx`), ~25 lines edited

## Problem

`workspace-ui/package.json:30` pins `"motion": "^12.23.24"` (below `motion` `14.2`). In `motion` versions prior to `14.2`, shorthand transform props (`x`, `y`, `scale`) run on the main thread rather than the compositor, and `SegmentedControl` also springs `width` and `height` (layout properties) on every tab switch. Under heavy page renders (such as switching to a 150-row table view in `WorkspaceShell`), main-thread `y` and `layoutId` animations can drop frames.

`workspace-ui/src/components/base/segmented-control/segmented-control.tsx:131-148` — current:
```tsx
      {variant === "solid" && thumb && (
        <motion.span
          aria-hidden
          initial={false}
          animate={{
            x: thumb.left,
            y: thumb.top,
            width: thumb.width,
            height: thumb.height,
          }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { type: "spring", bounce: 0, duration: 0.32 }
          }
          className="pointer-events-none absolute left-0 top-0 rounded-md bg-segmented-control-selected-background shadow-2xs ring-1 ring-black/[0.04] dark:ring-white/[0.08]"
        />
      )}
```

`workspace-ui/src/components/workspace/WorkspaceShell.tsx:591-603` — current:
```tsx
            <motion.div
              key={`${activeWorkspace.id}:${activeSection}`}
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.14 }
                  : { type: 'spring', bounce: 0, duration: 0.28 }
              }
            >
              {children}
            </motion.div>
```

## Target

Keep `WorkspaceShell` view transitions hardware-accelerated on `motion` 12 by using full `transform` strings (`translateY(6px)` → `translateY(0px)`) with a crisp `180ms` strong ease-out (`[0.23, 1, 0.32, 1]`), and replace the main-thread `motion.span` `width`/`height` spring in `SegmentedControl` with a lightweight CSS transition (`transition-[transform,width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]`) using `translate3d(...)` so rapid clicks remain interruptible with minimal main-thread work:

```tsx
      {variant === "solid" && thumb && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 rounded-md bg-segmented-control-selected-background shadow-2xs ring-1 ring-black/[0.04] transition-[transform,width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none dark:ring-white/[0.08]"
          style={{
            transform: `translate3d(${thumb.left}px, ${thumb.top}px, 0)`,
            width: thumb.width,
            height: thumb.height,
          }}
        />
      )}
```

```tsx
            <motion.div
              key={`${activeWorkspace.id}:${activeSection}`}
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, transform: 'translateY(6px)' }
              }
              animate={{ opacity: 1, transform: 'translateY(0px)' }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.14, ease: [0.23, 1, 0.32, 1] }
                  : { duration: 0.18, ease: [0.23, 1, 0.32, 1] }
              }
            >
              {children}
            </motion.div>
```

## Repo conventions to follow

- Standard UI ease-out curve used across `ui/button.tsx:6`, `ui/dialog.tsx:54`, and `ui/dropdown-menu.tsx:41` is `cubic-bezier(0.23, 1, 0.32, 1)`.
- CSS transitions on `transform` automatically retarget from the live presentation value on rapid interruption without restarting from zero.

## Steps

1. In `workspace-ui/src/components/base/segmented-control/segmented-control.tsx`, remove the `motion` and `useReducedMotion` import (and `prefersReducedMotion` const), and replace `<motion.span ... />` at lines 131–148 with the CSS-transitioned `<span>` using `translate3d(${thumb.left}px, ${thumb.top}px, 0)`, `transition-[transform,width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]`, and `motion-reduce:transition-none`.
2. In `workspace-ui/src/components/workspace/WorkspaceShell.tsx:591-603`, replace `{ opacity: 0, y: 6 }` / `{ opacity: 1, y: 0 }` with `{ opacity: 0, transform: 'translateY(6px)' }` / `{ opacity: 1, transform: 'translateY(0px)' }` and `transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}` (or `0.14` under reduced motion).

## Boundaries

- Do NOT upgrade `motion` in `package.json` unless explicitly requested (keep zero dependency changes).
- Do NOT alter `SegmentedControl` keyboard navigation (`react-aria-components`) or `ResizeObserver` measurement logic.
- Do NOT remove the sidebar `layoutId="workspace-sidebar-active-pill"` unless a separate plan targets it.
- If a step doesn't match the code you find (drift since commit `145027f`), STOP and report instead of improvising.

## Verification

- **Mechanical**: Run `npm.cmd run lint` and `npm.cmd run build` in `workspace-ui/`; both must exit `0`.
- **Feel check**:
  - Rapidly click across `All → WhatsApp → Web → Instagram` in Conversations `SegmentedControl`: the thumb smoothly reverses mid-flight with zero jump or lag.
  - Switch rapidly between `Dashboard`, `Call Logs` (with `150+ rows`), and `Analytics`: view settles crisply in 180ms with no frame drops.
  - Toggle `prefers-reduced-motion: reduce` in DevTools Rendering panel: `SegmentedControl` snaps cleanly and view switch uses a 140ms opacity crossfade with zero vertical movement.
- **Done when**: No `motion` shorthand `x`/`y` props remain in `segmented-control.tsx` or `WorkspaceShell.tsx` `<main>`, and lint + build exit `0`.
