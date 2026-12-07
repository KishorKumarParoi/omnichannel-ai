import NumberFlow, { type Format } from '@number-flow/react';
import { useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

interface AnimatedNumberProps {
  value: number;
  format?: Format;
  prefix?: string;
  suffix?: string;
  className?: string;
}

/**
 * Animated numeric readout powered by NumberFlow (`@number-flow/react`),
 * falling back to instant text updates when `prefers-reduced-motion` is active.
 */
export function AnimatedNumber({
  value,
  format,
  prefix,
  suffix,
  className,
}: AnimatedNumberProps) {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    const formatted = new Intl.NumberFormat('en-US', format).format(value);
    return (
      <span className={cn('tabular-nums', className)}>
        {prefix}
        {formatted}
        {suffix}
      </span>
    );
  }

  return (
    <NumberFlow
      value={value}
      locales="en-US"
      format={format}
      prefix={prefix}
      suffix={suffix}
      respectMotionPreference
      className={cn('tabular-nums', className)}
    />
  );
}
