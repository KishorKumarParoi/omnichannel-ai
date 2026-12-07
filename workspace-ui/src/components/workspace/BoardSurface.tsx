import type * as React from 'react';
import { cx } from '@/utils/cx';

export type BoardStatusTone = 'info' | 'success' | 'error' | 'warning' | 'purple' | 'neutral';
export type BoardGradientTone = 'blue' | 'orange' | 'purple' | 'pink' | 'sky' | 'emerald';
export type BoardIconComponent = React.ComponentType<{
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}>;

export interface BoardTrayCardProps
  extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: BoardIconComponent;
  iconTone?: BoardStatusTone;
  gradientTone?: BoardGradientTone;
  action?: React.ReactNode;
  /** 'tray' wraps children in rounded-2xl bg-background-secondary-default p-2;
   *  'plain' renders children inside a padded clean container;
   *  'flush' renders children edge-to-edge (e.g. BoardDataTable). */
  bodyVariant?: 'tray' | 'plain' | 'flush';
  bodyClassName?: string;
  footer?: React.ReactNode;
}

export interface BoardInnerCardProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  selected?: boolean;
}

export interface BoardInnerButtonCardProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
}

export interface BoardStatusTileProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Optional icon component; omit when rendering initials or custom children. */
  icon?: BoardIconComponent;
  initials?: string;
  children?: React.ReactNode;
  tone?: BoardStatusTone;
  gradientTone?: BoardGradientTone;
  size?: 'sm' | 'md' | 'lg';
}

export interface BoardPillActionProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'ghost' | 'secondary' | 'primary' | 'danger' | 'danger-ghost';
  size?: 'xs' | 'sm';
  iconOnly?: boolean;
  leadingIcon?: BoardIconComponent;
  trailingIcon?: BoardIconComponent;
}

export interface BoardCountBadgeProps {
  count: number | string;
  className?: string;
}

export interface BoardSectionHeaderProps {
  title: React.ReactNode;
  badge?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  as?: 'h1' | 'h2';
  className?: string;
}

export interface BoardFooterStripProps extends React.HTMLAttributes<HTMLDivElement> {}

const STATUS_TONE_CLASSES: Record<BoardStatusTone, string> = {
  info: 'bg-notification-information-background text-notification-information-foreground',
  success: 'bg-notification-success-background text-notification-success-foreground',
  error: 'bg-notification-error-background text-notification-error-foreground',
  warning: 'bg-status-orange-background text-status-orange-text',
  purple: 'bg-status-purple-background text-status-purple-text',
  neutral: 'bg-background-tertiary-default text-text-secondary',
};

const GRADIENT_TONE_CLASSES: Record<BoardGradientTone, string> = {
  blue: 'from-blue-500 to-blue-600',
  orange: 'from-orange-400 to-orange-500',
  purple: 'from-purple-500 to-purple-600',
  pink: 'from-pink-500 to-pink-600',
  sky: 'from-sky-400 to-sky-500',
  emerald: 'from-emerald-500 to-emerald-600',
};

const TILE_SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; icon: string; text: string }> = {
  sm: { box: 'size-8', icon: 'size-4', text: 'text-caption-1-semibold' },
  md: { box: 'size-10', icon: 'size-5', text: 'text-body-2-semibold' },
  lg: { box: 'size-11', icon: 'size-5', text: 'text-body-semibold' },
};

export function BoardStatusTile({
  icon: Icon,
  initials,
  children,
  tone = 'neutral',
  gradientTone,
  size = 'md',
  className,
  ...props
}: BoardStatusTileProps) {
  const sizeSpec = TILE_SIZE_CLASSES[size];
  const isGradient = gradientTone !== undefined;

  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center select-none',
        sizeSpec.box,
        isGradient
          ? cx('rounded-2lg bg-linear-to-b text-white shadow-xs', GRADIENT_TONE_CLASSES[gradientTone])
          : cx('rounded-full', STATUS_TONE_CLASSES[tone]),
        className,
      )}
      {...props}
    >
      {Icon ? (
        <Icon className={cx(sizeSpec.icon, 'shrink-0')} aria-hidden />
      ) : initials !== undefined ? (
        <span className={cx('leading-none tracking-tight uppercase tabular-nums', sizeSpec.text)}>
          {initials}
        </span>
      ) : (
        children
      )}
    </span>
  );
}

export function BoardTrayCard({
  title,
  description,
  icon,
  iconTone = 'neutral',
  gradientTone,
  action,
  bodyVariant = 'tray',
  bodyClassName,
  footer,
  className,
  children,
  ...props
}: BoardTrayCardProps) {
  const hasHeader = Boolean(title || description || icon || action);

  return (
    <section
      className={cx(
        'apple-card-sheen flex min-w-0 flex-col overflow-hidden rounded-3xl border border-border-button-default bg-notification-center-background',
        className,
      )}
      {...props}
    >
      {hasHeader && (
        <header className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-5 sm:pt-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            {icon && (
              <BoardStatusTile
                icon={icon}
                tone={iconTone}
                gradientTone={gradientTone}
                size="md"
              />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              {title && (
                <div className="min-w-0 font-display text-sm font-semibold tracking-[-0.01em] text-text-primary">
                  {title}
                </div>
              )}
              {description && (
                <div className="min-w-0 text-body-regular text-text-secondary">
                  {description}
                </div>
              )}
            </div>
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}

      {bodyVariant === 'tray' ? (
        <div className={cx('min-w-0 flex-1', hasHeader ? 'px-2 pb-2' : 'p-2')}>
          <div
            className={cx(
              'min-w-0 rounded-2xl border border-separator-border/70 bg-background-secondary-default p-2 dark:border-separator-border',
              bodyClassName,
            )}
          >
            {children}
          </div>
        </div>
      ) : bodyVariant === 'plain' ? (
        <div
          className={cx(
            'min-w-0 flex-1',
            hasHeader ? 'px-4 pb-4 sm:px-5 sm:pb-5' : 'p-4 sm:p-5',
            bodyClassName,
          )}
        >
          {children}
        </div>
      ) : (
        <div
          className={cx(
            'min-w-0 flex-1',
            hasHeader && 'border-t border-separator-border',
            bodyClassName,
          )}
        >
          {children}
        </div>
      )}

      {footer && (
        <footer className="border-t border-separator-border bg-background-secondary-default/40 px-4 py-3">
          {footer}
        </footer>
      )}
    </section>
  );
}

export function BoardInnerCard({
  interactive = false,
  selected = false,
  className,
  children,
  ...props
}: BoardInnerCardProps) {
  return (
    <div
      className={cx(
        'apple-card-sheen min-w-0 rounded-notification-card border border-separator-border/60 bg-background-primary-default px-3.5 py-3',
        interactive && 'bui-interactive-card cursor-pointer',
        selected && 'border-accent-500/40 shadow-sm ring-1 ring-accent-500',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function BoardInnerButtonCard({
  selected = false,
  type = 'button',
  className,
  children,
  ...props
}: BoardInnerButtonCardProps) {
  return (
    <button
      type={type}
      className={cx(
        'apple-card-sheen bui-interactive-card w-full min-w-0 cursor-pointer rounded-notification-card border border-separator-border/60 bg-background-primary-default px-3.5 py-3 text-start touch-manipulation outline-none transition-[transform,border-color,box-shadow,background-color] duration-100 ease-out active:scale-[0.985] motion-reduce:active:scale-100 focus-visible:ring-2 focus-visible:ring-border-focus-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
        selected && 'border-accent-500/40 shadow-sm ring-1 ring-accent-500',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

const PILL_VARIANT_CLASSES: Record<NonNullable<BoardPillActionProps['variant']>, string> = {
  ghost:
    'bg-button-ghost-background text-button-ghost-foreground hover:bg-button-ghost-hover active:bg-button-ghost-active',
  secondary:
    'border border-border-button-default bg-background-primary-default text-text-primary shadow-xs hover:bg-background-primary-hover hover:border-border-button-hover active:bg-background-primary-active',
  primary: 'relative overflow-hidden bg-button-primary text-text-white shadow-xs',
  danger: 'relative overflow-hidden bg-button-danger text-text-white shadow-xs',
  'danger-ghost':
    'bg-background-tertiary-error text-text-destructive hover:bg-status-rose-background',
};

const PILL_SIZE_CLASSES: Record<
  NonNullable<BoardPillActionProps['size']>,
  { base: string; iconOnly: string; icon: string }
> = {
  xs: { base: 'h-7 px-3 text-xs font-medium', iconOnly: 'size-7 p-0', icon: 'size-3.5' },
  sm: { base: 'h-8 px-3.5 text-xs font-medium', iconOnly: 'size-8 p-0', icon: 'size-4' },
};

export function BoardPillAction({
  variant = 'secondary',
  size = 'xs',
  iconOnly = false,
  leadingIcon: Leading,
  trailingIcon: Trailing,
  type = 'button',
  className,
  children,
  ...props
}: BoardPillActionProps) {
  const sizeSpec = PILL_SIZE_CLASSES[size];

  return (
    <button
      type={type}
      className={cx(
        'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full whitespace-nowrap select-none touch-manipulation',
        'transition-[transform,background-color,border-color,box-shadow,color] duration-100 ease-out',
        'active:scale-[0.97] motion-reduce:active:scale-100',
        'outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
        sizeSpec.base,
        iconOnly && sizeSpec.iconOnly,
        PILL_VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {Leading ? <Leading className={cx(sizeSpec.icon, 'shrink-0')} aria-hidden /> : null}
      {!iconOnly && children !== undefined && children !== null ? <span>{children}</span> : null}
      {!iconOnly && Trailing ? (
        <Trailing className={cx(sizeSpec.icon, 'shrink-0')} aria-hidden />
      ) : null}
    </button>
  );
}

export function BoardCountBadge({ count, className }: BoardCountBadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex min-w-5 shrink-0 items-center justify-center rounded-sm bg-badge-neutral-background px-1.5 py-px text-caption-1-medium text-text-secondary tabular-nums',
        className,
      )}
    >
      {count}
    </span>
  );
}

export function BoardSectionHeader({
  title,
  badge,
  description,
  actions,
  as = 'h1',
  className,
}: BoardSectionHeaderProps) {
  const Heading = as;

  return (
    <div
      className={cx(
        'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Heading
            className={cx(
              'min-w-0 font-display text-balance text-text-primary',
              as === 'h1'
                ? 'text-2xl leading-tight font-bold tracking-[-0.025em]'
                : 'text-lg leading-snug font-semibold tracking-[-0.015em]',
            )}
          >
            {title}
          </Heading>
          {badge}
        </div>
        {description && (
          <p className="min-w-0 text-body-regular text-text-secondary">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function BoardFooterStrip({ className, children, ...props }: BoardFooterStripProps) {
  return (
    <div
      className={cx(
        'flex w-full min-w-0 items-center justify-between gap-2 rounded-2lg bg-background-inner-default py-1.5 pe-2 ps-3 shadow-card',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
