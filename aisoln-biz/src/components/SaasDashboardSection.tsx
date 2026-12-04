import { useEffect, useState } from 'react';
import {
  SPECIALIST_SITES,
  type LeadRecord,
  type LeadStatus,
  type PlanId,
  type SaasState,
  type TeamRole,
} from '../data/saasData';

interface SaasDashboardSectionProps {
  saasState: SaasState;
  onCreateLead: (payload: {
    name: string;
    email: string;
    company: string;
    phone: string;
    vertical: string;
    summary: string;
  }) => Promise<void>;
  onUpdateLead: (id: string, patch: { status?: LeadStatus; notes?: string; assignedTo?: string }) => Promise<void>;
  onInviteMember: (payload: { name: string; email: string; role: TeamRole; specialty: string }) => Promise<void>;
  onRemoveMember: (id: string) => Promise<void>;
  onCreateKey: (label: string) => Promise<void>;
  onRevokeKey: (id: string) => Promise<void>;
  onToggleAutomation: (id: string) => Promise<void>;
  onSelectPlan: (planId: PlanId, billingCycle: 'monthly' | 'annual', paymentMethod: string) => Promise<void>;
}

const LEAD_STATUSES: LeadStatus[] = ['New', 'Qualified', 'Demo Scheduled', 'Won', 'Archived'];

export function SaasDashboardSection({
  saasState,
  onCreateLead,
  onUpdateLead,
  onInviteMember,
  onRemoveMember,
  onCreateKey,
  onRevokeKey,
  onToggleAutomation,
  onSelectPlan,
}: SaasDashboardSectionProps) {
  const [activeTab, setActiveTab] = useState<'leads' | 'team' | 'automation' | 'api'>('leads');
  const [selectedLeadId, setSelectedLeadId] = useState<string>(saasState.leads[0]?.id ?? '');
  const [leadFilter, setLeadFilter] = useState<'All' | LeadStatus>('All');
  const [leadSearch, setLeadSearch] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [showNewLeadForm, setShowNewLeadForm] = useState(false);

  const [newLead, setNewLead] = useState({
    name: '',
    email: '',
    company: '',
    phone: '',
    vertical: 'OmniVoice Receptionist',
    summary: '',
  });

  const [inviteForm, setInviteForm] = useState({
    name: '',
    email: '',
    role: 'Engineer' as TeamRole,
    specialty: 'AI Automation',
  });
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedLead: LeadRecord | undefined =
    saasState.leads.find((l) => l.id === selectedLeadId) ?? saasState.leads[0];

  useEffect(() => {
    if (selectedLead) {
      setDraftNotes(selectedLead.notes);
    }
  }, [selectedLead?.id, selectedLead?.notes]);

  const filteredLeads = saasState.leads.filter((lead) => {
    const matchesStatus = leadFilter === 'All' || lead.status === leadFilter;
    const q = leadSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      lead.name.toLowerCase().includes(q) ||
      lead.company.toLowerCase().includes(q) ||
      lead.vertical.toLowerCase().includes(q) ||
      lead.domain.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const totalPipeline = saasState.leads.reduce((sum, l) => sum + (l.status !== 'Archived' ? l.dealValue : 0), 0);
  const activeAutomationsCount = saasState.automations.filter((a) => a.enabled).length;

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleCreateLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onCreateLead(newLead);
      setNewLead({ name: '', email: '', company: '', phone: '', vertical: 'OmniVoice Receptionist', summary: '' });
      setShowNewLeadForm(false);
      notify('New lead added to CRM.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create lead.');
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onInviteMember(inviteForm);
      setInviteForm({ name: '', email: '', role: 'Engineer', specialty: 'AI Automation' });
      notify('Team invitation sent.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not invite member.');
    }
  };

  return (
    <section id="dashboard" className="py-20 md:py-24 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-8">
          <div>
            <p className="eyebrow text-cobalt mb-2">B2B SaaS Workspace · aisoln.biz</p>
            <h2 className="h2 text-ink-primary">Customer Operations, Leads &amp; AI Software Team Dashboard</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://omnivoice.chat"
              target="_blank"
              rel="noreferrer"
              className="rounded-xl border border-cobalt/30 bg-cobalt/5 px-3.5 py-2 text-xs font-semibold text-cobalt hover:bg-cobalt/10"
            >
              omnivoice.chat Live ↗
            </a>
            <span className="rounded-xl bg-surface-subtle border border-border-hairline px-3.5 py-2 text-xs font-semibold text-ink-primary">
              Plan: <span className="uppercase text-cobalt">{saasState.subscription.planId}</span>
            </span>
          </div>
        </div>

        {/* Top KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="rounded-2xl bg-surface-subtle border border-border-hairline p-4">
            <div className="text-xs text-ink-muted">Active B2B Leads</div>
            <div className="text-2xl font-bold text-ink-primary mt-1">{saasState.leads.length}</div>
            <div className="text-xs text-emerald-700 mt-1">Pipeline: ${totalPipeline.toLocaleString()}</div>
          </div>
          <div className="rounded-2xl bg-surface-subtle border border-border-hairline p-4">
            <div className="text-xs text-ink-muted">Team Seats</div>
            <div className="text-2xl font-bold text-ink-primary mt-1">
              {saasState.team.length} / {saasState.subscription.seatsLimit}
            </div>
            <div className="text-xs text-ink-secondary mt-1">Role-based access active</div>
          </div>
          <div className="rounded-2xl bg-surface-subtle border border-border-hairline p-4">
            <div className="text-xs text-ink-muted">AI Agents Running</div>
            <div className="text-2xl font-bold text-ink-primary mt-1">
              {activeAutomationsCount} / {saasState.automations.length}
            </div>
            <div className="text-xs text-cobalt mt-1">OmniVoice + Ops Swarm</div>
          </div>
          <div className="rounded-2xl bg-surface-subtle border border-border-hairline p-4">
            <div className="text-xs text-ink-muted">Monthly API Usage</div>
            <div className="text-2xl font-bold text-ink-primary mt-1">
              {saasState.subscription.apiUsedMonthly.toLocaleString()}
            </div>
            <div className="text-xs text-ink-secondary mt-1">
              of {saasState.subscription.apiQuotaMonthly.toLocaleString()} calls
            </div>
          </div>
        </div>

        {feedback && (
          <div className="mb-6 rounded-xl bg-cobalt/10 border border-cobalt/30 px-4 py-2.5 text-sm font-medium text-ink-primary">
            {feedback}
          </div>
        )}

        {/* Dashboard Navigation Tabs */}
        <div className="rounded-3xl border border-border-hairline bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-hairline bg-surface-subtle/70 px-4 sm:px-6 py-3">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'leads', label: `Leads CRM (${saasState.leads.length})` },
                { id: 'team', label: `Team Members (${saasState.team.length})` },
                { id: 'automation', label: `AI Software Team (${activeAutomationsCount})` },
                { id: 'api', label: `API Keys & Billing (${saasState.apiKeys.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-navy-deep text-white'
                      : 'bg-white border border-border-hairline text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {activeTab === 'leads' && (
              <button
                type="button"
                onClick={() => setShowNewLeadForm((v) => !v)}
                className="rounded-xl bg-cobalt hover:bg-cobalt/90 text-white px-3.5 py-2 text-xs font-semibold cursor-pointer"
              >
                {showNewLeadForm ? 'Close Form' : '+ Add Lead'}
              </button>
            )}
          </div>

          <div className="p-4 sm:p-6">
            {/* TAB 1: LEADS CRM + CLICKABLE INSPECTOR */}
            {activeTab === 'leads' && (
              <div className="space-y-6">
                {showNewLeadForm && (
                  <form
                    onSubmit={handleCreateLeadSubmit}
                    className="rounded-2xl bg-surface-subtle border border-border-hairline p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
                  >
                    <input
                      required
                      placeholder="Lead name *"
                      value={newLead.name}
                      onChange={(e) => setNewLead((p) => ({ ...p, name: e.target.value }))}
                      className="rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                    />
                    <input
                      required
                      type="email"
                      placeholder="Work email *"
                      value={newLead.email}
                      onChange={(e) => setNewLead((p) => ({ ...p, email: e.target.value }))}
                      className="rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                    />
                    <input
                      placeholder="Company"
                      value={newLead.company}
                      onChange={(e) => setNewLead((p) => ({ ...p, company: e.target.value }))}
                      className="rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                    />
                    <input
                      placeholder="Phone (+1...)"
                      value={newLead.phone}
                      onChange={(e) => setNewLead((p) => ({ ...p, phone: e.target.value }))}
                      className="rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                    />
                    <select
                      value={newLead.vertical}
                      onChange={(e) => setNewLead((p) => ({ ...p, vertical: e.target.value }))}
                      className="rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                    >
                      {SPECIALIST_SITES.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name} ({s.domain})
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <input
                        placeholder="Notes / use case"
                        value={newLead.summary}
                        onChange={(e) => setNewLead((p) => ({ ...p, summary: e.target.value }))}
                        className="flex-1 rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="rounded-xl bg-navy-deep text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex flex-col sm:flex-row gap-3 justify-between">
                  <input
                    type="search"
                    placeholder="Search leads by name, company, or domain..."
                    value={leadSearch}
                    onChange={(e) => setLeadSearch(e.target.value)}
                    className="w-full sm:max-w-xs rounded-xl border border-border-hairline px-3.5 py-2 text-sm"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {(['All', ...LEAD_STATUSES] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setLeadFilter(status)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          leadFilter === status
                            ? 'bg-cobalt text-white'
                            : 'bg-surface-subtle text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {status}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Clickable Lead List */}
                  <div className="lg:col-span-7 overflow-x-auto border border-border-hairline rounded-2xl">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-surface-subtle text-xs text-ink-muted uppercase">
                        <tr>
                          <th className="px-4 py-3">Lead / Company</th>
                          <th className="px-4 py-3">Site / Channel</th>
                          <th className="px-4 py-3">Score</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-hairline">
                        {filteredLeads.map((lead) => {
                          const isSelected = selectedLead?.id === lead.id;
                          return (
                            <tr
                              key={lead.id}
                              onClick={() => setSelectedLeadId(lead.id)}
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-cobalt/[0.07]' : 'hover:bg-surface-subtle/60'
                              }`}
                            >
                              <td className="px-4 py-3">
                                <div className="font-semibold text-ink-primary">{lead.name}</div>
                                <div className="text-xs text-ink-muted">{lead.company}</div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="text-xs font-mono text-cobalt">{lead.domain}</div>
                                <div className="text-[11px] text-ink-muted">{lead.channel}</div>
                              </td>
                              <td className="px-4 py-3 font-semibold text-ink-primary">{lead.score}/100</td>
                              <td className="px-4 py-3">
                                <span className="inline-flex rounded-full bg-surface-subtle border border-border-hairline px-2.5 py-0.5 text-xs font-medium text-ink-primary">
                                  {lead.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Click-to-Inspect Lead Details Panel */}
                  <div className="lg:col-span-5 rounded-2xl border border-border-hairline bg-surface-subtle/50 p-5 space-y-4">
                    {selectedLead ? (
                      <>
                        <div className="flex items-start justify-between gap-2 border-b border-border-hairline pb-3">
                          <div>
                            <div className="text-xs font-mono text-cobalt">{selectedLead.id}</div>
                            <h3 className="text-lg font-semibold text-ink-primary">{selectedLead.name}</h3>
                            <div className="text-xs text-ink-secondary">
                              {selectedLead.company} · {selectedLead.vertical}
                            </div>
                          </div>
                          <span className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
                            ${selectedLead.dealValue.toLocaleString()}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div>
                            <span className="text-ink-muted block">Email</span>
                            <span className="font-medium text-ink-primary">{selectedLead.email}</span>
                          </div>
                          <div>
                            <span className="text-ink-muted block">Phone</span>
                            <span className="font-medium text-ink-primary">{selectedLead.phone}</span>
                          </div>
                          <div>
                            <span className="text-ink-muted block">Source Domain</span>
                            <span className="font-mono text-cobalt">{selectedLead.domain}</span>
                          </div>
                          <div>
                            <span className="text-ink-muted block">Owner</span>
                            <span className="font-medium text-ink-primary">{selectedLead.assignedTo}</span>
                          </div>
                        </div>

                        <div>
                          <div className="text-xs font-semibold text-ink-primary mb-1">AI Intake Summary</div>
                          <p className="text-xs text-ink-secondary bg-white rounded-xl border border-border-hairline p-3 leading-relaxed">
                            {selectedLead.summary}
                          </p>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-ink-primary mb-1">Update Status</label>
                          <select
                            value={selectedLead.status}
                            onChange={async (e) => {
                              await onUpdateLead(selectedLead.id, { status: e.target.value as LeadStatus });
                              notify(`Updated ${selectedLead.name} to ${e.target.value}`);
                            }}
                            className="w-full rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                          >
                            {LEAD_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-ink-primary mb-1">Lead Notes</label>
                          <textarea
                            rows={3}
                            value={draftNotes}
                            onChange={(e) => setDraftNotes(e.target.value)}
                            className="w-full rounded-xl border border-border-hairline bg-white p-3 text-xs text-ink-primary"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              await onUpdateLead(selectedLead.id, { notes: draftNotes });
                              notify('Lead notes saved.');
                            }}
                            className="mt-2 rounded-xl bg-navy-deep text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                          >
                            Save Notes
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="text-sm text-ink-muted">Click any lead row to inspect details.</p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: TEAM MEMBERS & INVITES */}
            {activeTab === 'team' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-3">
                  {saasState.team.map((member) => (
                    <div
                      key={member.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-border-hairline p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-ink-primary text-sm">{member.name}</span>
                          <span className="rounded-full bg-cobalt/10 text-cobalt px-2.5 py-0.5 text-[11px] font-semibold">
                            {member.role}
                          </span>
                          <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] text-ink-muted">
                            {member.status}
                          </span>
                        </div>
                        <div className="text-xs text-ink-muted mt-0.5">
                          {member.email} · {member.specialty}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await onRemoveMember(member.id);
                          notify(`Removed ${member.email}`);
                        }}
                        className="text-xs font-semibold text-rose-600 hover:underline self-start sm:self-center cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleInviteSubmit}
                  className="lg:col-span-5 rounded-2xl bg-surface-subtle border border-border-hairline p-5 space-y-3 h-fit"
                >
                  <h3 className="text-base font-semibold text-ink-primary">Invite Team Member</h3>
                  <p className="text-xs text-ink-secondary">
                    Seats used: {saasState.team.length} of {saasState.subscription.seatsLimit} on{' '}
                    <strong className="uppercase">{saasState.subscription.planId}</strong>.
                  </p>
                  <input
                    required
                    placeholder="Full name"
                    value={inviteForm.name}
                    onChange={(e) => setInviteForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                  />
                  <input
                    required
                    type="email"
                    placeholder="teammate@company.com"
                    value={inviteForm.email}
                    onChange={(e) => setInviteForm((p) => ({ ...p, email: e.target.value }))}
                    className="w-full rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                  />
                  <select
                    value={inviteForm.role}
                    onChange={(e) => setInviteForm((p) => ({ ...p, role: e.target.value as TeamRole }))}
                    className="w-full rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                  >
                    <option value="Admin">Admin (Full billing &amp; API access)</option>
                    <option value="Engineer">Engineer (Code, API keys &amp; webhooks)</option>
                    <option value="Operator">Operator (Leads &amp; inbox)</option>
                    <option value="Viewer">Viewer (Read-only)</option>
                  </select>
                  <input
                    placeholder="Specialty (e.g. Voice Ops, RevOps)"
                    value={inviteForm.specialty}
                    onChange={(e) => setInviteForm((p) => ({ ...p, specialty: e.target.value }))}
                    className="w-full rounded-xl border border-border-hairline bg-white px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-cobalt hover:bg-cobalt/90 text-white py-2.5 text-sm font-semibold cursor-pointer"
                  >
                    Send Team Invite
                  </button>
                </form>
              </div>
            )}

            {/* TAB 3: AI SOFTWARE TEAM & BUSINESS OPS AUTOMATION */}
            {activeTab === 'automation' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {saasState.automations.map((agent) => (
                    <div
                      key={agent.id}
                      className="rounded-2xl border border-border-hairline p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-mono text-cobalt">{agent.domain}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await onToggleAutomation(agent.id);
                              notify(`${agent.name} ${agent.enabled ? 'paused' : 'enabled'}.`);
                            }}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer ${
                              agent.enabled
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {agent.enabled ? '● Active' : 'Paused'}
                          </button>
                        </div>
                        <h4 className="font-semibold text-ink-primary text-sm">{agent.name}</h4>
                        <div className="text-xs text-ink-muted mb-2">{agent.role}</div>
                        <p className="text-xs text-ink-secondary leading-relaxed">{agent.description}</p>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-ink-muted border-t border-border-hairline pt-2.5">
                        <span>Runs today: {agent.runsToday}</span>
                        <span>Avg latency: {agent.avgLatencyMs}ms</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="lg:col-span-4 rounded-2xl bg-surface-subtle border border-border-hairline p-4 space-y-3 h-fit">
                  <h3 className="text-sm font-semibold text-ink-primary">Live Operations Feed</h3>
                  <div className="space-y-2.5 max-h-[360px] overflow-y-auto">
                    {saasState.activities.map((act) => (
                      <div key={act.id} className="rounded-xl bg-white border border-border-hairline p-3 text-xs">
                        <div className="font-semibold text-ink-primary">{act.actor}</div>
                        <div className="text-ink-secondary mt-0.5">
                          {act.action} — <span className="text-cobalt">{act.target}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: API KEYS & BILLING */}
            {activeTab === 'api' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-4">
                  <div className="flex gap-2">
                    <input
                      placeholder="New API key label (e.g. Salon Production)"
                      value={newKeyLabel}
                      onChange={(e) => setNewKeyLabel(e.target.value)}
                      className="flex-1 rounded-xl border border-border-hairline px-3.5 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await onCreateKey(newKeyLabel || `Key #${saasState.apiKeys.length + 1}`);
                        setNewKeyLabel('');
                        notify('Provisioned new API key.');
                      }}
                      className="rounded-xl bg-cobalt text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      + Create Key
                    </button>
                  </div>

                  <div className="space-y-3">
                    {saasState.apiKeys.map((key) => (
                      <div key={key.id} className="rounded-2xl border border-border-hairline p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-sm text-ink-primary">{key.label}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await onRevokeKey(key.id);
                              notify(`Revoked ${key.label}`);
                            }}
                            className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                          >
                            Revoke
                          </button>
                        </div>
                        <code className="block rounded-lg bg-surface-subtle px-3 py-2 text-xs font-mono text-ink-primary break-all">
                          {key.token}
                        </code>
                        <div className="flex flex-wrap gap-1.5">
                          {key.scopes.map((sc) => (
                            <span
                              key={sc}
                              className="rounded-md bg-cobalt/10 text-cobalt px-2 py-0.5 text-[11px] font-medium"
                            >
                              {sc}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-2xl bg-surface-subtle border border-border-hairline p-5 space-y-4 h-fit">
                  <h3 className="text-base font-semibold text-ink-primary">Active Subscription</h3>
                  <div className="rounded-xl bg-white border border-border-hairline p-4 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Plan</span>
                      <span className="font-semibold uppercase text-cobalt">{saasState.subscription.planId}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Billing Cycle</span>
                      <span className="font-medium capitalize">{saasState.subscription.billingCycle}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Payment Method</span>
                      <span className="font-medium">{saasState.subscription.paymentMethod}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Monthly API Quota</span>
                      <span className="font-medium">{saasState.subscription.apiQuotaMonthly.toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-ink-primary">Quick Switch Payment Tier</div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['starter', 'growth', 'enterprise'] as PlanId[]).map((pid) => (
                        <button
                          key={pid}
                          type="button"
                          onClick={async () => {
                            await onSelectPlan(
                              pid,
                              saasState.subscription.billingCycle,
                              saasState.subscription.paymentMethod,
                            );
                            notify(`Switched to ${pid.toUpperCase()} plan.`);
                          }}
                          className={`rounded-xl py-2 text-xs font-semibold uppercase cursor-pointer ${
                            saasState.subscription.planId === pid
                              ? 'bg-navy-deep text-white'
                              : 'bg-white border border-border-hairline text-ink-secondary'
                          }`}
                        >
                          {pid}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
