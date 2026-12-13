import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  RiGroupLine,
  RiLineChartLine,
  RiMailLine,
  RiSparkling2Line,
} from '@remixicon/react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  BarChart3,
  Calendar,
  Check,
  Clock,
  Copy,
  Film,
  Image as ImageIcon,
  Layers,
  Mail,
  Megaphone,
  Palette,
  Plus,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { StatCards, type Stat } from '@/components/application/dashboard/stat-cards';
import { getWorkspaceAuthHeaders, listColdEmailCampaignsApi } from '../../data/apiClient';
import { ToastType } from '../../types/omnibook';
import {
  EmailCampaign,
  SocialPost,
  WorkspaceTenant,
} from '../../types/workspace';
import { formatNumber, getInitials } from '../../utils/formatters';
import { BoardDataTable } from './BoardDataTable';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardStatusTile,
  BoardTrayCard,
} from './BoardSurface';
import { SparkAreaTrendChart } from './Charts';
import { PostStudioDesigner } from './PostStudioDesigner';
import { WorkspaceDialog } from './WorkspaceDialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

const SOCIAL_PLATFORMS = ['Instagram', 'Facebook', 'LinkedIn', 'X'] as const;

const EMAIL_TEMPLATE_OPTIONS = [
  {
    label: 'VIP Re-engagement + Direct WhatsApp Link',
    value: 'VIP Re-engagement + Direct WhatsApp Link',
  },
  { label: 'B2B Partnership Cold Intro', value: 'B2B Partnership Cold Intro' },
  { label: 'Series Follow-Up Reminder', value: 'Series Follow-Up Reminder' },
];

const EMAIL_SEGMENT_OPTIONS = [
  { label: 'VIP & Returning Members (90d)', value: 'VIP & Returning Members (90d)' },
  { label: 'Unbooked Inbound Leads (30d)', value: 'Unbooked Inbound Leads (30d)' },
  { label: 'Local Corporate HR Partners', value: 'Local Corporate HR Partners' },
];

type MarketingTab = 'social' | 'studio' | 'ai-studio' | 'email' | 'analytics';

type SocialChannelKey = 'facebook' | 'linkedin' | 'instagram' | 'x';

interface ChannelConnectionState {
  provider: SocialChannelKey;
  displayName: string;
  connected: boolean;
  accountName: string;
}

interface PersistedPostMeta {
  mediaUrl?: string;
  mediaLabel?: string;
  backendIds?: string[];
  syncState?: 'synced' | 'local';
}

const DEFAULT_CHANNEL_CONNECTIONS: ChannelConnectionState[] = [
  { provider: 'facebook', displayName: 'Facebook', connected: false, accountName: '' },
  { provider: 'linkedin', displayName: 'LinkedIn', connected: false, accountName: '' },
  { provider: 'instagram', displayName: 'Instagram', connected: false, accountName: '' },
  { provider: 'x', displayName: 'X', connected: false, accountName: '' },
];

function toPlatformLabel(raw: string): SocialPost['platforms'][number] {
  const k = raw.trim().toLowerCase();
  if (k === 'facebook' || k === 'fb') return 'Facebook';
  if (k === 'linkedin' || k === 'li') return 'LinkedIn';
  if (k === 'x' || k === 'twitter') return 'X';
  return 'Instagram';
}

function getLocalPostsStorageKey(workspaceId: string) {
  return `omnivoice_scheduled_posts_${workspaceId}`;
}

type AiContentMode = 'seo' | 'reels' | 'article';

const ASSET_FORMAT_PRESETS = [
  {
    id: 'reel-916',
    label: 'Instagram Reel / TikTok (9:16)',
    dimensions: '1080 × 1920 px',
    safeZone: 'Top 14% · Bottom 20% clear for UI & captions',
    fpsCodec: '30/60 fps · H.264 MP4 · -14 LUFS audio',
  },
  {
    id: 'ig-feed-45',
    label: 'Instagram / Facebook Feed (4:5)',
    dimensions: '1080 × 1350 px',
    safeZone: '80 px outer margin · 72 dpi sRGB',
    fpsCodec: 'PNG / JPG (90% quality) or MP4 < 60s',
  },
  {
    id: 'li-fb-card',
    label: 'LinkedIn & Facebook Link Card',
    dimensions: '1200 × 628 px',
    safeZone: '60 px outer margin · max 20% text',
    fpsCodec: 'PNG / JPG · sRGB IEC61966-2.1',
  },
  {
    id: 'x-card',
    label: 'X (Twitter) Media Post (16:9)',
    dimensions: '1600 × 900 px',
    safeZone: '64 px outer margin · high-contrast focal center',
    fpsCodec: 'PNG / MP4 · max 512 MB',
  },
] as const;

const BRAND_KIT_PRESETS = [
  {
    id: 'signature-blue',
    name: 'OmniVoice Signature',
    primary: '#2563EB',
    surface: '#0F172A',
    accent: '#10B981',
    fonts: 'Plus Jakarta Sans (Display) + JetBrains Mono (Stats)',
  },
  {
    id: 'editorial-ivory',
    name: 'Luxury Studio Ivory',
    primary: '#1E293B',
    surface: '#FAF8F5',
    accent: '#D97706',
    fonts: 'Cormorant Garamond (Headlines) + Inter (Body)',
  },
  {
    id: 'high-contrast',
    name: 'Viral Hook High-Contrast',
    primary: '#7C3AED',
    surface: '#111827',
    accent: '#FACC15',
    fonts: 'Geist Bold (Captions) + Inter (Subtitles)',
  },
] as const;

const EXPORT_CHECKLIST_ITEMS = [
  '3-second visual + text hook above the fold',
  '9:16 / 4:5 safe-zone margins verified (no UI overlap)',
  'Auto-captions burned in (max 2 lines, high contrast)',
  'Audio normalized to -14 LUFS (voiceover clear over BGM)',
  'WhatsApp / DM keyword CTA on final 2-second end-card',
  'Exported in sRGB color profile with descriptive SEO filename',
] as const;

interface MarketingHubViewProps {
  workspace: WorkspaceTenant;
  onUpdateWorkspace: (updater: (prev: WorkspaceTenant) => WorkspaceTenant) => void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

export function MarketingHubView({
  workspace,
  onUpdateWorkspace,
  onShowToast,
}: MarketingHubViewProps) {
  const [activeTab, setActiveTab] = useState<MarketingTab>('social');
  const [socialViewMode, setSocialViewMode] = useState<'list' | 'calendar'>('list');

  // Social Composer state
  const [postTitle, setPostTitle] = useState('');
  const [postContent, setPostContent] = useState(
    'Skip phone hold times—reply "BOOK" on WhatsApp or Instagram DM to lock in your consultation with instant calendar reminders.'
  );
  const [postCampaign, setPostCampaign] = useState('Q4 Retention');
  const [postSchedule, setPostSchedule] = useState('2026-12-10 10:00 AM');
  const [selectedPlatforms, setSelectedPlatforms] = useState<
    SocialPost['platforms']
  >(['Instagram', 'Facebook']);
  const [attachedMediaUrl, setAttachedMediaUrl] = useState<string>('');
  const [attachedMediaLabel, setAttachedMediaLabel] = useState<string>('');
  const [previewPlatform, setPreviewPlatform] = useState<SocialPost['platforms'][number]>('Instagram');
  const [postSaving, setPostSaving] = useState(false);

  // Connected Social Channels & Persisted Post Metadata
  const [channelConnections, setChannelConnections] = useState<ChannelConnectionState[]>(
    DEFAULT_CHANNEL_CONNECTIONS
  );
  const [postMetaById, setPostMetaById] = useState<Record<string, PersistedPostMeta>>({});
  const [statusFilter, setStatusFilter] = useState<'All' | SocialPost['status']>('All');
  const [platformFilter, setPlatformFilter] = useState<'All' | SocialPost['platforms'][number]>('All');

  useEffect(() => {
    let active = true;
    async function hydrateConnectionsAndPosts() {
      try {
        const res = await fetch(`/api/oauth/connections?tenant_id=${encodeURIComponent(workspace.id)}`, {
          headers: getWorkspaceAuthHeaders(workspace.id),
        });
        if (res.ok && active) {
          const json = await res.json();
          const list = Array.isArray(json?.connections) ? json.connections : [];
          const mapped: ChannelConnectionState[] = (
            ['facebook', 'linkedin', 'instagram', 'x'] as const
          ).map((prov) => {
            const found = list.find((c: { provider?: string }) => c.provider === prov);
            return {
              provider: prov,
              displayName: found?.display_name || toPlatformLabel(prov),
              connected: Boolean(found?.connected),
              accountName: found?.account_name || '',
            };
          });
          setChannelConnections(mapped);
        }
      } catch {
        // Offline / local mode fallback
      }

      // Load local persisted posts for this workspace
      try {
        const raw = localStorage.getItem(getLocalPostsStorageKey(workspace.id));
        if (raw && active) {
          const parsed = JSON.parse(raw) as {
            posts?: SocialPost[];
            meta?: Record<string, PersistedPostMeta>;
          };
          if (parsed.meta) {
            setPostMetaById((prev) => ({ ...parsed.meta, ...prev }));
          }
          if (Array.isArray(parsed.posts) && parsed.posts.length > 0) {
            onUpdateWorkspace((prev) => {
              const existingIds = new Set(prev.socialPosts.map((p) => p.id));
              const merged = [
                ...parsed.posts!.filter((p) => !existingIds.has(p.id)),
                ...prev.socialPosts,
              ];
              return { ...prev, socialPosts: merged };
            });
          }
        }
      } catch {
        // Ignore storage errors
      }

      // Sync from backend /api/workspace/posts when authenticated
      try {
        const res = await fetch(`/api/workspace/posts?tenant_id=${encodeURIComponent(workspace.id)}`, {
          headers: getWorkspaceAuthHeaders(workspace.id),
        });
        if (res.ok && active) {
          const json = await res.json();
          const rows = Array.isArray(json?.posts) ? json.posts : [];
          if (rows.length > 0) {
            const backendPosts: SocialPost[] = rows.map(
              (r: {
                id: string;
                platform: string;
                content: string;
                scheduled_for?: string;
                campaign_name?: string;
                status?: string;
              }) => ({
                id: r.id,
                title: r.campaign_name ? `${r.campaign_name} (${toPlatformLabel(r.platform)})` : `Scheduled ${toPlatformLabel(r.platform)} Post`,
                content: r.content,
                platforms: [toPlatformLabel(r.platform)],
                status:
                  r.status === 'published'
                    ? 'Published'
                    : r.status === 'draft'
                    ? 'Draft'
                    : 'Scheduled',
                scheduledFor: r.scheduled_for || 'Scheduled',
                campaign: r.campaign_name || 'Workspace Queue',
                estimatedReach: 4100,
              })
            );
            const metaPatch: Record<string, PersistedPostMeta> = {};
            rows.forEach((r: { id: string; media_url?: string }) => {
              metaPatch[r.id] = {
                mediaUrl: r.media_url || undefined,
                backendIds: [r.id],
                syncState: 'synced',
              };
            });
            setPostMetaById((prev) => ({ ...prev, ...metaPatch }));
            onUpdateWorkspace((prev) => {
              const existingIds = new Set(prev.socialPosts.map((p) => p.id));
              const newOnes = backendPosts.filter((p) => !existingIds.has(p.id));
              return newOnes.length > 0
                ? { ...prev, socialPosts: [...newOnes, ...prev.socialPosts] }
                : prev;
            });
          }
        }
      } catch {
        // Unauthenticated or offline mode uses local persistence
      }
    }
    hydrateConnectionsAndPosts();
    return () => {
      active = false;
    };
  }, [workspace.id, onUpdateWorkspace]);

  function persistLocalPosts(posts: SocialPost[], meta: Record<string, PersistedPostMeta>) {
    try {
      localStorage.setItem(
        getLocalPostsStorageKey(workspace.id),
        JSON.stringify({ posts: posts.slice(0, 80), meta })
      );
    } catch {
      // ignore quota errors
    }
  }

  // Email Campaign Modal state
  const [campaignModalOpen, setCampaignModalOpen] = useState(false);
  const [campName, setCampName] = useState('');
  const [campSubject, setCampSubject] = useState('');
  const [campTemplate, setCampTemplate] = useState(
    'VIP Re-engagement + Direct WhatsApp Link'
  );
  const [campSegment, setCampSegment] = useState('VIP & Returning Members (90d)');
  const [campDate, setCampDate] = useState('Nov 30, 2026');
  const [campBatchSize, setCampBatchSize] = useState(250);
  const [campRecipientsRaw, setCampRecipientsRaw] = useState('');

  // Bulk Post Scheduler state (20-30 posts across FB, IG, LinkedIn, X)
  const [bulkCount, setBulkCount] = useState(24);
  const [bulkCampaign, setBulkCampaign] = useState('30-Day Omnichannel Growth');
  const [bulkCadence, setBulkCadence] = useState('Daily · 10:00 AM');
  const [bulkTopicsRaw, setBulkTopicsRaw] = useState(
    '24/7 AI receptionist saves 18 hrs/week\nBehind-the-scenes client transformation\nInstant WhatsApp booking walkthrough\nWhy missed calls cost $1,200/mo\nVIP loyalty perk announcement'
  );
  const [bulkBusy, setBulkBusy] = useState(false);

  // Claude AI SEO / Viral Reels / Article Generator state
  const [aiMode, setAiMode] = useState<AiContentMode>('reels');
  const [aiTopic, setAiTopic] = useState('Zero-missed-call AI booking for luxury salons & clinics');
  const [aiKeyword, setAiKeyword] = useState('AI salon receptionist');
  const [aiTone, setAiTone] = useState('High-Converting');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiOutput, setAiOutput] = useState<{
    title: string;
    metaOrHook: string;
    body: string;
    hashtags: string[];
    source: string;
  }>({
    title: 'Stop Losing $1,400/Week to Voicemail (3-Second Hook)',
    metaOrHook: 'HOOK (0-3s): "POV: Your front desk is busy and 4 new clients just hung up."',
    body:
      'BEAT 1 (3-9s): Show phone ringing while stylists are with clients. Overlay: "62% of callers never leave a voicemail."\n' +
      'BEAT 2 (9-18s): Cut to OmniVoice AI answering in 400ms, booking the slot, and sending a WhatsApp confirmation.\n' +
      'BEAT 3 (18-26s): Show filled calendar + revenue counter.\n' +
      'CTA (26-30s): "Comment BOOK below and our AI will text you a live demo."',
    hashtags: ['#SalonGrowth', '#AIReceptionist', '#WhatsAppBooking', '#BeautyBusiness'],
    source: 'Claude Agent (Ready)',
  });

  // Photoshop & Video Editing Helper state
  const [selectedFormatId, setSelectedFormatId] = useState<string>(ASSET_FORMAT_PRESETS[0].id);
  const [selectedBrandKitId, setSelectedBrandKitId] = useState<string>(BRAND_KIT_PRESETS[0].id);
  const [assetCaptionHook, setAssetCaptionHook] = useState(
    'Book in 12 seconds on WhatsApp — zero hold music.'
  );
  const [checkedExportItems, setCheckedExportItems] = useState<Record<string, boolean>>({
    [EXPORT_CHECKLIST_ITEMS[0]]: true,
    [EXPORT_CHECKLIST_ITEMS[1]]: true,
  });

  const activeFormat =
    ASSET_FORMAT_PRESETS.find((f) => f.id === selectedFormatId) ?? ASSET_FORMAT_PRESETS[0];
  const activeBrandKit =
    BRAND_KIT_PRESETS.find((b) => b.id === selectedBrandKitId) ?? BRAND_KIT_PRESETS[0];

  function togglePlatform(platform: SocialPost['platforms'][number]) {
    setSelectedPlatforms((prev) =>
      prev.includes(platform)
        ? prev.length > 1
          ? prev.filter((p) => p !== platform)
          : prev
        : [...prev, platform]
    );
  }

  async function handleSavePost(status: 'Draft' | 'Scheduled' | 'Published') {
    if (!postTitle.trim() || !postContent.trim()) {
      onShowToast('Please enter a post title and caption.', 'warning');
      return;
    }
    setPostSaving(true);

    let localId = `sp-${Date.now()}`;
    let syncState: 'synced' | 'local' = 'local';
    let backendIds: string[] = [];

    try {
      const apiPosts = selectedPlatforms.map((plat) => ({
        platform: plat.toLowerCase(),
        content: postContent.trim(),
        scheduled_for: status === 'Published' ? new Date().toISOString() : postSchedule,
        media_url: attachedMediaUrl ? attachedMediaUrl.slice(0, 1000) : '',
        hashtags: [],
        campaign_name: postCampaign.trim() || postTitle.trim(),
      }));
      const res = await fetch(`/api/workspace/posts/bulk-schedule?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({ tenant_id: workspace.id, posts: apiPosts }),
      });
      if (res.ok) {
        const json = await res.json();
        const created = Array.isArray(json?.posts) ? json.posts : [];
        if (created.length > 0) {
          backendIds = created.map((c: { id: string }) => c.id);
          localId = backendIds[0];
          syncState = 'synced';
          if (status !== 'Scheduled') {
            await Promise.all(
              backendIds.map((pid) =>
                fetch(`/api/workspace/posts/${encodeURIComponent(pid)}?tenant_id=${encodeURIComponent(workspace.id)}`, {
                  method: 'PATCH',
                  headers: getWorkspaceAuthHeaders(workspace.id, true),
                  body: JSON.stringify({ status: status.toLowerCase() }),
                }).catch(() => null)
              )
            );
          }
        }
      }
    } catch {
      // Offline / local persistence fallback
    }

    const newPost: SocialPost = {
      id: localId,
      title: postTitle.trim(),
      content: postContent.trim(),
      platforms: selectedPlatforms,
      status,
      scheduledFor: status === 'Published' ? 'Published now' : postSchedule,
      campaign: postCampaign,
      estimatedReach: 3200 + selectedPlatforms.length * 950,
    };

    const nextMeta: Record<string, PersistedPostMeta> = {
      ...postMetaById,
      [localId]: {
        mediaUrl: attachedMediaUrl || undefined,
        mediaLabel: attachedMediaLabel || undefined,
        backendIds,
        syncState,
      },
    };
    setPostMetaById(nextMeta);

    onUpdateWorkspace((prev) => {
      const nextPosts = [newPost, ...prev.socialPosts];
      persistLocalPosts(nextPosts, nextMeta);
      return {
        ...prev,
        socialPosts: nextPosts,
        marketingTimeline: [
          {
            id: `mt-${Date.now()}`,
            date: 'Just now',
            channel: 'Social Media',
            event: `${status} "${newPost.title}" across ${newPost.platforms.join(', ')}`,
          },
          ...prev.marketingTimeline,
        ],
      };
    });

    setPostTitle('');
    setAttachedMediaUrl('');
    setAttachedMediaLabel('');
    setPostSaving(false);
    onShowToast(
      status === 'Published'
        ? `Published "${newPost.title}" across ${selectedPlatforms.join(', ')}.`
        : status === 'Scheduled'
        ? `Post scheduled for ${postSchedule} (${syncState === 'synced' ? 'workspace synced' : 'saved locally'}).`
        : 'Post saved to drafts.',
      'success'
    );
  }

  async function handleUpdatePostStatus(postId: string, nextStatus: SocialPost['status']) {
    const meta = postMetaById[postId];
    const targetIds = meta?.backendIds?.length ? meta.backendIds : [postId];
    try {
      await Promise.all(
        targetIds.map((pid) =>
          fetch(`/api/workspace/posts/${encodeURIComponent(pid)}?tenant_id=${encodeURIComponent(workspace.id)}`, {
            method: 'PATCH',
            headers: getWorkspaceAuthHeaders(workspace.id, true),
            body: JSON.stringify({ status: nextStatus.toLowerCase() }),
          }).catch(() => null)
        )
      );
    } catch {
      // Local state update still applies
    }

    onUpdateWorkspace((prev) => {
      const nextPosts = prev.socialPosts.map((p) =>
        p.id === postId
          ? {
              ...p,
              status: nextStatus,
              scheduledFor: nextStatus === 'Published' ? 'Published now' : p.scheduledFor,
            }
          : p
      );
      persistLocalPosts(nextPosts, postMetaById);
      return {
        ...prev,
        socialPosts: nextPosts,
        marketingTimeline: [
          {
            id: `mt-st-${Date.now()}`,
            date: 'Just now',
            channel: 'Post Scheduler',
            event: `Marked post as ${nextStatus}`,
          },
          ...prev.marketingTimeline,
        ],
      };
    });
    onShowToast(`Post status updated to ${nextStatus}.`, 'success');
  }

  async function handleDeletePost(postId: string) {
    const meta = postMetaById[postId];
    const targetIds = meta?.backendIds?.length ? meta.backendIds : [postId];
    try {
      await Promise.all(
        targetIds.map((pid) =>
          fetch(`/api/workspace/posts/${encodeURIComponent(pid)}?tenant_id=${encodeURIComponent(workspace.id)}`, {
            method: 'DELETE',
            headers: getWorkspaceAuthHeaders(workspace.id),
          }).catch(() => null)
        )
      );
    } catch {
      // Local delete still applies
    }

    const nextMeta = { ...postMetaById };
    delete nextMeta[postId];
    setPostMetaById(nextMeta);

    onUpdateWorkspace((prev) => {
      const nextPosts = prev.socialPosts.filter((p) => p.id !== postId);
      persistLocalPosts(nextPosts, nextMeta);
      return {
        ...prev,
        socialPosts: nextPosts,
      };
    });
    onShowToast('Removed post from schedule.', 'info');
  }

  async function handleBulkSchedulePosts() {
    const count = Math.min(30, Math.max(20, bulkCount));
    const seedTopics = bulkTopicsRaw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const topics =
      seedTopics.length > 0
        ? seedTopics
        : [
            '24/7 AI Receptionist Demo',
            'Instant WhatsApp Booking CTA',
            'Client Spotlight & Review',
            'VIP Membership Reminder',
          ];

    setBulkBusy(true);
    const platformsList: SocialPost['platforms'] =
      selectedPlatforms.length > 0 ? selectedPlatforms : ['Facebook', 'Instagram', 'LinkedIn', 'X'];

    const generatedPosts: SocialPost[] = Array.from({ length: count }, (_, idx) => {
      const topic = topics[idx % topics.length];
      const dayOffset = idx + 1;
      const platformSlice: SocialPost['platforms'] =
        platformsList.length === 4
          ? platformsList
          : (['Facebook', 'Instagram', 'LinkedIn', 'X'] as const).slice(0, 2 + (idx % 3));
      return {
        id: `sp-bulk-${Date.now()}-${idx}`,
        title: `[Batch #${idx + 1}] ${topic}`,
        content: `${topic} — Reply "BOOK" on WhatsApp or DM us to reserve your priority slot with instant calendar confirmation.`,
        platforms: platformSlice,
        status: 'Scheduled',
        scheduledFor: `Day +${dayOffset} · ${bulkCadence.split('·')[1]?.trim() || '10:00 AM'}`,
        campaign: bulkCampaign.trim() || 'Bulk Omnichannel Queue',
        estimatedReach: 2800 + (idx % 5) * 650,
      };
    });

    let syncState: 'synced' | 'local' = 'local';
    try {
      const res = await fetch(`/api/workspace/posts/bulk-schedule?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          posts: generatedPosts.map((p) => ({
            platform: (p.platforms[0] || 'instagram').toLowerCase(),
            content: p.content,
            scheduled_for: p.scheduledFor,
            media_url: '',
            hashtags: [],
            campaign_name: p.campaign,
          })),
        }),
      });
      if (res.ok) syncState = 'synced';
    } catch {
      // Offline / demo fallback is handled locally below
    }

    const metaPatch: Record<string, PersistedPostMeta> = { ...postMetaById };
    generatedPosts.forEach((p) => {
      metaPatch[p.id] = { syncState };
    });
    setPostMetaById(metaPatch);

    onUpdateWorkspace((prev) => {
      const nextPosts = [...generatedPosts, ...prev.socialPosts];
      persistLocalPosts(nextPosts, metaPatch);
      return {
        ...prev,
        socialPosts: nextPosts,
        marketingTimeline: [
          {
            id: `mt-bulk-${Date.now()}`,
            date: 'Just now',
            channel: 'Bulk Scheduler',
            event: `Queued ${count} posts across ${platformsList.join(', ')} (${bulkCampaign})`,
          },
          ...prev.marketingTimeline,
        ],
      };
    });
    setBulkBusy(false);
    onShowToast(`Bulk scheduled ${count} posts across ${platformsList.join(', ')}.`, 'success');
  }

  async function handleGenerateAiContent() {
    if (!aiTopic.trim()) {
      onShowToast('Enter a topic or offer for Claude to generate.', 'warning');
      return;
    }
    setAiLoading(true);
    try {
      const genKind = aiMode === 'seo' ? 'seo_article' : aiMode === 'reels' ? 'social_post' : 'ad_copy';
      const genKeywords = aiKeyword
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      const res = await fetch(`/api/workspace/marketing/generate?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          kind: genKind,
          topic: aiTopic,
          keywords: genKeywords,
          tone: aiTone,
        }),
      });
      if (res.ok) {
        const rawJson = await res.json();
        const data = rawJson.generated ?? rawJson;
        setAiOutput({
          title: data.title || aiTopic,
          metaOrHook: data.meta_or_hook || data.hook || `Target Keyword: ${aiKeyword}`,
          body: data.body || data.content || '',
          hashtags: Array.isArray(data.hashtags) ? data.hashtags : ['#AIReceptionist', '#Growth'],
          source: data.provider || 'Claude Agent (Live)',
        });
        setAiLoading(false);
        onShowToast('Claude AI content generated.', 'success');
        return;
      }
    } catch {
      // Fallback to deterministic local Claude-style output
    }

    const kw = aiKeyword.trim() || 'AI booking assistant';
    if (aiMode === 'seo') {
      setAiOutput({
        title: `${aiTopic.trim()} | ${kw} Guide (2026)`,
        metaOrHook: `Meta Description: Discover how ${kw} eliminates missed calls and converts WhatsApp & IG DMs into confirmed appointments in under 30 seconds.`,
        body:
          `H1: ${aiTopic.trim()}\n` +
          `H2: Why 62% of Inbound Leads Drop Off on Hold\n` +
          `• Instant sub-500ms voice & WhatsApp response captures high-intent buyers.\n` +
          `H2: How ${kw} Automates Calendar Sync & Follow-Ups\n` +
          `• Native Google Calendar + CRM lead scoring routes VIPs straight to checkout.\n` +
          `FAQ Schema: "Does ${kw} work with WhatsApp & Instagram?" — Yes, 24/7.`,
        hashtags: ['#SEO', `#${kw.replace(/\s+/g, '')}`, '#LocalGrowth', '#Conversion'],
        source: 'Claude Agent (Offline Draft)',
      });
    } else if (aiMode === 'reels') {
      setAiOutput({
        title: `Viral Reel: ${aiTopic.trim()}`,
        metaOrHook: `HOOK (0-3s): "Stop paying for ads if nobody answers the phone when they call."`,
        body:
          `VISUAL (0-3s): Tight close-up, bold caption "${aiTopic.trim()}"\n` +
          `STORY (3-15s): Split-screen showing missed voicemail vs. ${kw} replying on WhatsApp in 1.2s.\n` +
          `PROOF (15-24s): Show 3 new bookings landing on the calendar automatically.\n` +
          `CTA (24-30s): "Comment 'BOOK' and I'll send the exact workflow."`,
        hashtags: ['#ReelsScript', '#ViralHook', '#AIBusiness', '#SalonMarketing'],
        source: 'Claude Agent (Offline Draft)',
      });
    } else {
      setAiOutput({
        title: `Executive Playbook: ${aiTopic.trim()}`,
        metaOrHook: `Reading Time: 4 min · Tone: ${aiTone} · Primary Keyword: ${kw}`,
        body:
          `1. Executive Summary\nModern service brands lose 25–40% of inbound demand between 6 PM and 9 AM. Deploying ${kw} turns every missed ring into a guided WhatsApp or voice booking.\n\n` +
          `2. The 3-Step Omnichannel Loop\n• Capture: Answer Voice, IG DM, FB Messenger, and Web Chat uniformly.\n• Score: Tag Hot/Warm/Cold intent in CRM automatically.\n• Convert: Send instant calendar links + SMS/WhatsApp reminders.\n\n` +
          `3. Measurable ROI\nTeams see +34% kept appointments within 30 days.`,
        hashtags: ['#ThoughtLeadership', '#OmnichannelAI', '#CustomerExperience'],
        source: 'Claude Agent (Offline Draft)',
      });
    }
    setAiLoading(false);
    onShowToast('Claude AI draft generated.', 'success');
  }

  function handleCopyText(label: string, text: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    onShowToast(`${label} copied to clipboard.`, 'info');
  }

  async function handleCreateCampaign(e: FormEvent) {
    e.preventDefault();
    if (!campName.trim() || !campSubject.trim()) return;

    const parsedRecipients = campRecipientsRaw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const recipientCount = parsedRecipients.length > 0 ? parsedRecipients.length : campBatchSize;

    const recipientPayloads =
      parsedRecipients.length > 0
        ? parsedRecipients.map((em) => ({ email: em, name: em.split('@')[0] || 'Contact' }))
        : [{ email: 'prospect@example.com', name: 'Prospect' }];

    try {
      const res = await fetch(`/api/workspace/campaigns/cold-email?tenant_id=${encodeURIComponent(workspace.id)}`, {
        method: 'POST',
        headers: getWorkspaceAuthHeaders(workspace.id, true),
        body: JSON.stringify({
          tenant_id: workspace.id,
          campaign_name: campName.trim(),
          subject_template: campSubject.trim(),
          body_template: campTemplate.trim() || `Hi {{name}}, ${campSubject.trim()}`,
          recipients: recipientPayloads,
          dry_run: true,
        }),
      });
      if (!res.ok) {
        onShowToast(`Cold email saved locally (server returned ${res.status}).`, 'info');
      }
    } catch {
      // Offline fallback
    }

    const newCamp: EmailCampaign = {
      id: `ec-${Date.now()}`,
      name: campName.trim(),
      subject: campSubject.trim(),
      template: campTemplate,
      segment: campSegment,
      recipientCount,
      status: 'Scheduled',
      scheduledDate: campDate,
      openRate: 0,
      clickRate: 0,
      bookedReplies: 0,
    };

    onUpdateWorkspace((prev) => ({
      ...prev,
      emailCampaigns: [newCamp, ...prev.emailCampaigns],
      marketingTimeline: [
        {
          id: `mt-${Date.now()}`,
          date: 'Just now',
          channel: 'Email Campaign',
          event: `Batch scheduled "${newCamp.name}" to ${newCamp.recipientCount} recipients`,
        },
        ...prev.marketingTimeline,
      ],
    }));

    setCampaignModalOpen(false);
    setCampName('');
    setCampSubject('');
    setCampRecipientsRaw('');
    onShowToast(`Batch cold-email campaign "${newCamp.name}" (${recipientCount} recipients) scheduled.`, 'success');
  }

  const handleLaunchSimulatedEmail = useCallback(
    async (campaignId: string) => {
      const target = workspace.emailCampaigns.find((c) => c.id === campaignId);
      try {
        const res = await fetch(
          `/api/workspace/campaigns/cold-email?tenant_id=${encodeURIComponent(workspace.id)}`,
          {
            method: 'POST',
            headers: getWorkspaceAuthHeaders(workspace.id, true),
            body: JSON.stringify({
              tenant_id: workspace.id,
              campaign_name: target?.name || 'Outreach Launch',
              subject_template: target?.subject || 'Quick follow-up from our team',
              body_template: `Hi {{name}}, following up from ${workspace.name}.`,
              recipients:
                workspace.customers
                  .filter((cu) => cu.email && cu.email.includes('@'))
                  .slice(0, 50)
                  .map((cu) => ({ email: cu.email, name: cu.name })) || [],
              dry_run: false,
            }),
          }
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as Record<string, unknown>;
          onShowToast(
            String(err.detail || `Campaign dispatch failed (HTTP ${res.status}). Add customer emails in CRM first.`),
            'warning'
          );
          return;
        }
        const json = (await res.json()) as {
          campaign?: { delivery_mode?: string; sent_count?: number; dispatched_count?: number };
        };
        const mode = json.campaign?.delivery_mode || 'queued_no_provider';
        onUpdateWorkspace((prev) => ({
          ...prev,
          emailCampaigns: prev.emailCampaigns.map((c) =>
            c.id === campaignId
              ? {
                  ...c,
                  status: 'Active',
                }
              : c
          ),
        }));
        onShowToast(
          mode === 'live_sent'
            ? `Dispatched live campaign emails (${json.campaign?.sent_count ?? 0} sent).`
            : `Campaign persisted and queued (${json.campaign?.dispatched_count ?? 0} recipients; configure RESEND_API_KEY/SMTP for live delivery).`,
          'success'
        );
      } catch {
        onShowToast('Network error launching email campaign.', 'warning');
      }
    },
    [onShowToast, onUpdateWorkspace, workspace.customers, workspace.emailCampaigns, workspace.id, workspace.name]
  );

  useEffect(() => {
    let active = true;
    void listColdEmailCampaignsApi(workspace.id).then((rows) => {
      if (!active || rows.length === 0) return;
      onUpdateWorkspace((prev) => ({
        ...prev,
        emailCampaigns: rows.map((r, idx) => ({
          id: String(r.id ?? `camp-${idx}`),
          name: String(r.campaign_name ?? 'Outreach Campaign'),
          subject: String(r.subject_template ?? ''),
          template: String(r.subject_template ?? ''),
          segment: 'Persisted Recipients',
          recipientCount: Number(r.total_recipients ?? 0),
          status: (r.dry_run ? 'Draft' : 'Active') as EmailCampaign['status'],
          openRate: 0,
          clickRate: 0,
          bookedReplies: 0,
          scheduledDate: String(r.created_at ?? '').slice(0, 10),
        })),
      }));
    });
    return () => {
      active = false;
    };
  }, [workspace.id, onUpdateWorkspace]);

  const emailColumns = useMemo<ColumnDef<EmailCampaign>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Campaign',
        cell: ({ row }) => (
          <div className="max-w-[200px]">
            <div title={row.original.name} className="truncate font-semibold text-foreground">
              {row.original.name}
            </div>
            <div title={row.original.subject} className="truncate text-[11px] text-muted-foreground">
              {row.original.subject}
            </div>
          </div>
        ),
      },
      {
        id: 'segment',
        accessorKey: 'segment',
        header: 'Segment',
        cell: ({ row }) => (
          <span title={row.original.segment} className="block max-w-[165px] truncate text-foreground">
            {row.original.segment}
          </span>
        ),
      },
      {
        id: 'recipientCount',
        accessorKey: 'recipientCount',
        header: 'Recipients',
        cell: ({ row }) => (
          <span className="font-mono tabular-nums">
            {row.original.recipientCount.toLocaleString()}
          </span>
        ),
      },
      {
        id: 'openRate',
        accessorKey: 'openRate',
        header: 'Open Rate',
        cell: ({ row }) => (
          <span className="font-mono text-foreground tabular-nums">{row.original.openRate}%</span>
        ),
      },
      {
        id: 'clickRate',
        accessorKey: 'clickRate',
        header: 'Click Rate',
        cell: ({ row }) => (
          <span className="font-mono text-foreground tabular-nums">{row.original.clickRate}%</span>
        ),
      },
      {
        id: 'bookedReplies',
        accessorKey: 'bookedReplies',
        header: 'Booked',
        cell: ({ row }) => (
          <span className="font-mono font-bold text-status-success tabular-nums">
            {formatNumber(row.original.bookedReplies)}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.status === 'Active' || row.original.status === 'Completed'
                ? 'success'
                : row.original.status === 'Scheduled'
                  ? 'info'
                  : 'secondary'
            }
            className="font-mono"
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: 'action',
        header: () => <span className="block text-right">Action</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end whitespace-nowrap">
            {row.original.status === 'Draft' || row.original.status === 'Scheduled' ? (
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => handleLaunchSimulatedEmail(row.original.id)}
                className="h-auto p-0 font-semibold text-brand"
              >
                <Send data-icon="inline-start" aria-hidden="true" />
                Launch Demo
              </Button>
            ) : (
              <span className="font-mono text-[11px] text-muted-foreground">
                {row.original.scheduledDate}
              </span>
            )}
          </div>
        ),
      },
    ],
    [handleLaunchSimulatedEmail]
  );

  const totalLeadsGenerated =
    workspace.emailCampaigns.reduce((sum, c) => sum + c.bookedReplies, 0) +
    workspace.socialPosts.length * 14;

  const marketingStats: Stat[] = [
    {
      icon: RiGroupLine,
      label: 'Campaign Leads Generated',
      value: formatNumber(totalLeadsGenerated),
      delta: '+22.4%',
      deltaColor: 'lime',
      tone: 'blue',
      caption: 'Booked via AI links',
      hint: 'Leads attributed from Instagram DM replies, WhatsApp booking CTAs, and cold outreach.',
    },
    {
      icon: RiMailLine,
      label: 'Avg Email Open Rate',
      value: '56.4%',
      delta: '+25.4 pts',
      deltaColor: 'lime',
      tone: 'emerald',
      caption: '31% industry avg',
      hint: 'Average open rate across automated reactivation and VIP outreach sequences.',
    },
    {
      icon: RiLineChartLine,
      label: 'Social DM Engagement',
      value: '14.2k',
      delta: '4.8% CTR',
      deltaColor: 'lime',
      tone: 'purple',
      caption: 'DM-to-booking rate',
      hint: 'Combined organic social reach triggering automated AI concierge booking flows.',
    },
    {
      icon: RiSparkling2Line,
      label: 'Active Sequences',
      value: String(workspace.emailCampaigns.length + workspace.socialPosts.length),
      delta: 'Armed',
      deltaColor: 'lime',
      tone: 'orange',
      caption: 'WhatsApp + Email follow-up',
      hint: 'Total email campaigns and scheduled social posts armed with booking triggers.',
    },
  ];

  const leadTrend = [
    { label: 'W1', value: 28 },
    { label: 'W2', value: 42 },
    { label: 'W3', value: 56 },
    { label: 'W4', value: 74 },
    { label: 'W5', value: 89 },
    { label: 'W6', value: totalLeadsGenerated },
  ];

  return (
    <Tabs
      value={activeTab}
      onValueChange={(val) => {
        if (val) setActiveTab(val as MarketingTab);
      }}
      className="flex flex-col gap-6"
    >
      <BoardSectionHeader
        title="Marketing Hub"
        description="Photoshop & Excalidraw Post Studio, multi-channel scheduler (FB, LinkedIn, IG, X), Claude SEO/Reels studio, and cold-email outreach."
        actions={
          <TabsList>
            <TabsTrigger value="social">
              <Share2 aria-hidden="true" />
              Social &amp; Scheduler
            </TabsTrigger>
            <TabsTrigger value="studio">
              <Palette aria-hidden="true" />
              Post Studio
            </TabsTrigger>
            <TabsTrigger value="ai-studio">
              <Sparkles aria-hidden="true" />
              AI Studio &amp; Assets
            </TabsTrigger>
            <TabsTrigger value="email">
              <Mail aria-hidden="true" />
              Cold Email
            </TabsTrigger>
            <TabsTrigger value="analytics">
              <BarChart3 aria-hidden="true" />
              Analytics
            </TabsTrigger>
          </TabsList>
        }
      />

      {/* TAB 1: SOCIAL MEDIA MANAGEMENT */}
      <TabsContent value="social" className="mt-0 flex flex-col gap-6">
        {/* Connected Social Channels Bar */}
        <BoardInnerCard className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Workspace Channels ({workspace.name}):
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {channelConnections.map((ch) => (
                <Badge
                  key={ch.provider}
                  variant={ch.connected ? 'success' : 'secondary'}
                  className="font-mono text-[10px]"
                  title={ch.accountName || `${ch.displayName} (${ch.connected ? 'Connected' : 'Ready in Sandbox'})`}
                >
                  {ch.displayName}: {ch.connected ? ch.accountName || 'Connected' : 'Sandbox'}
                </Badge>
              ))}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setActiveTab('studio')}
          >
            <Palette className="size-3.5" aria-hidden="true" />
            Open Post Studio (PS + Excalidraw)
          </Button>
        </BoardInnerCard>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Post Composer */}
          <BoardTrayCard
            title="Social Post Composer"
            description="Schedule or publish to Facebook, LinkedIn, Instagram & X"
            icon={Share2}
            iconTone="info"
            bodyVariant="tray"
            className="lg:col-span-7"
          >
            <BoardInnerCard className="p-4 text-xs">
              <FieldGroup className="gap-3.5">
                <Field>
                  <FieldLabel htmlFor="mkt-post-title">Post Title / Internal Label</FieldLabel>
                  <Input
                    id="mkt-post-title"
                    type="text"
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    placeholder="e.g., December Consultation Slots Open"
                  />
                </Field>

                <Field>
                  <FieldLabel>Target Platforms</FieldLabel>
                  <ToggleGroup
                    multiple
                    variant="outline"
                    size="sm"
                    value={selectedPlatforms}
                    onValueChange={(vals) => {
                      const next = vals as Array<'Instagram' | 'Facebook' | 'LinkedIn' | 'X'>;
                      if (next.length > 0) {
                        for (const p of SOCIAL_PLATFORMS) {
                          if (next.includes(p) !== selectedPlatforms.includes(p)) {
                            togglePlatform(p);
                          }
                        }
                        if (!next.includes(previewPlatform)) {
                          setPreviewPlatform(next[0]);
                        }
                      }
                    }}
                  >
                    {SOCIAL_PLATFORMS.map((plat) => (
                      <ToggleGroupItem key={plat} value={plat}>
                        {plat}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </Field>

                <Field>
                  <FieldLabel htmlFor="mkt-post-content">Post Caption &amp; Booking CTA</FieldLabel>
                  <Textarea
                    id="mkt-post-content"
                    rows={3}
                    value={postContent}
                    onChange={(e) => setPostContent(e.target.value)}
                  />
                </Field>

                {attachedMediaUrl ? (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <img
                        src={attachedMediaUrl}
                        alt={attachedMediaLabel || 'Attached Studio Design'}
                        className="size-12 shrink-0 rounded border border-border object-cover"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-foreground">
                          {attachedMediaLabel || 'Studio Visual Attached'}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          Ready for multi-channel publish
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setAttachedMediaUrl('');
                        setAttachedMediaLabel('');
                      }}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-lg border border-dashed border-border px-3 py-2 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <ImageIcon className="size-3.5" aria-hidden="true" />
                      No visual attached yet — design a graphic or diagram in Post Studio.
                    </span>
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => setActiveTab('studio')}
                    >
                      Design Visual →
                    </Button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="mkt-post-campaign">Campaign Tag</FieldLabel>
                    <Input
                      id="mkt-post-campaign"
                      type="text"
                      value={postCampaign}
                      onChange={(e) => setPostCampaign(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="mkt-post-schedule">Schedule Slot</FieldLabel>
                    <Input
                      id="mkt-post-schedule"
                      type="text"
                      value={postSchedule}
                      onChange={(e) => setPostSchedule(e.target.value)}
                    />
                  </Field>
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <BoardPillAction
                    variant="secondary"
                    size="sm"
                    onClick={() => handleSavePost('Draft')}
                    disabled={postSaving}
                  >
                    Save as Draft
                  </BoardPillAction>
                  <BoardPillAction
                    variant="secondary"
                    size="sm"
                    leadingIcon={Send}
                    onClick={() => handleSavePost('Published')}
                    disabled={postSaving}
                  >
                    Publish Now
                  </BoardPillAction>
                  <BoardPillAction
                    variant="primary"
                    size="sm"
                    leadingIcon={Calendar}
                    onClick={() => handleSavePost('Scheduled')}
                    disabled={postSaving}
                  >
                    {postSaving ? 'Saving...' : 'Schedule Post'}
                  </BoardPillAction>
                </div>
              </FieldGroup>
            </BoardInnerCard>
          </BoardTrayCard>

          {/* Live Post Preview */}
          <BoardTrayCard
            title="Live Post Preview"
            description="Channel mockup & AI booking trigger"
            icon={Megaphone}
            iconTone="purple"
            bodyVariant="tray"
            className="lg:col-span-5"
            action={
              <Select
                value={previewPlatform}
                onValueChange={(v) => v && setPreviewPlatform(v as SocialPost['platforms'][number])}
              >
                <SelectTrigger className="h-7 w-28 text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {SOCIAL_PLATFORMS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            }
          >
            <BoardInnerCard className="flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar size="sm">
                    <AvatarFallback className="bg-brand text-xs font-bold text-white">
                      {getInitials(workspace.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div title={workspace.name} className="truncate text-xs font-bold text-foreground">
                      {workspace.name}
                    </div>
                    <div className="truncate font-mono text-[10px] text-muted-foreground">
                      {previewPlatform} Preview · {selectedPlatforms.join(' · ')}
                    </div>
                  </div>
                </div>
                <Badge variant="info" className="shrink-0 font-mono text-[10px]">
                  {postCampaign}
                </Badge>
              </div>

              {attachedMediaUrl && (
                <img
                  src={attachedMediaUrl}
                  alt="Post Visual Preview"
                  className="max-h-48 w-full rounded-lg border border-border object-cover"
                />
              )}

              <p className="text-xs leading-relaxed text-foreground">
                {previewPlatform === 'X' ? postContent.slice(0, 280) : postContent}
              </p>

              <div className="flex items-center justify-between rounded-lg border border-border bg-background-secondary-default p-2.5 font-mono text-[10px]">
                <span className="text-text-secondary">
                  AI Booking Trigger: WhatsApp / DM Instant Slot
                </span>
                <Badge variant="success" className="font-mono text-[10px]">
                  Armed
                </Badge>
              </div>
            </BoardInnerCard>
          </BoardTrayCard>
        </div>

        {/* Bulk Post Scheduler (20-30 Posts) */}
        <BoardTrayCard
          title="Bulk Post Scheduler (20–30 Posts)"
          description="Queue a full month of posts across Facebook, Instagram, LinkedIn, and X in one click"
          icon={Layers}
          iconTone="info"
          bodyVariant="tray"
          action={
            <Badge variant="info" className="font-mono text-[10px]">
              20–30 Batch Mode
            </Badge>
          }
        >
          <BoardInnerCard className="p-4 text-xs">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="flex flex-col gap-3 lg:col-span-5">
                <div className="grid grid-cols-2 gap-3">
                  <Field>
                    <FieldLabel htmlFor="bulk-count">Batch Size (20–30)</FieldLabel>
                    <Select
                      value={String(bulkCount)}
                      onValueChange={(val) => {
                        if (val) setBulkCount(Number(val));
                      }}
                    >
                      <SelectTrigger id="bulk-count" className="w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="20">20 Posts</SelectItem>
                          <SelectItem value="24">24 Posts</SelectItem>
                          <SelectItem value="28">28 Posts</SelectItem>
                          <SelectItem value="30">30 Posts</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="bulk-cadence">Cadence</FieldLabel>
                    <Input
                      id="bulk-cadence"
                      value={bulkCadence}
                      onChange={(e) => setBulkCadence(e.target.value)}
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor="bulk-campaign">Batch Campaign Name</FieldLabel>
                  <Input
                    id="bulk-campaign"
                    value={bulkCampaign}
                    onChange={(e) => setBulkCampaign(e.target.value)}
                  />
                </Field>
              </div>

              <div className="flex flex-col gap-3 lg:col-span-7">
                <Field>
                  <FieldLabel htmlFor="bulk-topics">
                    Seed Topics / Hooks (one per line, rotated across {bulkCount} posts)
                  </FieldLabel>
                  <Textarea
                    id="bulk-topics"
                    rows={4}
                    value={bulkTopicsRaw}
                    onChange={(e) => setBulkTopicsRaw(e.target.value)}
                  />
                </Field>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] text-muted-foreground">
                    Channels: {selectedPlatforms.join(', ')} · Auto-links WhatsApp booking CTA
                  </span>
                  <BoardPillAction
                    variant="primary"
                    size="sm"
                    leadingIcon={Calendar}
                    onClick={handleBulkSchedulePosts}
                    disabled={bulkBusy}
                  >
                    {bulkBusy ? 'Scheduling...' : `Schedule ${bulkCount} Posts`}
                  </BoardPillAction>
                </div>
              </div>
            </div>
          </BoardInnerCard>
        </BoardTrayCard>

        {/* Content Queue / Calendar */}
        {(() => {
          const filteredPosts = workspace.socialPosts.filter((p) => {
            if (statusFilter !== 'All' && p.status !== statusFilter) return false;
            if (platformFilter !== 'All' && !p.platforms.includes(platformFilter)) return false;
            return true;
          });
          return (
            <BoardTrayCard
              title={`Scheduled Posts, Drafts & Content Calendar (${filteredPosts.length})`}
              description="Workspace-scoped social schedule with live status tracking"
              icon={Calendar}
              iconTone="info"
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={statusFilter}
                    onValueChange={(v) => v && setStatusFilter(v as 'All' | SocialPost['status'])}
                  >
                    <SelectTrigger className="h-7 w-28 text-[11px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="All">All Status</SelectItem>
                        <SelectItem value="Scheduled">Scheduled</SelectItem>
                        <SelectItem value="Published">Published</SelectItem>
                        <SelectItem value="Draft">Draft</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Select
                    value={platformFilter}
                    onValueChange={(v) =>
                      v && setPlatformFilter(v as 'All' | SocialPost['platforms'][number])
                    }
                  >
                    <SelectTrigger className="h-7 w-28 text-[11px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="All">All Channels</SelectItem>
                        {SOCIAL_PLATFORMS.map((p) => (
                          <SelectItem key={p} value={p}>
                            {p}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <ToggleGroup
                    variant="outline"
                    size="sm"
                    value={[socialViewMode]}
                    onValueChange={(vals) => {
                      if (vals[0]) setSocialViewMode(vals[0] as 'list' | 'calendar');
                    }}
                  >
                    <ToggleGroupItem value="list">Campaign List</ToggleGroupItem>
                    <ToggleGroupItem value="calendar">Calendar Grid</ToggleGroupItem>
                  </ToggleGroup>
                </div>
              }
              bodyVariant="tray"
            >
              {filteredPosts.length === 0 ? (
                <Empty className="border-0 py-8">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Share2 aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle>No matching social posts</EmptyTitle>
                    <EmptyDescription>
                      Draft or schedule a post above, or design one in Post Studio.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : socialViewMode === 'list' ? (
                <div className="divide-y divide-border">
                  {filteredPosts.map((post) => {
                    const meta = postMetaById[post.id];
                    return (
                      <div
                        key={post.id}
                        className="flex flex-col justify-between gap-3 py-3 text-xs first:pt-0 last:pb-0 md:flex-row md:items-center"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          {meta?.mediaUrl && (
                            <img
                              src={meta.mediaUrl}
                              alt=""
                              className="size-10 shrink-0 rounded border border-border object-cover"
                            />
                          )}
                          <div className="min-w-0 flex flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground break-words">
                                {post.title}
                              </span>
                              <Badge
                                variant={
                                  post.status === 'Published'
                                    ? 'success'
                                    : post.status === 'Scheduled'
                                    ? 'info'
                                    : 'secondary'
                                }
                                className="shrink-0 font-mono text-[10px]"
                              >
                                {post.status}
                              </Badge>
                              {meta?.syncState === 'synced' && (
                                <Badge variant="outline" className="font-mono text-[9px]">
                                  Synced
                                </Badge>
                              )}
                            </div>
                            <p className="line-clamp-1 text-muted-foreground">{post.content}</p>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-3 font-mono text-[11px] text-muted-foreground">
                          <span>{post.platforms.join(', ')}</span>
                          <span>{post.scheduledFor}</span>
                          <span className="font-semibold text-foreground tabular-nums">
                            ~{formatNumber(post.estimatedReach)} reach
                          </span>
                          <div className="flex items-center gap-1">
                            {post.status !== 'Published' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => handleUpdatePostStatus(post.id, 'Published')}
                                title="Publish Now"
                              >
                                <Send className="size-3" />
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => handleDeletePost(post.id)}
                              className="text-destructive hover:bg-destructive/10"
                              title="Delete post"
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredPosts.map((post) => {
                    const meta = postMetaById[post.id];
                    return (
                      <div
                        key={post.id}
                        className="flex flex-col gap-2 rounded-xl border border-border bg-muted/40 p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                          <span>{post.scheduledFor}</span>
                          <Badge
                            variant={
                              post.status === 'Published'
                                ? 'success'
                                : post.status === 'Scheduled'
                                ? 'info'
                                : 'secondary'
                            }
                            className="font-mono text-[10px]"
                          >
                            {post.status}
                          </Badge>
                        </div>
                        {meta?.mediaUrl && (
                          <img
                            src={meta.mediaUrl}
                            alt=""
                            className="h-24 w-full rounded-md border border-border object-cover"
                          />
                        )}
                        <div className="font-semibold text-foreground">{post.title}</div>
                        <div className="line-clamp-2 text-[11px] text-muted-foreground">
                          {post.content}
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className="font-mono text-[10px] text-foreground">
                            {post.platforms.join(' · ')}
                          </span>
                          <div className="flex items-center gap-1">
                            {post.status !== 'Published' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => handleUpdatePostStatus(post.id, 'Published')}
                              >
                                Publish
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => handleDeletePost(post.id)}
                              className="text-destructive"
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </BoardTrayCard>
          );
        })()}
      </TabsContent>

      {/* TAB 2: POST STUDIO (PHOTOSHOP CANVAS + EXCALIDRAW WHITEBOARD) */}
      <TabsContent value="studio" className="mt-0 flex flex-col gap-6">
        <PostStudioDesigner
          workspaceId={workspace.id}
          workspaceName={workspace.name}
          onAttachMedia={(dataUrl, label) => {
            setAttachedMediaUrl(dataUrl);
            setAttachedMediaLabel(label);
            setActiveTab('social');
          }}
          onShowToast={onShowToast}
        />
      </TabsContent>

      {/* TAB 2: AI STUDIO & ASSET PREP */}
      <TabsContent value="ai-studio" className="mt-0 flex flex-col gap-6">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Claude AI SEO, Viral Reels Script & Article Generator */}
          <BoardTrayCard
            title="Claude AI Content Studio"
            description="Generate SEO meta & outlines, Viral Reels scripts, and authority articles"
            icon={Wand2}
            iconTone="purple"
            bodyVariant="tray"
            className="lg:col-span-7"
            action={
              <Badge variant="info" className="font-mono text-[10px]">
                {aiOutput.source}
              </Badge>
            }
          >
            <BoardInnerCard className="flex flex-col gap-4 p-4 text-xs">
              <ToggleGroup
                variant="outline"
                size="sm"
                value={[aiMode]}
                onValueChange={(vals) => {
                  if (vals[0]) setAiMode(vals[0] as AiContentMode);
                }}
              >
                <ToggleGroupItem value="reels">Viral Reels Script</ToggleGroupItem>
                <ToggleGroupItem value="seo">AI SEO Pack</ToggleGroupItem>
                <ToggleGroupItem value="article">Authority Article</ToggleGroupItem>
              </ToggleGroup>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field className="sm:col-span-2">
                  <FieldLabel htmlFor="ai-topic">Topic / Offer</FieldLabel>
                  <Input
                    id="ai-topic"
                    value={aiTopic}
                    onChange={(e) => setAiTopic(e.target.value)}
                    placeholder="e.g., 24/7 AI receptionist for medspas"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ai-keyword">Target Keyword</FieldLabel>
                  <Input
                    id="ai-keyword"
                    value={aiKeyword}
                    onChange={(e) => setAiKeyword(e.target.value)}
                    placeholder="AI salon receptionist"
                  />
                </Field>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] text-muted-foreground">Tone:</span>
                  <Select
                    value={aiTone}
                    onValueChange={(val) => {
                      if (val) setAiTone(val);
                    }}
                  >
                    <SelectTrigger className="h-7 w-36 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="High-Converting">High-Converting</SelectItem>
                        <SelectItem value="Luxury Editorial">Luxury Editorial</SelectItem>
                        <SelectItem value="Playful & Viral">Playful &amp; Viral</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <BoardPillAction
                  variant="primary"
                  size="sm"
                  leadingIcon={Sparkles}
                  onClick={handleGenerateAiContent}
                  disabled={aiLoading}
                >
                  {aiLoading ? 'Generating...' : 'Generate with Claude'}
                </BoardPillAction>
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/40 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-foreground">{aiOutput.title}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-brand">
                      {aiOutput.metaOrHook}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      handleCopyText(
                        'AI Content',
                        `${aiOutput.title}\n${aiOutput.metaOrHook}\n\n${aiOutput.body}\n\n${aiOutput.hashtags.join(' ')}`
                      )
                    }
                  >
                    <Copy data-icon="inline-start" aria-hidden="true" />
                    Copy
                  </Button>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                  {aiOutput.body}
                </pre>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {aiOutput.hashtags.map((tag) => (
                      <Badge key={tag} variant="secondary" className="font-mono text-[10px]">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => {
                      setPostTitle(aiOutput.title);
                      setPostContent(`${aiOutput.metaOrHook}\n\n${aiOutput.hashtags.join(' ')}`);
                      setActiveTab('social');
                      onShowToast('Loaded draft into Social Post Composer.', 'info');
                    }}
                  >
                    Send to Post Composer →
                  </Button>
                </div>
              </div>
            </BoardInnerCard>
          </BoardTrayCard>

          {/* Photoshop & Video Editing Helper */}
          <BoardTrayCard
            title="Photoshop & Video Editing Helper"
            description="Dimensions, brand kit presets, caption hooks & export QA checklist"
            icon={Film}
            iconTone="info"
            bodyVariant="tray"
            className="lg:col-span-5"
          >
            <BoardInnerCard className="flex flex-col gap-3.5 p-4 text-xs">
              <Field>
                <FieldLabel htmlFor="asset-format">Canvas / Video Format Preset</FieldLabel>
                <Select
                  value={selectedFormatId}
                  onValueChange={(val) => {
                    if (val) setSelectedFormatId(val);
                  }}
                >
                  <SelectTrigger id="asset-format" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {ASSET_FORMAT_PRESETS.map((preset) => (
                        <SelectItem key={preset.id} value={preset.id}>
                          {preset.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Dimensions</span>
                  <span className="font-bold text-foreground">{activeFormat.dimensions}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Safe Zone</span>
                  <span className="text-right text-foreground">{activeFormat.safeZone}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Codec / Profile</span>
                  <span className="text-right text-foreground">{activeFormat.fpsCodec}</span>
                </div>
              </div>

              <Field>
                <FieldLabel htmlFor="brand-kit">Brand Kit Preset</FieldLabel>
                <Select
                  value={selectedBrandKitId}
                  onValueChange={(val) => {
                    if (val) setSelectedBrandKitId(val);
                  }}
                >
                  <SelectTrigger id="brand-kit" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {BRAND_KIT_PRESETS.map((kit) => (
                        <SelectItem key={kit.id} value={kit.id}>
                          {kit.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-2.5">
                <div className="flex items-center gap-2">
                  <Palette className="size-3.5 text-brand" aria-hidden="true" />
                  <span className="font-mono text-[10px] text-foreground">{activeBrandKit.fonts}</span>
                </div>
                <div className="flex items-center gap-1">
                  <span
                    title={`Primary ${activeBrandKit.primary}`}
                    className="size-4 rounded border border-border"
                    style={{ backgroundColor: activeBrandKit.primary }}
                  />
                  <span
                    title={`Surface ${activeBrandKit.surface}`}
                    className="size-4 rounded border border-border"
                    style={{ backgroundColor: activeBrandKit.surface }}
                  />
                  <span
                    title={`Accent ${activeBrandKit.accent}`}
                    className="size-4 rounded border border-border"
                    style={{ backgroundColor: activeBrandKit.accent }}
                  />
                </div>
              </div>

              <Field>
                <FieldLabel htmlFor="asset-hook">On-Screen Caption / Hook Overlay</FieldLabel>
                <Input
                  id="asset-hook"
                  value={assetCaptionHook}
                  onChange={(e) => setAssetCaptionHook(e.target.value)}
                />
              </Field>

              <div className="flex flex-col gap-1.5">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Pre-Export QA Checklist
                </div>
                {EXPORT_CHECKLIST_ITEMS.map((item) => {
                  const checked = Boolean(checkedExportItems[item]);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() =>
                        setCheckedExportItems((prev) => ({ ...prev, [item]: !prev[item] }))
                      }
                      className="flex items-center gap-2 rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-left text-[11px] transition-colors hover:bg-muted/50"
                    >
                      <span
                        className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                          checked
                            ? 'border-brand bg-brand text-white'
                            : 'border-border bg-background'
                        }`}
                      >
                        {checked && <Check className="size-3" />}
                      </span>
                      <span className={checked ? 'text-muted-foreground line-through' : 'text-foreground'}>
                        {item}
                      </span>
                    </button>
                  );
                })}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  handleCopyText(
                    'Photoshop & Video Export Spec',
                    `Format: ${activeFormat.label} (${activeFormat.dimensions})\nSafe Zone: ${activeFormat.safeZone}\nBrand Kit: ${activeBrandKit.name} (${activeBrandKit.primary}, ${activeBrandKit.surface}, ${activeBrandKit.accent})\nFonts: ${activeBrandKit.fonts}\nHook Overlay: ${assetCaptionHook}`
                  )
                }
              >
                <Copy data-icon="inline-start" aria-hidden="true" />
                Copy Photoshop / Premiere Spec
              </Button>
            </BoardInnerCard>
          </BoardTrayCard>
        </div>
      </TabsContent>

      {/* TAB 3: COLD EMAIL OUTREACH */}
      <TabsContent value="email" className="mt-0 flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-foreground">
              Cold Email &amp; Reactivation Campaigns
            </h2>
            <p className="text-xs text-muted-foreground">
              Simulated outreach sequences driving consultation bookings straight into your workspace calendar.
            </p>
          </div>
          <BoardPillAction
            variant="primary"
            size="sm"
            leadingIcon={Plus}
            onClick={() => setCampaignModalOpen(true)}
          >
            New Email Campaign
          </BoardPillAction>
        </div>

        <BoardTrayCard
          title="Outbound Email Sequences"
          description="Automated open, click, and booked reply telemetry"
          icon={Mail}
          iconTone="info"
          bodyVariant="flush"
        >
          <BoardDataTable
            ariaLabel="Cold email and reactivation campaigns"
            data={workspace.emailCampaigns}
            columns={emailColumns}
            getRowId={(row) => row.id}
            pageSize={6}
            initialSorting={[{ id: 'bookedReplies', desc: true }]}
            itemLabel="campaigns"
            minWidthClassName="min-w-[680px]"
          />
        </BoardTrayCard>
      </TabsContent>

      {/* TAB 3: MARKETING ANALYTICS */}
      <TabsContent value="analytics" className="mt-0 flex flex-col gap-6">
        <StatCards variant="footer" stats={marketingStats} columns={4} />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <BoardTrayCard
            title="Campaign Lead Generation Trend"
            description="Weekly leads attributed across Email & Social DMs"
            icon={BarChart3}
            iconTone="info"
            bodyVariant="tray"
            className="lg:col-span-7"
          >
            <BoardInnerCard className="p-4">
              <SparkAreaTrendChart data={leadTrend} valueSuffix=" leads" />
            </BoardInnerCard>
          </BoardTrayCard>

          <BoardTrayCard
            title="Marketing Activity Timeline"
            description="Recent campaign launches & scheduled social events"
            icon={Clock}
            iconTone="purple"
            bodyVariant="tray"
            bodyClassName="flex flex-col gap-2"
            className="lg:col-span-5"
          >
            {workspace.marketingTimeline.map((ev) => (
              <BoardInnerCard key={ev.id} className="flex flex-col gap-1 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-text-tertiary">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-brand">
                    <BoardStatusTile icon={Clock} tone="info" size="sm" className="size-5 [&>svg]:size-3" />
                    {ev.channel}
                  </span>
                  <span>{ev.date}</span>
                </div>
                <p className="text-text-primary">{ev.event}</p>
              </BoardInnerCard>
            ))}
          </BoardTrayCard>
        </div>
      </TabsContent>

      {/* New Cold Email Campaign Modal */}
      <WorkspaceDialog
        open={campaignModalOpen}
        onClose={() => setCampaignModalOpen(false)}
        maxWidthClass="max-w-lg"
        title="Create Cold Email Outreach Campaign"
      >
        <form onSubmit={handleCreateCampaign} className="text-xs">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="camp-name">Campaign Name</FieldLabel>
              <Input
                id="camp-name"
                type="text"
                required
                value={campName}
                onChange={(e) => setCampName(e.target.value)}
                placeholder="e.g., Q4 Executive Checkup Outreach"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="camp-subject">Email Subject Line</FieldLabel>
              <Input
                id="camp-subject"
                type="text"
                required
                value={campSubject}
                onChange={(e) => setCampSubject(e.target.value)}
                placeholder="Reserve your priority consultation slot in 1 click"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="camp-template">Template</FieldLabel>
                <Select
                  items={EMAIL_TEMPLATE_OPTIONS}
                  value={campTemplate}
                  onValueChange={(val) => {
                    if (val) setCampTemplate(val);
                  }}
                >
                  <SelectTrigger id="camp-template" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {EMAIL_TEMPLATE_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="camp-date">Send Date</FieldLabel>
                <Input
                  id="camp-date"
                  type="text"
                  value={campDate}
                  onChange={(e) => setCampDate(e.target.value)}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="camp-segment">Recipient Segment Preview</FieldLabel>
              <Select
                items={EMAIL_SEGMENT_OPTIONS}
                value={campSegment}
                onValueChange={(val) => {
                  if (val) setCampSegment(val);
                }}
              >
                <SelectTrigger id="camp-segment" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {EMAIL_SEGMENT_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <div className="mt-1.5 font-mono text-[10px] text-muted-foreground">
                Simulated recipient pool: {campBatchSize} verified contacts · Auto-unsubscribe &amp; calendar link included
              </div>
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="camp-batch-size">Batch Size</FieldLabel>
                <Select
                  value={String(campBatchSize)}
                  onValueChange={(val) => {
                    if (val) setCampBatchSize(Number(val));
                  }}
                >
                  <SelectTrigger id="camp-batch-size" className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="50">50 recipients (Warmup)</SelectItem>
                      <SelectItem value="250">250 recipients (Standard)</SelectItem>
                      <SelectItem value="500">500 recipients (Growth)</SelectItem>
                      <SelectItem value="1000">1,000 recipients (Scale)</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="camp-recipients">Custom Emails (optional)</FieldLabel>
                <Input
                  id="camp-recipients"
                  type="text"
                  value={campRecipientsRaw}
                  onChange={(e) => setCampRecipientsRaw(e.target.value)}
                  placeholder="alex@clinic.com, maya@studio.io"
                />
              </Field>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCampaignModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Schedule Campaign
              </Button>
            </div>
          </FieldGroup>
        </form>
      </WorkspaceDialog>
    </Tabs>
  );
}
