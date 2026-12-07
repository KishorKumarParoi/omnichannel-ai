# Workspace UI Animation Improvement Plans

Generated from `/improve-animations` audit at commit `145027f` (branch `feat/multi-tenant-workspace`).

## Plans

| # | Title | Severity | Category | Status |
| --- | --- | --- | --- | --- |
| [001](001-remove-command-palette-motion.md) | Remove Command Palette Open/Close and Arrow-Navigation Motion | HIGH | Purpose & frequency | DONE |
| [002](002-remove-layout-transitions.md) | Remove Layout-Triggering `padding` and `font-size` Transitions | HIGH | Performance | DONE |
| [003](003-compositor-safe-motion-primitives.md) | Make `SegmentedControl` and `WorkspaceShell` View Transitions Compositor-Safe | HIGH | Performance | DONE |
| [004](004-date-picker-motion-and-reduced-motion.md) | Fix Date Picker Popover Transitions and Reduced-Motion Support | MEDIUM | Performance & Accessibility | DONE |
| [005](005-icon-and-trigger-press-feedback.md) | Add Tactile `:active` Press Feedback to `IconButton` and DatePicker Trigger | MEDIUM | Physicality & Accessibility | DONE |
| [006](006-consolidate-easing-tokens-and-drawer-curve.md) | Consolidate Shared Easing Tokens and Align `Sheet` to Drawer Curve | MEDIUM | Cohesion & tokens | DONE |

## Recommended Execution Order & Dependencies

1. **006** first (optional foundation) — introduces `--ease-out`, `--ease-in-out`, and `--ease-drawer` in `src/index.css`. (Plans 003–005 inline the exact `cubic-bezier(0.23, 1, 0.32, 1)` value so they can also run independently in any order.)
2. **001** — highest daily-feel impact (`⌘K` Command Palette instant response).
3. **002** — removes layout-thrashing `padding` / `font-size` transitions on tables and selects.
4. **003** — eliminates main-thread `motion` 12 shorthand `x`/`y` and `width`/`height` spring frames on `SegmentedControl` and `WorkspaceShell`.
5. **004** — narrows DatePicker popover transitions and adds reduced-motion support. *(Note: both 004 and 005 edit `date-picker/shared.tsx` on non-overlapping lines — execute sequentially if running in parallel worktrees.)*
6. **005** — adds consistent `:active` press feedback to `IconButton` and DatePicker trigger.

## Executing a Plan

Each plan is self-contained and can be executed by any agent or via:
- `improve-animations execute plans/001-remove-command-palette-motion.md`
