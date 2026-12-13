import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  Cpu,
  GitBranch,
  Link2,
  Loader2,
  Plus,
  Send,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  activateModelAccount,
  clearAssistantHistory,
  fetchAssistantState,
  streamAssistantChat,
  switchExecutionMode,
  type AssistantMessageRecord,
  type AssistantStatePayload,
  type AssistantStepEvent,
} from '../../lib/connectionsAssistantApi';
import type { WorkspaceSection, WorkspaceTenant } from '../../types/workspace';
import { ModelAccountUsageCard } from './ModelAccountUsageCard';

interface RealtimeAIAssistantViewProps {
  workspace: WorkspaceTenant;
  onNavigate?: (section: WorkspaceSection) => void;
  onShowToast: (msg: string) => void;
}

const QUICK_PROMPTS = [
  {
    label: 'Multi-Agent Daily Brief',
    prompt:
      'Coordinate across GitHub, connected social media, and OmniVoice CRM to give me a prioritized action plan for today.',
  },
  {
    label: 'GitHub + Jira Triage',
    prompt:
      'Review our connected GitHub workflow and suggest high-priority Jira Kanban tasks with owners and next steps.',
  },
  {
    label: 'Omnichannel Social Replies',
    prompt:
      'Draft warm, conversion-focused replies for inbound leads across our connected WhatsApp, Instagram, X, and LinkedIn channels.',
  },
  {
    label: 'AI Receptionist Optimization',
    prompt:
      'Analyze our voice receptionist handoffs and suggest improvements to convert missed inquiries into confirmed bookings.',
  },
];

export function RealtimeAIAssistantView({
  workspace,
  onNavigate,
  onShowToast,
}: RealtimeAIAssistantViewProps) {
  const [state, setState] = useState<AssistantStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedAgents, setSelectedAgents] = useState<string[]>([
    'coordinator',
    'code_github',
    'social_growth',
    'ops_receptionist',
  ]);
  const [promptInput, setPromptInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [liveSteps, setLiveSteps] = useState<AssistantStepEvent[]>([]);
  const [liveDraft, setLiveDraft] = useState('');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAssistantState(workspace.id);
      setState(data);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to load AI Assistant');
    } finally {
      setLoading(false);
    }
  }, [workspace.id, onShowToast]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state?.messages.length, liveSteps.length, liveDraft]);

  const toggleAgent = (agentId: string, alwaysOn: boolean) => {
    if (alwaysOn) return;
    setSelectedAgents((prev) =>
      prev.includes(agentId) ? prev.filter((id) => id !== agentId) : [...prev, agentId]
    );
  };

  const handleActivateAccount = async (accountId: string) => {
    setSwitchingId(accountId);
    try {
      const res = await activateModelAccount(workspace.id, accountId);
      setState((prev) =>
        prev
          ? {
              ...prev,
              execution_mode: res.hub.execution_mode,
              active_model_account: res.hub.active_model_account,
              model_accounts: res.hub.model_accounts,
            }
          : prev
      );
      onShowToast(res.message);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to switch account');
    } finally {
      setSwitchingId(null);
    }
  };

  const handleSwitchMode = async (mode: 'centralized' | 'byom') => {
    setSwitchingId(`mode:${mode}`);
    try {
      const res = await switchExecutionMode(workspace.id, mode);
      setState((prev) =>
        prev
          ? {
              ...prev,
              execution_mode: res.hub.execution_mode,
              active_model_account: res.hub.active_model_account,
              model_accounts: res.hub.model_accounts,
            }
          : prev
      );
      onShowToast(
        mode === 'centralized'
          ? 'Switched to Centralized Antigravity'
          : 'Switched to Bring Your Own Model (BYOM)'
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not switch mode');
      if (mode === 'byom' && onNavigate) {
        setSwitcherOpen(false);
        onNavigate('connections');
      }
    } finally {
      setSwitchingId(null);
    }
  };

  const handleSend = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? promptInput).trim();
    if (!text || streaming) return;

    const activeAccount = state?.active_model_account;
    const optimisticUserMsg: AssistantMessageRecord = {
      id: `temp_user_${Date.now()}`,
      session_id: 'default',
      role: 'user',
      content: text,
      model_account_id: activeAccount?.id || '',
      model_label: activeAccount?.label || 'Centralized Antigravity',
      provider: activeAccount?.provider || 'centralized_antigravity',
      agents_used: [],
      steps: [],
      tokens_used: 0,
      created_at: new Date().toISOString(),
    };

    setState((prev) => (prev ? { ...prev, messages: [...prev.messages, optimisticUserMsg] } : prev));
    setPromptInput('');
    setStreaming(true);
    setLiveSteps([]);
    setLiveDraft('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamAssistantChat(
        workspace.id,
        {
          message: text,
          model_account_id: activeAccount?.id,
          agent_ids: selectedAgents,
        },
        {
          onAgentStep: (step) => {
            setLiveSteps((prev) => [...prev, step]);
          },
          onToken: (delta) => {
            setLiveDraft((prev) => prev + delta);
          },
          onUsage: (usage) => {
            setState((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                active_model_account: usage.active_model_account,
                model_accounts: prev.model_accounts.map((a) =>
                  a.id === usage.active_model_account.id ? usage.active_model_account : a
                ),
              };
            });
          },
          onDone: (done) => {
            setState((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                active_model_account: done.active_model_account,
                model_accounts: prev.model_accounts.map((a) =>
                  a.id === done.active_model_account.id ? done.active_model_account : a
                ),
                messages: [...prev.messages, done.message],
                persistent_memory_count:
                  typeof done.persistent_memory_count === 'number'
                    ? done.persistent_memory_count
                    : prev.persistent_memory_count,
              };
            });
            if (done.memory_saved) {
              onShowToast('Saved to persistent workspace memory.');
            }
            setLiveSteps([]);
            setLiveDraft('');
          },
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        onShowToast(err instanceof Error ? err.message : 'Realtime stream interrupted');
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
    setStreaming(false);
  };

  const handleClearChat = async () => {
    try {
      await clearAssistantHistory(workspace.id);
      setState((prev) => (prev ? { ...prev, messages: [] } : prev));
      onShowToast('Conversation cleared.');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to clear history');
    }
  };

  const activeAccount = state?.active_model_account;

  return (
    <div className="space-y-5">
      {/* Top Realtime Studio Bar with Screenshot-style Model & Account Switcher */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-950/85 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                Realtime Multi-Agent AI Assistant
              </h2>
              <Badge className="gap-1 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300 border-0 text-[11px]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live SSE Stream
              </Badge>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Orchestrates GitHub, Social Media, CRM & Voice agents using your active model account.
            </p>
          </div>
        </div>

        {/* Active Account & Quota Pill Button */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-zinc-500"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950">
              <Cpu className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="max-w-[190px] truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  {activeAccount?.is_centralized
                    ? activeAccount.label || 'Centralized AI'
                    : activeAccount?.account_email || 'Select Model'}
                </span>
                <Badge variant="outline" className="h-4 px-1.5 text-[10px] tabular-nums">
                  {activeAccount?.status === 'paused_by_founder'
                    ? 'Paused'
                    : `${activeAccount?.five_hour_remaining_pct ?? 100}% · 5h`}
                </Badge>
              </div>
              <p className="truncate font-mono text-[10px] text-slate-500 dark:text-zinc-400">
                {activeAccount?.model_id || 'gemini-4-hydrogen-medium'} ·{' '}
                {activeAccount?.weekly_remaining_pct ?? 100}% weekly
              </p>
            </div>
            <ChevronDown className="h-4 w-4 text-slate-400" />
          </button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => onNavigate?.('agent-brain')}
            className="gap-1.5"
            title="Shared persistent memory across Voice, Claude, Codex & Antigravity"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
            Memory ({state?.persistent_memory_count ?? 0})
          </Button>

          {onNavigate && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onNavigate('connections')}
              className="gap-1.5"
            >
              <Link2 className="h-3.5 w-3.5" />
              Connections ({state?.connected_apps.length ?? 0})
            </Button>
          )}
        </div>
      </div>

      {activeAccount?.is_centralized && activeAccount?.status === 'paused_by_founder' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          <span>
            <strong>{activeAccount.label}</strong> is currently turned off by the platform Founder. Connect your own Claude, Codex, Antigravity, or any model to chat in realtime.
          </span>
          {onNavigate && (
            <Button size="xs" variant="outline" onClick={() => onNavigate('connections')}>
              Connect Own Model
            </Button>
          )}
        </div>
      )}

      {/* Main Workspace Grid: Left Chat + Right Multi-Agent & Usage Rail */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left: Multi-Agent Selector + Realtime Chat Stream */}
        <Card className="flex min-h-[600px] flex-col border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950/80">
          {/* Active Specialist Agents Toggle Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {(state?.agents || []).map((agent) => {
                const active = agent.always_on || selectedAgents.includes(agent.id);
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => toggleAgent(agent.id, agent.always_on)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-indigo-500/60 bg-indigo-50 text-indigo-700 dark:border-indigo-400/50 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400'
                    }`}
                    title={agent.description}
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>{agent.name}</span>
                    {agent.linked_connections.length > 0 && (
                      <span className="rounded-full bg-emerald-500/20 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                        {agent.linked_connections.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {(state?.messages.length || 0) > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={handleClearChat}
                className="h-7 gap-1 text-xs text-slate-500 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </div>

          {/* Messages Stream Area */}
          <CardContent className="flex-1 space-y-4 overflow-y-auto p-4 max-h-[520px]">
            {loading && !state ? (
              <div className="flex items-center justify-center py-20 text-sm text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Initializing multi-agent assistant...
              </div>
            ) : (state?.messages.length || 0) === 0 && !streaming ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-zinc-100">
                  Multi-Agent Realtime Workspace Ready
                </h3>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-zinc-400">
                  Ask anything across your connected GitHub repos, social media channels, CRM, and Jira tasks. Switch between Centralized Antigravity and your own BYOM accounts anytime.
                </p>
                <div className="mt-5 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => handleSend(item.prompt)}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900/70 dark:hover:border-zinc-600"
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                        {item.label}
                      </p>
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-zinc-400">
                        {item.prompt}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {(state?.messages || []).map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm ${
                        msg.role === 'user'
                          ? 'bg-indigo-600 text-white'
                          : 'border border-slate-200 bg-slate-50/90 text-slate-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100'
                      }`}
                    >
                      {msg.role === 'assistant' && msg.steps.length > 0 && (
                        <div className="mb-3 space-y-1.5 rounded-xl border border-slate-200/80 bg-white/80 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/70">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Multi-Agent Execution Trace
                          </p>
                          {msg.steps.map((step, i) => (
                            <div
                              key={`${msg.id}-step-${i}`}
                              className="flex items-start gap-2 text-xs text-slate-600 dark:text-zinc-300"
                            >
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                              <div>
                                <span className="font-semibold text-slate-900 dark:text-zinc-100">
                                  {step.agent_name}:
                                </span>{' '}
                                {step.detail}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                      {msg.role === 'assistant' && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2 text-[10px] text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
                          <span>{msg.model_label}</span>
                          {msg.tokens_used > 0 && <span>· {msg.tokens_used} tokens</span>}
                          {msg.agents_used.length > 0 && (
                            <span>· {msg.agents_used.length} agents</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {/* Live Streaming Assistant Bubble */}
                {streaming && (
                  <div className="flex flex-col items-start">
                    <div className="max-w-[88%] rounded-2xl border border-indigo-400/50 bg-indigo-50/40 px-4 py-3 text-sm dark:border-indigo-500/40 dark:bg-zinc-900">
                      <div className="mb-2.5 space-y-1.5">
                        <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Multi-Agent Orchestration Running...
                        </div>
                        {liveSteps.map((step, idx) => (
                          <div
                            key={`live-${idx}`}
                            className="flex items-start gap-2 text-xs text-slate-600 dark:text-zinc-300"
                          >
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            <span>
                              <strong className="text-slate-900 dark:text-zinc-100">
                                {step.agent_name}:
                              </strong>{' '}
                              {step.detail}
                            </span>
                          </div>
                        ))}
                      </div>
                      {liveDraft && (
                        <div className="whitespace-pre-wrap leading-relaxed text-slate-900 dark:text-zinc-100">
                          {liveDraft}
                          <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-indigo-500 align-middle" />
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <div ref={bottomRef} />
              </>
            )}
          </CardContent>

          {/* Composer */}
          <div className="border-t border-slate-200 p-3 dark:border-zinc-800">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-end gap-2"
            >
              <textarea
                rows={2}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Ask your multi-agent team (GitHub, Social Media, Voice CRM, Jira)... Press Enter to stream"
                className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-indigo-400"
              />
              {streaming ? (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={handleStopStream}
                  className="h-10 gap-1.5 rounded-xl px-4"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={!promptInput.trim()}
                  className="h-10 gap-1.5 rounded-xl bg-indigo-600 px-4 text-white hover:bg-indigo-700"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </Button>
              )}
            </form>
          </div>
        </Card>

        {/* Right Context Rail: Active Account Usage + Live Connected Tools */}
        <div className="space-y-4">
          {/* Active Model Account Compact Usage Card */}
          <Card className="border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950/80">
            <CardHeader className="pb-2.5">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">Model & Usage</CardTitle>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-indigo-600 dark:text-indigo-400"
                  onClick={() => setSwitcherOpen(true)}
                >
                  Switch
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              {activeAccount && (
                <ModelAccountUsageCard
                  account={activeAccount}
                  compact
                  busy={switchingId === activeAccount.id}
                  onActivate={handleActivateAccount}
                />
              )}
              <Button
                size="sm"
                variant="outline"
                className="w-full gap-1.5 text-xs"
                onClick={() => setSwitcherOpen(true)}
              >
                <Zap className="h-3.5 w-3.5" />
                Change Model Account ({state?.model_accounts.length ?? 1})
              </Button>
            </CardContent>
          </Card>

          {/* Live Connections Feeding Agents */}
          <Card className="border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950/80">
            <CardHeader className="pb-2.5">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">Connected Agent Tools</CardTitle>
                {onNavigate && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => onNavigate('connections')}
                  >
                    <Plus className="h-3 w-3" />
                    Link
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-0">
              {(state?.connected_apps.length || 0) === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-zinc-700 dark:text-zinc-400">
                  No GitHub or social accounts connected yet.
                  {onNavigate && (
                    <Button
                      size="sm"
                      variant="link"
                      className="mt-1 block w-full text-xs"
                      onClick={() => onNavigate('connections')}
                    >
                      Open Connections & Models →
                    </Button>
                  )}
                </div>
              ) : (
                state?.connected_apps.map((app) => (
                  <div
                    key={app.key}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-2 text-xs dark:border-zinc-800"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {app.category === 'developer' ? (
                        <GitBranch className="h-3.5 w-3.5 shrink-0 text-slate-700 dark:text-zinc-300" />
                      ) : (
                        <Share2 className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900 dark:text-zinc-100">
                          {app.name}
                        </p>
                        <p className="truncate text-[10px] text-slate-500 dark:text-zinc-400">
                          {app.handle}
                        </p>
                      </div>
                    </div>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Screenshot-style Model & Account Usage Switcher Modal */}
      <Dialog open={switcherOpen} onOpenChange={setSwitcherOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-indigo-500" />
              Models & Account Usage Switcher
            </DialogTitle>
            <DialogDescription>
              Switch instantly between OmniVoice&apos;s Centralized Antigravity runtime and any of your connected BYOM accounts (Google/Antigravity, Codex, Claude, OpenRouter, DeepSeek, Grok).
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant={state?.execution_mode === 'centralized' ? 'default' : 'outline'}
                disabled={switchingId !== null}
                onClick={() => handleSwitchMode('centralized')}
                className="gap-1.5 text-xs"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Centralized Antigravity
              </Button>
              <Button
                size="sm"
                variant={state?.execution_mode === 'byom' ? 'default' : 'outline'}
                disabled={switchingId !== null}
                onClick={() => handleSwitchMode('byom')}
                className="gap-1.5 text-xs"
              >
                <Cpu className="h-3.5 w-3.5" />
                Bring Your Own Model
              </Button>
            </div>

            {onNavigate && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSwitcherOpen(false);
                  onNavigate('connections');
                }}
                className="gap-1 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Account
              </Button>
            )}
          </div>

          <div className="space-y-3 py-1">
            {(state?.model_accounts || []).map((account) => (
              <ModelAccountUsageCard
                key={account.id}
                account={account}
                busy={switchingId === account.id}
                onActivate={handleActivateAccount}
              />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
