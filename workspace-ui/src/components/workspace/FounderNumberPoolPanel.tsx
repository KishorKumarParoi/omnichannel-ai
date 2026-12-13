import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { getWorkspaceAuthHeaders } from '../../data/apiClient';
import type { ToastType } from '../../types/omnibook';
import type { WorkspaceTenant } from '../../types/workspace';
import { BoardInnerCard, BoardTrayCard } from './BoardSurface';

interface PoolNumberRow {
  id: string;
  phone_number: string;
  country: string;
  area_code: string;
  source_type: string;
  voice_engine_linked: boolean;
  monthly_cost_usd: number;
  status: string;
  assigned_tenant_id: string;
  assigned_at: string;
  notes: string;
  created_at: string;
}

interface PoolSummary {
  total: number;
  available: number;
  assigned: number;
  released: number;
  any_carrier_ready: boolean;
  voice_engine_ready: boolean;
}

interface FounderNumberPoolPanelProps {
  workspace: WorkspaceTenant;
  onShowToast: (msg: string, type?: ToastType) => void;
}

export function FounderNumberPoolPanel({
  workspace,
  onShowToast,
}: FounderNumberPoolPanelProps) {
  const [numbers, setNumbers] = useState<PoolNumberRow[]>([]);
  const [summary, setSummary] = useState<PoolSummary>({
    total: 0,
    available: 0,
    assigned: 0,
    released: 0,
    any_carrier_ready: false,
    voice_engine_ready: false,
  });
  const [loading, setLoading] = useState(true);
  const [rawNumbers, setRawNumbers] = useState('');
  const [country, setCountry] = useState('US');
  const [notes, setNotes] = useState('');
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadPool = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/provisioning/pool/numbers', {
        headers: getWorkspaceAuthHeaders(workspace.id, false),
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        numbers?: PoolNumberRow[];
        summary?: PoolSummary;
      };
      if (Array.isArray(json.numbers)) setNumbers(json.numbers);
      if (json.summary) setSummary(json.summary);
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    void loadPool();
  }, [loadPool]);

  async function handleAddNumbers(e: FormEvent) {
    e.preventDefault();
    if (!rawNumbers.trim()) {
      onShowToast('Paste one or more E.164 phone numbers (e.g. +14155550199).', 'warning');
      return;
    }
    setAdding(true);
    try {
      const res = await fetch('/api/provisioning/pool/numbers', {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          raw_numbers: rawNumbers.trim(),
          country: country.trim().toUpperCase() || 'US',
          notes: notes.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        added_count?: number;
        skipped_count?: number;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(json.detail || `Failed to add numbers (HTTP ${res.status}).`, 'warning');
        return;
      }
      setRawNumbers('');
      setNotes('');
      onShowToast(
        `Added ${json.added_count ?? 0} number(s) to OmniVoice Pool${
          json.skipped_count ? ` (${json.skipped_count} skipped)` : ''
        }.`,
        'success'
      );
      await loadPool();
    } catch {
      onShowToast('Network error adding numbers to pool.', 'warning');
    } finally {
      setAdding(false);
    }
  }

  async function handleRelease(poolId: string) {
    setBusyId(poolId);
    try {
      const res = await fetch(`/api/provisioning/pool/numbers/${encodeURIComponent(poolId)}/release`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
      });
      if (!res.ok) {
        onShowToast('Could not release pool number.', 'warning');
        return;
      }
      onShowToast('Number released back to available pool.', 'info');
      await loadPool();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(poolId: string) {
    setBusyId(poolId);
    try {
      const res = await fetch(`/api/provisioning/pool/numbers/${encodeURIComponent(poolId)}`, {
        method: 'DELETE',
        headers: getWorkspaceAuthHeaders(workspace.id, false),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { detail?: string };
        onShowToast(json.detail || 'Could not remove pool number.', 'warning');
        return;
      }
      onShowToast('Number removed from pool.', 'info');
      await loadPool();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <BoardTrayCard
      title="OmniVoice Auto-Assign Number Pool"
      description="New customer workspaces automatically claim an available pool number on signup, bind a default AI Receptionist, and fall back to live carrier auto-provisioning when the pool is empty."
      icon={Phone}
      iconTone="info"
      action={
        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void loadPool()}>
          <RefreshCw className={`mr-1.5 size-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh Pool
        </Button>
      }
    >
      <div className="space-y-4">
        {/* Live Pool Status KPIs */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <BoardInnerCard className="p-3">
            <div className="text-[11px] text-muted-foreground">Available in Pool</div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {summary.available}
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3">
            <div className="text-[11px] text-muted-foreground">Auto-Assigned</div>
            <div className="mt-1 font-mono text-xl font-bold text-foreground">
              {summary.assigned}
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3">
            <div className="text-[11px] text-muted-foreground">Live Carrier Fallback</div>
            <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold">
              <Zap
                className={`size-3.5 ${
                  summary.any_carrier_ready ? 'text-emerald-500' : 'text-amber-500'
                }`}
              />
              <span>{summary.any_carrier_ready ? 'Armed' : 'Pool Only'}</span>
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3">
            <div className="text-[11px] text-muted-foreground">Voice Engine Auto-Link</div>
            <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold">
              <CheckCircle2
                className={`size-3.5 ${
                  summary.voice_engine_ready ? 'text-emerald-500' : 'text-amber-500'
                }`}
              />
              <span>{summary.voice_engine_ready ? 'Live Ready' : 'Deferred'}</span>
            </div>
          </BoardInnerCard>
        </div>

        {/* Bulk Upload Pre-Purchased Numbers */}
        <form
          onSubmit={(e) => void handleAddNumbers(e)}
          className="rounded-lg border border-border/60 bg-background/60 p-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              Add Pre-Purchased Numbers to Auto-Assign Pool
            </span>
            <Badge variant="outline" className="font-mono text-[10px]">
              E.164 format · one per line or comma-separated
            </Badge>
          </div>
          <Textarea
            value={rawNumbers}
            onChange={(e) => setRawNumbers(e.target.value)}
            rows={2}
            placeholder="+14155550101&#10;+14155550102"
            className="font-mono text-xs"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="US"
              className="h-8 w-20 font-mono text-xs uppercase"
              aria-label="Country code"
            />
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note (e.g. North America batch #1)"
              className="h-8 flex-1 min-w-[180px] text-xs"
            />
            <Button type="submit" size="sm" className="h-8 text-xs" disabled={adding}>
              <Plus className="mr-1 size-3.5" />
              {adding ? 'Adding...' : 'Add to Pool'}
            </Button>
          </div>
        </form>

        {/* Pool Inventory Table */}
        <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
          {numbers.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              No numbers in pool yet. Paste pre-purchased E.164 numbers above for instant zero-cost signup assignment, or configure live carrier API keys for on-demand auto-purchase.
            </p>
          ) : (
            numbers.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/70 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-foreground">
                      {row.phone_number}
                    </span>
                    <Badge
                      variant={row.status === 'available' ? 'success' : 'secondary'}
                      className="font-mono text-[10px] uppercase"
                    >
                      {row.status}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {row.country}
                    </Badge>
                    {row.voice_engine_linked && (
                      <Badge variant="info" className="font-mono text-[10px]">
                        Voice Wired
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {row.assigned_tenant_id
                      ? `Assigned to ${row.assigned_tenant_id}`
                      : row.notes || row.source_type}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {row.status === 'assigned' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      disabled={busyId === row.id}
                      onClick={() => void handleRelease(row.id)}
                    >
                      <RotateCcw className="mr-1 size-3" />
                      Release
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-[11px] text-destructive"
                      disabled={busyId === row.id}
                      onClick={() => void handleDelete(row.id)}
                    >
                      <Trash2 className="mr-1 size-3" />
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </BoardTrayCard>
  );
}
