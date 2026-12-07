import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DataFixtureMode } from '../data/worstCaseData';

interface DevDataToggleProps {
  mode: DataFixtureMode;
  onChange: (mode: DataFixtureMode) => void;
}

const SEGMENTS: { id: DataFixtureMode; label: string }[] = [
  { id: 'demo', label: 'Demo data' },
  { id: 'worst', label: 'Worst case' },
  { id: 'empty', label: 'Empty' },
  { id: 'one', label: 'One' },
  { id: 'huge', label: '150+ rows' },
];

/**
 * Dev-only floating segmented control for toggling between Demo and Worst-case fixtures.
 * Never rendered in production builds.
 */
export function DevDataToggle({ mode, onChange }: DevDataToggleProps) {
  if (!import.meta.env.DEV) return null;

  return (
    <div
      role="region"
      aria-label="Development data fixture switcher"
      className="fixed bottom-3 left-1/2 z-50 -translate-x-1/2 pointer-events-auto"
    >
      <ToggleGroup
        value={[mode]}
        onValueChange={(values) => {
          const next = values[0] as DataFixtureMode | undefined;
          if (next) onChange(next);
        }}
        spacing={1}
        className="rounded-full bg-on-surface/90 p-1 text-white shadow-lg ring-1 ring-white/15 backdrop-blur-xs"
      >
        {SEGMENTS.map((seg) => (
          <ToggleGroupItem
            key={seg.id}
            value={seg.id}
            size="sm"
            className="h-6 rounded-full px-2.5 text-[11px] font-medium text-white/75 hover:bg-white/15 hover:text-white aria-pressed:bg-background aria-pressed:text-foreground"
          >
            {seg.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
