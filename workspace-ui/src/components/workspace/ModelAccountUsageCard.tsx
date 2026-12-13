import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type {
  ModelAccountRecord,
  ModelAccountTestResult,
} from '../../lib/connectionsAssistantApi';

interface ModelAccountUsageCardProps {
  account: ModelAccountRecord;
  compact?: boolean;
  busy?: boolean;
  testing?: boolean;
  testResult?: ModelAccountTestResult | null;
  onActivate: (accountId: string) => void;
  onTestLive?: (accountId: string) => void;
  onTestInAssistant?: (accountId: string) => void;
  onEdit?: (account: ModelAccountRecord) => void;
  onRefreshQuota?: (accountId: string) => void;
  onDelete?: (accountId: string) => void;
}

function barFillClass(pct: number): string {
  if (pct <= 15) return 'bg-amber-400';
  if (pct <= 45) return 'bg-zinc-200 dark:bg-zinc-200 bg-slate-700';
  return 'bg-slate-900 dark:bg-zinc-100';
}

export function ModelAccountUsageCard({
  account,
  compact = false,
  busy = false,
  testing = false,
  testResult = null,
  onActivate,
  onTestLive,
  onTestInAssistant,
  onEdit,
  onRefreshQuota,
  onDelete,
}: ModelAccountUsageCardProps) {
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);

  const rows = compact
    ? [
        {
          id: 'primary_weekly',
          label: account.quota_labels.primary_weekly,
          pct: account.weekly_remaining_pct,
        },
        {
          id: 'primary_short',
          label: account.quota_labels.primary_short,
          pct: account.five_hour_remaining_pct,
        },
      ]
    : [
        {
          id: 'primary_weekly',
          label: account.quota_labels.primary_weekly,
          pct: account.weekly_remaining_pct,
        },
        {
          id: 'primary_short',
          label: account.quota_labels.primary_short,
          pct: account.five_hour_remaining_pct,
        },
        {
          id: 'shared_weekly',
          label: account.quota_labels.shared_weekly,
          pct: account.shared_weekly_remaining_pct,
        },
        {
          id: 'shared_short',
          label: account.quota_labels.shared_short,
          pct: account.shared_five_hour_remaining_pct,
        },
      ];

  const isCooldown = account.status === 'cooldown' || account.five_hour_remaining_pct <= 0;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => {
        if (!account.is_active && !busy) onActivate(account.id);
      }}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !account.is_active && !busy) {
          e.preventDefault();
          onActivate(account.id);
        }
      }}
      className={`group relative rounded-xl border px-4 py-3.5 transition-all ${
        account.is_active
          ? 'border-indigo-500/70 bg-indigo-50/40 dark:border-zinc-500/80 dark:bg-zinc-800/75 shadow-sm'
          : 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/70 dark:border-zinc-800 dark:bg-zinc-900/70 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/50'
      }`}
    >
      {/* Top Header Row: Checkmark + Email/Label + Provider Badge + Reset/Menu */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors ${
              account.is_active
                ? 'bg-indigo-600 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : 'border border-slate-300 text-transparent group-hover:border-slate-400 dark:border-zinc-700'
            }`}
            title={account.is_active ? 'Active Model Account' : 'Click to switch active account'}
          >
            <Check className="h-3.5 w-3.5 stroke-[2.5]" />
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {account.account_email}
              </span>
              {account.is_centralized ? (
                <Badge className="gap-1 bg-indigo-600/15 text-indigo-700 hover:bg-indigo-600/20 dark:bg-indigo-500/20 dark:text-indigo-200 border-0 text-[11px]">
                  <Sparkles className="h-3 w-3" />
                  Centralized Antigravity
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="gap-1 border-slate-300 text-slate-700 dark:border-zinc-700 dark:text-zinc-300 text-[11px]"
                >
                  <Cpu className="h-3 w-3" />
                  {account.provider_name}
                </Badge>
              )}
              <span className="hidden sm:inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                {account.model_id}
              </span>
            </div>
            {!compact && account.label && account.label !== account.account_email && (
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                {account.label} · {account.credential_hint || 'OAuth Linked'}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {!compact && onTestLive && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || testing}
              onClick={() => onTestLive(account.id)}
              className="h-7 gap-1 px-2.5 text-xs"
            >
              {testing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              {testing ? 'Testing...' : 'Test Live'}
            </Button>
          )}
          {isCooldown ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              {account.reset_label || 'Cooling down'}
            </span>
          ) : account.is_active ? (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Active
            </span>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => onActivate(account.id)}
              className="h-7 px-2.5 text-xs text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-white"
            >
              Use account
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              aria-label="Account options"
            >
              <MoreHorizontal className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem disabled={account.is_active || busy} onClick={() => onActivate(account.id)}>
                <Zap className="mr-2 h-3.5 w-3.5" />
                Set as Active Account
              </DropdownMenuItem>
              {onTestLive && (
                <DropdownMenuItem disabled={busy || testing} onClick={() => onTestLive(account.id)}>
                  <Play className="mr-2 h-3.5 w-3.5" />
                  Test Connection Live
                </DropdownMenuItem>
              )}
              {onTestInAssistant && (
                <DropdownMenuItem disabled={busy} onClick={() => onTestInAssistant(account.id)}>
                  <Sparkles className="mr-2 h-3.5 w-3.5" />
                  Test in Realtime AI Assistant
                </DropdownMenuItem>
              )}
              {!account.is_centralized && onEdit && (
                <DropdownMenuItem disabled={busy} onClick={() => onEdit(account)}>
                  <KeyRound className="mr-2 h-3.5 w-3.5" />
                  Edit Model / API Key
                </DropdownMenuItem>
              )}
              {onRefreshQuota && (
                <DropdownMenuItem disabled={busy} onClick={() => onRefreshQuota(account.id)}>
                  <RefreshCw className="mr-2 h-3.5 w-3.5" />
                  Refresh Usage Meter
                </DropdownMenuItem>
              )}
              {!account.is_centralized && onDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={busy}
                    onClick={() => onDelete(account.id)}
                    className="text-red-600 focus:text-red-600 dark:text-red-400"
                  >
                    <Trash2 className="mr-2 h-3.5 w-3.5" />
                    Remove Account
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Quota Progress Rows — Screenshot-inspired minimal horizontal meters */}
      <div className="mt-3 space-y-2 pl-7">
        {rows.map((row) => (
          <div
            key={row.id}
            onMouseEnter={() => setHoveredRow(row.id)}
            onMouseLeave={() => setHoveredRow(null)}
            className="grid grid-cols-[minmax(140px,1.2fr)_minmax(90px,1.5fr)_64px] items-center gap-3 text-xs"
          >
            <span
              className={`truncate transition-colors ${
                hoveredRow === row.id
                  ? 'text-slate-900 dark:text-zinc-100'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
              title={row.label}
            >
              {row.label}
            </span>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-700/80">
              <div
                className={`h-full rounded-full transition-all duration-300 ${barFillClass(row.pct)}`}
                style={{ width: `${Math.max(2, Math.min(100, row.pct))}%` }}
              />
            </div>
            <span className="text-right font-medium tabular-nums text-slate-700 dark:text-zinc-200">
              {row.pct}% left
            </span>
          </div>
        ))}
      </div>

      {testResult && !compact && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`mt-3 ml-7 rounded-lg border px-3 py-2 text-xs ${
            testResult.live_verified
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {testResult.live_verified ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {testResult.live_verified
                ? `Live Verified · ${testResult.latency_ms}ms · ${testResult.tokens_used} tokens`
                : `Not Verified · ${testResult.latency_ms}ms`}
            </span>
            {onTestInAssistant && (
              <button
                type="button"
                onClick={() => onTestInAssistant(account.id)}
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:opacity-80"
              >
                Open in AI Assistant
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
          <p className="mt-1 opacity-90">{testResult.reply_preview}</p>
          {!testResult.live_verified && (
            <p className="mt-0.5 text-[11px] opacity-75">{testResult.hint}</p>
          )}
        </div>
      )}

      {!compact && (account.requests_count > 0 || account.tokens_used > 0) && (
        <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 pl-7 text-[11px] text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
          <span>
            {account.requests_count.toLocaleString()} runs · {account.tokens_used.toLocaleString()} tokens used
          </span>
          <span>{account.reset_label || 'Healthy'}</span>
        </div>
      )}
    </div>
  );
}
