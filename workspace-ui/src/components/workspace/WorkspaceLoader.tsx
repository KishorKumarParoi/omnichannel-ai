import type { CSSProperties } from 'react';

interface WorkspaceLoaderProps {
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

const LOADER_STYLES = `
  @keyframes ov-spin-slow {
    to { transform: rotate(360deg); }
  }
  @keyframes ov-spin-reverse {
    to { transform: rotate(-360deg); }
  }
  @keyframes ov-float {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-4px); }
  }
  @keyframes ov-blink {
    0%, 44%, 52%, 100% { transform: scaleY(1); }
    48% { transform: scaleY(0.12); }
  }
  @keyframes ov-wave {
    0%, 100% { transform: scaleY(0.45); opacity: 0.7; }
    50% { transform: scaleY(1); opacity: 1; }
  }
  @keyframes ov-dot {
    0%, 80%, 100% { transform: translateY(0); opacity: 0.45; }
    40% { transform: translateY(-4px); opacity: 1; }
  }
  @media (prefers-reduced-motion: no-preference) {
    .ov-ring-outer { animation: ov-spin-slow 2.6s linear infinite; }
    .ov-ring-inner { animation: ov-spin-reverse 4.2s linear infinite; }
    .ov-bot-float { animation: ov-float 2.4s ease-in-out infinite; }
    .ov-eye { animation: ov-blink 3.8s ease-in-out infinite; transform-origin: center; }
    .ov-wave-bar { animation: ov-wave 1.05s ease-in-out infinite; transform-origin: center; }
    .ov-dot { animation: ov-dot 1.2s ease-in-out infinite; }
  }
`;

export function WorkspaceLoader({
  title = 'Warming up your workspace...',
  subtitle = 'Connecting your AI receptionist & syncing session',
  compact = false,
}: WorkspaceLoaderProps) {
  const content = (
    <div
      role="status"
      aria-live="polite"
      aria-label={title}
      className="flex flex-col items-center justify-center text-center gap-4 select-none"
    >
      <style>{LOADER_STYLES}</style>

      <div className="relative h-22 w-22 flex items-center justify-center">
        {/* Soft ambient halo */}
        <div
          aria-hidden="true"
          className="absolute inset-1 rounded-full bg-gradient-to-tr from-brand/15 via-cyan-400/10 to-brand-orange/15 blur-md"
        />

        {/* Outer orbiting gradient ring with cute glowing bead */}
        <div
          aria-hidden="true"
          className="ov-ring-outer absolute inset-0 rounded-full border-2 border-brand/15 border-t-brand border-r-brand-orange/70"
        >
          <span className="absolute -top-1 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-brand shadow-[0_0_8px_rgba(6,110,180,0.65)] ring-2 ring-background" />
        </div>

        {/* Counter-rotating dashed inner ring */}
        <div
          aria-hidden="true"
          className="ov-ring-inner absolute inset-2 rounded-full border border-dashed border-brand/30"
        />

        {/* Cute floating AI voice mascot */}
        <div className="ov-bot-float relative z-10 h-14 w-14 rounded-full bg-card border border-border/80 shadow-sm flex flex-col items-center justify-center gap-1.5">
          {/* Little ear-headset accents */}
          <span
            aria-hidden="true"
            className="absolute -left-1 top-1/2 -translate-y-1/2 h-3.5 w-1.5 rounded-full bg-brand/80"
          />
          <span
            aria-hidden="true"
            className="absolute -right-1 top-1/2 -translate-y-1/2 h-3.5 w-1.5 rounded-full bg-brand-orange/80"
          />

          {/* Cute blinking eyes + rosy cheeks */}
          <div className="flex items-center gap-2.5">
            <span className="ov-eye h-2 w-2 rounded-full bg-foreground/90" />
            <span className="ov-eye h-2 w-2 rounded-full bg-foreground/90" />
          </div>

          {/* Animated 3-bar mini voice equalizer smile */}
          <div className="flex items-center gap-0.5 h-2.5" aria-hidden="true">
            <span
              className="ov-wave-bar w-0.5 h-2 rounded-full bg-brand"
              style={{ animationDelay: '0ms' } as CSSProperties}
            />
            <span
              className="ov-wave-bar w-0.5 h-2.5 rounded-full bg-brand-orange"
              style={{ animationDelay: '180ms' } as CSSProperties}
            />
            <span
              className="ov-wave-bar w-0.5 h-2 rounded-full bg-brand"
              style={{ animationDelay: '360ms' } as CSSProperties}
            />
          </div>
        </div>
      </div>

      <div className="space-y-1 max-w-xs">
        <p className="text-sm font-semibold tracking-tight text-foreground">{title}</p>
        {subtitle ? (
          <p className="text-xs text-muted-foreground leading-relaxed">{subtitle}</p>
        ) : null}
      </div>

      {/* Subtle 3-dot progress trail */}
      <div className="flex items-center gap-1.5 pt-0.5" aria-hidden="true">
        <span
          className="ov-dot h-1.5 w-1.5 rounded-full bg-brand"
          style={{ animationDelay: '0ms' } as CSSProperties}
        />
        <span
          className="ov-dot h-1.5 w-1.5 rounded-full bg-brand/75"
          style={{ animationDelay: '150ms' } as CSSProperties}
        />
        <span
          className="ov-dot h-1.5 w-1.5 rounded-full bg-brand-orange/80"
          style={{ animationDelay: '300ms' } as CSSProperties}
        />
      </div>
    </div>
  );

  if (compact) {
    return (
      <div className="rounded-2xl border bg-card/90 p-6 shadow-sm backdrop-blur-xs">
        {content}
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col items-center justify-center px-4 py-10">
      {content}
    </div>
  );
}
