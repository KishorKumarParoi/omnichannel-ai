import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';

export const BASE_EASE = [0.22, 1, 0.36, 1] as const;

interface RevealSectionProps {
  children: ReactNode;
  className?: string;
  delay?: number;
}

export function RevealSection({ children, className = '', delay = 0 }: RevealSectionProps) {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 32 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.7, delay, ease: BASE_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
