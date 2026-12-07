import { cn } from '@/lib/utils';

interface BrandMarkProps {
  className?: string;
  tone?: 'on-dark' | 'on-orange' | 'on-light';
}

export function BrandMark({ className, tone = 'on-dark' }: BrandMarkProps) {
  const primaryColor = tone === 'on-light' ? '#0062FF' : '#FFFFFF';
  const accentColor = tone === 'on-orange' ? '#FFFFFF' : '#09DD98';

  return (
    <svg
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={cn('size-6 shrink-0', className)}
    >
      <path
        d="M 54.8 54.8 A 103.5 103.5 0 0 1 201.2 201.2 A 12 12 0 0 1 184.2 184.2 A 79.5 79.5 0 0 0 71.8 71.8 A 12 12 0 0 1 54.8 54.8 Z"
        fill={primaryColor}
      />
      <path
        d="M 154.8 228 A 103.5 103.5 0 0 1 28 101.2 A 12 12 0 0 1 51.2 107.4 A 79.5 79.5 0 0 0 148.6 204.8 A 12 12 0 0 1 154.8 228 Z"
        fill={primaryColor}
      />
      <path
        d="M 170.1 85.9 A 59.5 59.5 0 0 1 85.9 170.1 A 11 11 0 0 1 101.5 154.5 A 37.5 37.5 0 0 0 154.5 101.5 A 11 11 0 0 1 170.1 85.9 Z"
        fill={accentColor}
      />
      <circle cx="128" cy="128" r="17" fill={primaryColor} />
    </svg>
  );
}

interface BrandBadgeProps {
  size?: 'sm' | 'md' | 'lg';
  shape?: 'circle' | 'rounded';
  className?: string;
}

export function BrandBadge({
  size = 'md',
  shape = 'circle',
  className,
}: BrandBadgeProps) {
  const sizeClass =
    size === 'sm' ? 'size-8' : size === 'lg' ? 'size-11' : 'size-10';
  const iconClass =
    size === 'sm' ? 'size-5' : size === 'lg' ? 'size-7' : 'size-6';

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-[#0062FF] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.28)]',
        shape === 'circle' ? 'rounded-full' : 'rounded-xl',
        sizeClass,
        className
      )}
    >
      <BrandMark className={iconClass} tone="on-dark" />
    </span>
  );
}

interface BrandLockupProps {
  size?: 'sm' | 'md';
  subtitle?: string;
  className?: string;
}

export function BrandLockup({
  size = 'md',
  subtitle,
  className,
}: BrandLockupProps) {
  const textClass = size === 'sm' ? 'text-lg' : 'text-xl';

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandBadge size={size === 'sm' ? 'sm' : 'md'} shape="rounded" />
      <span className="flex flex-col leading-none">
        <span className="flex items-baseline">
          <span className={cn('font-display font-bold tracking-tight text-foreground', textClass)}>
            Omni
          </span>
          <span
            className={cn('font-display font-bold tracking-tight text-[#0062FF]', textClass)}
          >
            Voice
          </span>
          <span className="ml-0.5 font-mono text-xs font-semibold text-muted-foreground">
            .chat
          </span>
        </span>
        {subtitle && (
          <span className="mt-1 font-mono text-xs text-muted-foreground">
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
}
