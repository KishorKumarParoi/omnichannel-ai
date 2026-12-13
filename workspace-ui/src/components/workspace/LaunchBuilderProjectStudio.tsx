import { useEffect, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Globe,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  bindProvisioningProjectDomain,
  fetchWebsiteAiSuggestions,
  upsertProvisioningProject,
} from '../../data/apiClient';
import type {
  ProjectAiProvider,
  ProvisioningWebsiteService,
  WebsiteAiSuggestion,
  WorkspaceProject,
} from '../../types/workspace';
import { BoardInnerCard, BoardTrayCard } from './BoardSurface';
import { NamecheapAdvancedDnsPanel } from './NamecheapAdvancedDnsPanel';

interface LaunchBuilderProjectStudioProps {
  tenantId: string;
  projects: WorkspaceProject[];
  activeProjectId: string;
  businessName: string;
  businessGoal: string;
  industry: string;
  tagline: string;
  heroHeadline: string;
  primaryColor: string;
  services: ProvisioningWebsiteService[];
  onProjectsChange: (projects: WorkspaceProject[]) => void;
  onSelectProject: (project: WorkspaceProject) => void;
  onApplyWebsiteDraft: (draft: {
    businessName?: string;
    tagline?: string;
    heroHeadline?: string;
    primaryColor?: string;
    services?: ProvisioningWebsiteService[];
    slug?: string;
  }) => void;
  onShowToast: (message: string) => void;
}

const AI_PROVIDERS: Array<{ id: ProjectAiProvider; label: string }> = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'gemini', label: 'Gemini' },
];

function slugifyProject(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || 'my-project'
  );
}

export function LaunchBuilderProjectStudio({
  tenantId,
  projects,
  activeProjectId,
  businessName,
  businessGoal,
  industry,
  tagline,
  heroHeadline,
  primaryColor,
  services,
  onProjectsChange,
  onSelectProject,
  onApplyWebsiteDraft,
  onShowToast,
}: LaunchBuilderProjectStudioProps) {
  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  const [sourceMode, setSourceMode] = useState<'template' | 'github'>(
    activeProject?.source_type === 'github' ? 'github' : 'template'
  );
  const [aiProvider, setAiProvider] = useState<ProjectAiProvider>(
    activeProject?.ai_provider || 'claude'
  );
  const [aiPrompt, setAiPrompt] = useState('');
  const [suggestion, setSuggestion] = useState<WebsiteAiSuggestion | null>(null);
  const [loadingSuggest, setLoadingSuggest] = useState(false);

  // Domain / Subdomain real-time controls
  const [domainMode, setDomainMode] = useState<'subdomain' | 'custom'>(
    activeProject?.domain_mode === 'custom' ? 'custom' : 'subdomain'
  );
  const [subdomainSlug, setSubdomainSlug] = useState(
    activeProject?.slug || slugifyProject(businessName)
  );
  const [customDomain, setCustomDomain] = useState(activeProject?.custom_domain || '');
  const [bindingDomain, setBindingDomain] = useState(false);

  // New / GitHub Project creation fields
  const [projectName, setProjectName] = useState(activeProject?.project_name || businessName || 'Main Site');
  const [githubRepoUrl, setGithubRepoUrl] = useState(activeProject?.github_repo_url || '');
  const [githubBranch, setGithubBranch] = useState(activeProject?.github_branch || 'main');
  const [framework, setFramework] = useState(activeProject?.framework || 'auto');
  const [rootDir, setRootDir] = useState(activeProject?.root_directory || '.');
  const [buildCommand, setBuildCommand] = useState(activeProject?.build_command || 'npm run build');
  const [savingProject, setSavingProject] = useState(false);
  const [creatingNew, setCreatingNew] = useState(false);

  useEffect(() => {
    if (!activeProject) return;
    setProjectName(activeProject.project_name);
    setSubdomainSlug(activeProject.slug);
    setDomainMode(activeProject.domain_mode);
    setCustomDomain(activeProject.custom_domain || '');
    setSourceMode(activeProject.source_type);
    setGithubRepoUrl(activeProject.github_repo_url || '');
    setGithubBranch(activeProject.github_branch || 'main');
    setFramework(activeProject.framework || 'auto');
    setRootDir(activeProject.root_directory || '.');
    setBuildCommand(activeProject.build_command || '');
    setAiProvider(activeProject.ai_provider || 'claude');
  }, [activeProject?.id]);

  // Real-time debounced Agent Brain + AI suggestions as user types
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoadingSuggest(true);
      try {
        const res = await fetchWebsiteAiSuggestions({
          tenant_id: tenantId,
          business_name: businessName || projectName,
          business_goal: businessGoal,
          industry,
          slug: subdomainSlug || slugifyProject(businessName || projectName),
          ai_provider: aiProvider,
          prompt: aiPrompt,
          current_headline: heroHeadline,
          current_tagline: tagline,
        });
        if (!cancelled) setSuggestion(res.data);
      } finally {
        if (!cancelled) setLoadingSuggest(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tenantId, businessName, projectName, businessGoal, industry, subdomainSlug, aiProvider, aiPrompt]);

  async function handleAskAiNow() {
    setLoadingSuggest(true);
    try {
      const res = await fetchWebsiteAiSuggestions({
        tenant_id: tenantId,
        business_name: businessName || projectName,
        business_goal: businessGoal,
        industry,
        slug: subdomainSlug || slugifyProject(businessName || projectName),
        ai_provider: aiProvider,
        prompt: aiPrompt,
      });
      setSuggestion(res.data);
      onShowToast(`${res.data.provider_label} + Agent Brain refreshed suggestions.`);
    } finally {
      setLoadingSuggest(false);
    }
  }

  function handleApplySuggestion() {
    if (!suggestion) return;
    setSubdomainSlug(suggestion.suggested_slug);
    onApplyWebsiteDraft({
      tagline: suggestion.suggested_tagline,
      heroHeadline: suggestion.suggested_headline,
      primaryColor: suggestion.suggested_primary_color,
      services: suggestion.suggested_services.length ? suggestion.suggested_services : undefined,
      slug: suggestion.suggested_slug,
    });
    onShowToast(`Applied ${suggestion.provider_label} + Agent Brain draft to live website.`);
  }

  async function handleSaveProject(forceNew = false) {
    const cleanName = (projectName || businessName || 'Main Project').trim();
    if (sourceMode === 'github' && !githubRepoUrl.trim()) {
      onShowToast('Enter a GitHub repository URL or owner/repo first.');
      return;
    }
    setSavingProject(true);
    try {
      const res = await upsertProvisioningProject({
        tenant_id: tenantId,
        project_id: forceNew || creatingNew ? undefined : activeProject?.id,
        project_name: cleanName,
        slug: slugifyProject(subdomainSlug || cleanName),
        source_type: sourceMode,
        github_repo_url: sourceMode === 'github' ? githubRepoUrl.trim() : '',
        github_branch: githubBranch.trim() || 'main',
        framework,
        root_directory: rootDir.trim() || '.',
        build_command: buildCommand.trim(),
        domain_mode: domainMode,
        custom_domain: domainMode === 'custom' ? customDomain.trim() : '',
        ai_provider: aiProvider,
        business_name: businessName || cleanName,
        tagline,
        hero_headline: heroHeadline,
        primary_color: primaryColor,
        services,
      });
      const saved = res.data;
      const exists = projects.some((p) => p.id === saved.id);
      const next = exists
        ? projects.map((p) => (p.id === saved.id ? saved : p))
        : [saved, ...projects];
      onProjectsChange(next);
      onSelectProject(saved);
      setCreatingNew(false);
      onShowToast(`Project "${saved.project_name}" live at ${saved.live_url}`);
    } finally {
      setSavingProject(false);
    }
  }

  async function handleBindDomainNow() {
    if (!activeProject) {
      await handleSaveProject(true);
      return;
    }
    setBindingDomain(true);
    try {
      const res = await bindProvisioningProjectDomain({
        tenant_id: tenantId,
        project_id: activeProject.id,
        domain_mode: domainMode,
        slug: slugifyProject(subdomainSlug),
        custom_domain: customDomain.trim(),
      });
      if (res.data) {
        const updated = res.data;
        onProjectsChange(projects.map((p) => (p.id === updated.id ? updated : p)));
        onSelectProject(updated);
        onShowToast(`Bound ${updated.live_url}`);
      } else {
        onShowToast('Domain binding saved locally.');
      }
    } finally {
      setBindingDomain(false);
    }
  }

  const effectiveLiveUrl =
    domainMode === 'custom' && customDomain.trim()
      ? `https://${customDomain.trim().replace(/^https?:\/\//, '')}`
      : `https://${slugifyProject(subdomainSlug)}.omnivoice.chat`;

  return (
    <BoardTrayCard
      title="0. Projects, Agent Brain AI & Real-Time Domain / GitHub Import"
      description="Create projects, get real-time suggestions from connected Agent Brain models (Claude, Codex, Antigravity, Gemini), bind a subdomain or custom domain live, or import a GitHub repo."
      icon={FolderGit2}
      iconTone="info"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono text-[10px]">
            {projects.length} Project{projects.length === 1 ? '' : 's'}
          </Badge>
          <a
            href={activeProject?.live_url || effectiveLiveUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
          >
            {activeProject?.live_url || effectiveLiveUrl}
            <ExternalLink className="size-3" />
          </a>
        </div>
      }
      bodyVariant="tray"
    >
      <div className="flex flex-col gap-3">
        {/* Project switcher + mode selector */}
        <BoardInnerCard className="flex flex-wrap items-center justify-between gap-2 p-3">
          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 0 && !creatingNew && (
              <Select
                value={activeProject?.id || ''}
                onValueChange={(id) => {
                  const found = projects.find((p) => p.id === id);
                  if (found) onSelectProject(found);
                }}
              >
                <SelectTrigger className="h-8 w-56 text-xs">
                  <SelectValue placeholder="Select project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.project_name} ({p.source_type === 'github' ? 'GitHub' : 'AI Site'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Button
              type="button"
              size="sm"
              variant={creatingNew ? 'default' : 'outline'}
              onClick={() => {
                setCreatingNew(true);
                setProjectName('');
                setSubdomainSlug('');
              }}
            >
              <Plus className="mr-1 size-3.5" />
              New Project
            </Button>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setSourceMode('template')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                sourceMode === 'template'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              AI Site + Agent Brain
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('github')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                sourceMode === 'github'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <GitBranch className="size-3.5" />
              Import GitHub Repo
            </button>
          </div>
        </BoardInnerCard>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Left: AI Suggestions + Agent Brain OR GitHub Import */}
          <BoardInnerCard className="flex flex-col gap-3 p-4 lg:col-span-7">
            {sourceMode === 'template' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Brain className="size-4 text-primary" />
                    <span className="text-xs font-semibold">
                      Connected Agent Brain Co-Builder
                    </span>
                    {loadingSuggest && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                  </div>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {suggestion?.brain_context_used.memories ?? 0} memories ·{' '}
                    {suggestion?.brain_context_used.documents ?? 0} docs
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {AI_PROVIDERS.map((p) => {
                    const isConn = suggestion?.connected_providers?.[p.id]?.connected;
                    const active = aiProvider === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setAiProvider(p.id)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-card text-muted-foreground hover:text-foreground'
                        )}
                      >
                        <span>{p.label}</span>
                        {isConn && <CheckCircle2 className="size-3 text-emerald-500" />}
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2">
                  <Input
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder={`Ask ${aiProvider} + Agent Brain to tailor headline, pricing & offer...`}
                    className="h-8 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleAskAiNow}
                    disabled={loadingSuggest}
                  >
                    <Sparkles className="mr-1 size-3.5" />
                    Suggest
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleApplySuggestion}
                    disabled={!suggestion}
                  >
                    <Wand2 className="mr-1 size-3.5" />
                    Apply
                  </Button>
                </div>

                {suggestion && suggestion.ai_recommendations.length > 0 && (
                  <ul className="space-y-1 rounded-lg border border-border/70 bg-muted/30 p-2.5 text-[11px] text-muted-foreground">
                    {suggestion.ai_recommendations.map((rec, i) => (
                      <li key={i} className="leading-snug">
                        • {rec}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <GitBranch className="size-4 text-primary" />
                    Import GitHub Repository (Vercel-style)
                  </div>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    Auto Build &amp; Route
                  </Badge>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="lb-gh-name" className="text-[11px]">Project Name</Label>
                    <Input
                      id="lb-gh-name"
                      value={projectName}
                      onChange={(e) => {
                        setProjectName(e.target.value);
                        if (!activeProject || creatingNew) {
                          setSubdomainSlug(slugifyProject(e.target.value));
                        }
                      }}
                      placeholder="salon-booking-portal"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lb-gh-repo" className="text-[11px]">GitHub Repository</Label>
                    <Input
                      id="lb-gh-repo"
                      value={githubRepoUrl}
                      onChange={(e) => setGithubRepoUrl(e.target.value)}
                      placeholder="https://github.com/owner/repo"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lb-gh-branch" className="text-[11px]">Branch</Label>
                    <Input
                      id="lb-gh-branch"
                      value={githubBranch}
                      onChange={(e) => setGithubBranch(e.target.value)}
                      placeholder="main"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lb-gh-fw" className="text-[11px]">Framework Preset</Label>
                    <Select value={framework} onValueChange={(v) => setFramework(v || 'auto')}>
                      <SelectTrigger id="lb-gh-fw" className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto Detect</SelectItem>
                        <SelectItem value="vite">Vite / React</SelectItem>
                        <SelectItem value="nextjs">Next.js</SelectItem>
                        <SelectItem value="fastapi">FastAPI / Python</SelectItem>
                        <SelectItem value="static">Static HTML</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lb-gh-root" className="text-[11px]">Root Directory</Label>
                    <Input
                      id="lb-gh-root"
                      value={rootDir}
                      onChange={(e) => setRootDir(e.target.value)}
                      placeholder="."
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lb-gh-cmd" className="text-[11px]">Build Command</Label>
                    <Input
                      id="lb-gh-cmd"
                      value={buildCommand}
                      onChange={(e) => setBuildCommand(e.target.value)}
                      placeholder="npm run build"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </div>
              </>
            )}
          </BoardInnerCard>

          {/* Right: Real-time Subdomain / Custom Domain + Save Project */}
          <BoardInnerCard className="flex flex-col justify-between gap-3 p-4 lg:col-span-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Globe className="size-4 text-primary" />
                  Live Subdomain / Custom Domain
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setDomainMode('subdomain')}
                    className={cn(
                      'rounded px-2 py-0.5 text-[11px] font-medium',
                      domainMode === 'subdomain'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    Subdomain
                  </button>
                  <button
                    type="button"
                    onClick={() => setDomainMode('custom')}
                    className={cn(
                      'rounded px-2 py-0.5 text-[11px] font-medium',
                      domainMode === 'custom'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    Custom Domain
                  </button>
                </div>
              </div>

              {sourceMode === 'template' && (
                <div className="space-y-1">
                  <Label htmlFor="lb-proj-name" className="text-[11px]">Project Name</Label>
                  <Input
                    id="lb-proj-name"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="My OmniVoice Site"
                    className="h-8 text-xs"
                  />
                </div>
              )}

              {domainMode === 'subdomain' ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="lb-sub-slug" className="text-[11px]">Subdomain Slug</Label>
                    {suggestion && (
                      <Badge
                        variant={suggestion.subdomain_available ? 'success' : 'outline'}
                        className="text-[10px]"
                      >
                        {suggestion.subdomain_available ? 'Available Live' : 'In Use'}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <Input
                      id="lb-sub-slug"
                      value={subdomainSlug}
                      onChange={(e) => setSubdomainSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                      placeholder="your-brand"
                      className="h-8 font-mono text-xs"
                    />
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      .omnivoice.chat
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="lb-custom-dom" className="text-[11px]">Custom Domain</Label>
                  <Input
                    id="lb-custom-dom"
                    value={customDomain}
                    onChange={(e) => setCustomDomain(e.target.value)}
                    placeholder="book.yourdomain.com"
                    className="h-8 font-mono text-xs"
                  />
                  <NamecheapAdvancedDnsPanel
                    tenantId={tenantId}
                    projectId={activeProject?.id}
                    customDomain={customDomain}
                    slug={slugifyProject(subdomainSlug)}
                    domainVerified={Boolean(activeProject?.domain_verified)}
                    onProjectUpdated={(updated) => {
                      onProjectsChange(projects.map((p) => (p.id === updated.id ? updated : p)));
                      onSelectProject(updated);
                    }}
                    onShowToast={onShowToast}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleBindDomainNow}
                disabled={bindingDomain}
              >
                {bindingDomain ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Link2 className="mr-1 size-3.5" />}
                {domainMode === 'custom' ? 'Bind Domain' : 'Bind Subdomain'}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => handleSaveProject(creatingNew)}
                disabled={savingProject}
              >
                {savingProject && <Loader2 className="mr-1 size-3.5 animate-spin" />}
                {sourceMode === 'github'
                  ? creatingNew
                    ? 'Create & Import Repo'
                    : 'Sync GitHub Project'
                  : creatingNew
                    ? 'Create Project'
                    : 'Save & Publish Project'}
              </Button>
            </div>
          </BoardInnerCard>
        </div>
      </div>
    </BoardTrayCard>
  );
}
