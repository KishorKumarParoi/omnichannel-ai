import { useState } from 'react';
import { SPECIALIST_SITES } from '../data/saasData';

interface SpecialistNetworkSectionProps {
  onOpenDashboard: () => void;
  onJumpToApi: () => void;
}

export function SpecialistNetworkSection({ onOpenDashboard, onJumpToApi }: SpecialistNetworkSectionProps) {
  const [activeFilter, setActiveFilter] = useState<'all' | 'flagship' | 'verticals'>('all');
  const flagship = SPECIALIST_SITES.find((site) => site.isFlagship) ?? SPECIALIST_SITES[0];

  const visibleSites = SPECIALIST_SITES.filter((site) => {
    if (activeFilter === 'flagship') return Boolean(site.isFlagship);
    if (activeFilter === 'verticals') return !site.isFlagship;
    return true;
  });

  return (
    <section id="network" className="py-20 md:py-24 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Flagship OmniVoice.chat Spotlight */}
        <div className="rounded-3xl bg-navy-deep text-white p-8 md:p-12 mb-16 border border-white/10 shadow-xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-5">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-sky-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
                Flagship Live Product · omnivoice.chat
              </div>
              <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-white">
                OmniVoice.chat — Your 24/7 AI Voice &amp; WhatsApp Receptionist
              </h2>
              <p className="text-base text-slate-300 leading-relaxed max-w-2xl">
                Our flagship production platform inside AISOLN.biz. Handles sub-500ms inbound PSTN &amp; WebRTC voice
                calls, syncs Meta WhatsApp &amp; Telnyx SMS conversations, and books directly into Google Calendar and
                your B2B Lead Dashboard.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {flagship.capabilities.map((cap) => (
                  <span
                    key={cap}
                    className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-slate-200"
                  >
                    {cap}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <a
                  href="https://omnivoice.chat"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-xl bg-cobalt hover:bg-cobalt/90 text-white px-5 py-3 text-sm font-semibold transition-colors"
                >
                  Launch omnivoice.chat ↗
                </a>
                <button
                  type="button"
                  onClick={onJumpToApi}
                  className="inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/15 text-white px-5 py-3 text-sm font-semibold transition-colors cursor-pointer"
                >
                  Get OmniVoice API Key
                </button>
                <button
                  type="button"
                  onClick={onOpenDashboard}
                  className="inline-flex items-center justify-center rounded-xl border border-white/20 hover:bg-white/10 text-white px-5 py-3 text-sm font-semibold transition-colors cursor-pointer"
                >
                  Open Live Lead Dashboard
                </button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl bg-slate-900/90 border border-white/10 p-5 space-y-4">
                <div className="flex items-center justify-between text-xs text-slate-400 border-b border-white/10 pb-3">
                  <span className="font-mono text-sky-300">https://omnivoice.chat</span>
                  <span className="text-emerald-400 font-medium">● Production Live</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-white/5 p-3.5 border border-white/10">
                    <div className="text-xs text-slate-400">Voice Turnaround</div>
                    <div className="text-xl font-semibold text-white mt-1">&lt; 500ms</div>
                    <div className="text-[11px] text-emerald-400 mt-0.5">Deepgram + Cartesia</div>
                  </div>
                  <div className="rounded-xl bg-white/5 p-3.5 border border-white/10">
                    <div className="text-xs text-slate-400">WhatsApp Sync</div>
                    <div className="text-xl font-semibold text-white mt-1">Two-Way</div>
                    <div className="text-[11px] text-sky-300 mt-0.5">Meta Cloud + Telnyx</div>
                  </div>
                  <div className="rounded-xl bg-white/5 p-3.5 border border-white/10">
                    <div className="text-xs text-slate-400">Calendar Engine</div>
                    <div className="text-xl font-semibold text-white mt-1">Real-Time</div>
                    <div className="text-[11px] text-slate-300 mt-0.5">Google Calendar + DB</div>
                  </div>
                  <div className="rounded-xl bg-white/5 p-3.5 border border-white/10">
                    <div className="text-xs text-slate-400">B2B Multi-Tenancy</div>
                    <div className="text-xl font-semibold text-white mt-1">API Ready</div>
                    <div className="text-[11px] text-slate-300 mt-0.5">Scoped Bearer Keys</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 10 Domain-Specialist Websites Grid */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div>
            <p className="eyebrow text-cobalt mb-2">AISOLN Ecosystem · 10 Specialist Sites</p>
            <h2 className="h2 text-ink-primary">One B2B AI platform powering 10 domain-specialist websites.</h2>
          </div>
          <div className="inline-flex rounded-xl bg-surface-subtle p-1 border border-border-hairline">
            {(['all', 'flagship', 'verticals'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveFilter(tab)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeFilter === tab
                    ? 'bg-navy-deep text-white'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {tab === 'all' ? 'All 10 Sites' : tab === 'flagship' ? 'Flagship (OmniVoice)' : '9 Vertical Sites'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleSites.map((site, idx) => (
            <div
              key={site.id}
              className={`rounded-2xl p-6 border transition-all flex flex-col justify-between ${
                site.isFlagship
                  ? 'bg-cobalt/[0.04] border-cobalt/40 shadow-sm'
                  : 'bg-surface-subtle/60 border-border-hairline hover:border-cobalt/30'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    #{String(idx + 1).padStart(2, '0')} · {site.category}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      site.isFlagship
                        ? 'bg-cobalt text-white'
                        : 'bg-white border border-border-hairline text-ink-secondary'
                    }`}
                  >
                    {site.badge}
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-ink-primary">{site.name}</h3>
                <div className="text-xs font-mono text-cobalt mt-0.5 mb-3">{site.domain}</div>
                <p className="text-sm text-ink-secondary leading-relaxed mb-4">{site.summary}</p>
                <div className="flex flex-wrap gap-1.5 mb-5">
                  {site.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="rounded-md bg-white border border-border-hairline px-2 py-0.5 text-[11px] text-ink-secondary"
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-border-hairline text-xs">
                <span className="text-ink-muted font-medium">{site.latencyOrStat}</span>
                <div className="flex items-center gap-2">
                  {site.isFlagship ? (
                    <a
                      href={site.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-cobalt hover:underline"
                    >
                      Visit Live ↗
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenDashboard}
                      className="font-semibold text-cobalt hover:underline cursor-pointer"
                    >
                      Inspect in Dashboard →
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
