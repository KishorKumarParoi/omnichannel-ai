# 002 — Remove Layout-Triggering `padding` and `font-size` Transitions

- **Status**: DONE
- **Commit**: `145027f`
- **Severity**: HIGH
- **Category**: Performance
- **Estimated scope**: 2 files (`workspace-ui/src/components/base/select/select.tsx`, `workspace-ui/src/styles/boardui.css`), 3 lines edited

## Problem

Both BoardUI's `Select` trigger and every `<th>` and `<td>` inside `.bui-table` transition `padding` and `font-size`. Animating `padding` or `font-size` triggers layout + paint + composite on every frame across every cell in large data tables (such as Call Logs, CRM, and Phone Numbers).

`workspace-ui/src/components/base/select/select.tsx:139` — current:
```tsx
              "transition-[background-color,border-color,box-shadow,padding,font-size] duration-200 ease",
```

`workspace-ui/src/styles/boardui.css:134-144` — current:
```css
.bui-table th {
  @apply px-3 py-2.5 text-start align-middle text-body-medium text-text-tertiary whitespace-nowrap outline-none;
  background-color: var(--color-background-secondary-default);
  border-top: 1px solid var(--color-separator-border);
  border-bottom: 1px solid var(--color-separator-border);
  transition: padding 200ms ease, font-size 200ms ease;
}
.bui-table td {
  @apply px-3 py-2.5 align-middle text-body-medium text-text-primary outline-none;
  transition: padding 200ms ease, font-size 200ms ease;
}
```

## Target

Animate only non-layout paint/composite properties (`background-color`, `border-color`, `box-shadow`) on `Select`, and remove the layout transitions entirely from `.bui-table th` and `.bui-table td`:

```tsx
              "transition-[background-color,border-color,box-shadow] duration-150 ease",
```

```css
.bui-table th {
  @apply px-3 py-2.5 text-start align-middle text-body-medium text-text-tertiary whitespace-nowrap outline-none;
  background-color: var(--color-background-secondary-default);
  border-top: 1px solid var(--color-separator-border);
  border-bottom: 1px solid var(--color-separator-border);
}
.bui-table td {
  @apply px-3 py-2.5 align-middle text-body-medium text-text-primary outline-none;
}
```

## Repo conventions to follow

- `workspace-ui/src/components/application/data-table/data-table.tsx:283` uses `"transition-[background-color,border-color,box-shadow,color] duration-150 ease"` (paint-only, no layout properties).
- `workspace-ui/src/components/ui/badge.tsx:7` uses `transition-[color,background-color,border-color,box-shadow] duration-150 ease-out`.

## Steps

1. In `workspace-ui/src/components/base/select/select.tsx:139`, replace `"transition-[background-color,border-color,box-shadow,padding,font-size] duration-200 ease"` with `"transition-[background-color,border-color,box-shadow] duration-150 ease"`.
2. In `workspace-ui/src/styles/boardui.css:139` and `:143`, delete both `transition: padding 200ms ease, font-size 200ms ease;` lines.

## Boundaries

- Do NOT touch `styles/globals.css` unless it is imported by `index.css` (currently `index.css` imports `./styles/boardui.css`, not `globals.css`).
- Do NOT alter table cell padding, typography, or border tokens.
- Do NOT add new dependencies.
- If a step doesn't match the code you find (drift since commit `145027f`), STOP and report instead of improvising.

## Verification

- **Mechanical**: Run `npm.cmd run lint` and `npm.cmd run build` in `workspace-ui/`; both must exit `0`.
- **Feel check**: Open Call Logs or CRM (and toggle `150+ rows` in the DevDataToggle):
  - Switching table density or hovering rows produces zero layout-thrash jank in Chrome DevTools Performance trace (no continuous `Recalculate Style` / `Layout` frames during transitions).
  - Hovering and focusing `Select` triggers smoothly transitions border/background in 150ms.
- **Done when**: Zero `padding` or `font-size` transitions exist in `select.tsx` or `boardui.css`, and lint + build exit `0`.
