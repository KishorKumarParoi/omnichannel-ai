import { useEffect, useMemo, useState } from 'react';
import {
  RiEmotionHappyLine,
  RiErrorWarningLine,
  RiLineChartLine,
  RiMessage3Line,
  RiPieChartLine,
  RiSparkling2Line,
  RiStarLine,
} from '@remixicon/react';
import { ArrowUpRight, Flame, Frown, Headphones, Meh, MessageSquareHeart, Smile } from 'lucide-react';
import { type FeedbackSummaryPayload, getFeedbackSummary } from '../../data/apiClient';
import { FeedbackRecord, Sentiment, WorkspaceTenant } from '../../types/workspace';
import { formatNumber, pluralize } from '../../utils/formatters';
import {
  BoardInnerCard,
  BoardPillAction,
  BoardSectionHeader,
  BoardStatusTile,
  BoardTrayCard,
} from './BoardSurface';
import { ProgressBreakdown, SparkAreaTrendChart } from './Charts';
import { StatCards, type Stat } from '@/components/application/dashboard/stat-cards';
import { Pagination } from '@/components/base/pagination/pagination';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Badge } from '@/components/ui/badge';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Separator } from '@/components/ui/separator';

interface FeedbackViewProps {
  workspace: WorkspaceTenant;
  onInspectCall: (callId: string) => void;
  onInspectCustomer: (customerId: string) => void;
}

const SENTIMENT_FILTERS: Array<'All' | Sentiment> = [
  'All',
  'Positive',
  'Neutral',
  'Negative',
];

export function FeedbackView({
  workspace,
  onInspectCall,
  onInspectCustomer,
}: FeedbackViewProps) {
  const [sentimentFilter, setSentimentFilter] = useState<'All' | Sentiment>('All');
  const [tempFilter, setTempFilter] = useState<'All' | 'Hot' | 'Warm' | 'Cold'>('All');
  const [page, setPage] = useState(1);
  const [liveSummary, setLiveSummary] = useState<FeedbackSummaryPayload | null>(null);
  const pageSize = 10;

  useEffect(() => {
    let active = true;
    getFeedbackSummary(workspace.id).then(({ data, source }) => {
      if (!active || source !== 'live') return;
      setLiveSummary(data);
    });
    return () => {
      active = false;
    };
  }, [workspace.id]);

  const enrichedRecords: Array<FeedbackRecord & { recordingUrl?: string }> =
    liveSummary && liveSummary.records.length > 0
      ? liveSummary.records
      : workspace.feedback.map((f) => ({
          ...f,
          engagementStatus: f.sentiment === 'Negative' ? 'Inactive' : 'Active',
          temperature:
            f.sentiment === 'Positive' && f.qualityScore >= 88
              ? 'Hot'
              : f.sentiment === 'Negative'
                ? 'Cold'
                : 'Warm',
        }));

  const hasFeedback = enrichedRecords.length > 0;
  const positiveCount = enrichedRecords.filter((f) => f.sentiment === 'Positive').length;
  const neutralCount = enrichedRecords.filter((f) => f.sentiment === 'Neutral').length;
  const negativeCount = enrichedRecords.filter((f) => f.sentiment === 'Negative').length;
  const totalCount = Math.max(1, enrichedRecords.length);

  const activeCustomersCount =
    liveSummary?.activeCustomers ??
    enrichedRecords.filter((f) => f.engagementStatus === 'Active').length;
  const inactiveCustomersCount =
    liveSummary?.inactiveCustomers ??
    enrichedRecords.filter((f) => f.engagementStatus === 'Inactive').length;
  const hotLeadsCount =
    liveSummary?.hotLeads ?? enrichedRecords.filter((f) => f.temperature === 'Hot').length;
  const warmLeadsCount =
    liveSummary?.warmLeads ?? enrichedRecords.filter((f) => f.temperature === 'Warm').length;
  const coldLeadsCount =
    liveSummary?.coldLeads ?? enrichedRecords.filter((f) => f.temperature === 'Cold').length;

  const avgRatingNum = hasFeedback
    ? Number((enrichedRecords.reduce((sum, f) => sum + f.rating, 0) / totalCount).toFixed(1))
    : null;
  const avgQuality =
    liveSummary && liveSummary.avgQualityScore > 0
      ? Math.round(liveSummary.avgQualityScore)
      : hasFeedback
        ? Math.round(enrichedRecords.reduce((sum, f) => sum + f.qualityScore, 0) / totalCount)
        : null;

  const filtered = enrichedRecords.filter(
    (f) =>
      (sentimentFilter === 'All' || f.sentiment === sentimentFilter) &&
      (tempFilter === 'All' || f.temperature === tempFilter)
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedFeedback = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const csatTrend = useMemo(() => {
    if (!hasFeedback || enrichedRecords.length === 0) return [];
    const recent = enrichedRecords.slice(0, 6).reverse();
    return recent.map((rec, idx) => ({
      label: `#${idx + 1}`,
      value: Math.round(rec.qualityScore || (rec.rating ? rec.rating * 20 : avgQuality ?? 0)),
    }));
  }, [hasFeedback, enrichedRecords, avgQuality]);

  const positiveShare =
    liveSummary && liveSummary.positivePct > 0
      ? Math.round(liveSummary.positivePct)
      : hasFeedback
        ? Math.round((positiveCount / totalCount) * 100)
        : 0;

  const feedbackStats: Stat[] = [
    {
      icon: RiStarLine,
      label: 'CSAT Score',
      value: avgRatingNum !== null ? `${avgRatingNum.toFixed(1)} / 5.0` : '—',
      delta: hasFeedback ? `${positiveShare}% positive` : '0 reviews',
      deltaColor: hasFeedback ? 'lime' : 'neutral',
      tone: 'orange',
      caption: 'Caller survey index',
      hint: 'Average post-interaction satisfaction score submitted across voice and chat surveys.',
    },
    {
      icon: RiSparkling2Line,
      label: 'Conversation Quality',
      value: avgQuality !== null ? `${avgQuality} / 100` : '—',
      delta: 'Tone parity',
      deltaColor: 'lime',
      tone: 'purple',
      caption: 'AI QA benchmark',
      hint: 'Automated rubric evaluating intent detection, empathy, and resolution accuracy.',
    },
    {
      icon: RiEmotionHappyLine,
      label: 'Positive Sentiment',
      value: positiveCount.toLocaleString(),
      delta: `${positiveShare}% share`,
      deltaColor: 'lime',
      tone: 'emerald',
      caption: `Of ${pluralize(enrichedRecords.length, 'review')}`,
      hint: 'Total reviews classified with positive caller sentiment.',
    },
    {
      icon: RiErrorWarningLine,
      label: 'Needs Attention',
      value: negativeCount.toLocaleString(),
      delta: `${neutralCount} neutral`,
      deltaColor: negativeCount > 0 ? 'rose' : 'lime',
      tone: 'pink',
      caption: 'Follow-up queue',
      hint: 'Negative sentiment conversations flagged for supervisor coaching or callback.',
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <BoardSectionHeader
        title="Customer Feedback & Conversation Quality"
        description={`Sentiment monitoring, CSAT indicators, and AI-generated call quality reviews for ${workspace.name}.`}
      />

      <StatCards variant="footer" stats={feedbackStats} columns={4} />

      {/* Customer Engagement & Lead Temperature Strip */}
      <BoardTrayCard
        title="Funnel & Social Message Classification"
        description="Automated segmentation across Active/Inactive engagement and Hot/Warm/Cold lead temperature"
        icon={Flame}
        iconTone="warning"
        bodyVariant="tray"
        action={
          <SegmentedControl
            aria-label="Filter by lead temperature"
            selectedKeys={[tempFilter]}
            onSelectionChange={(keys) => {
              const next = [...keys][0] as 'All' | 'Hot' | 'Warm' | 'Cold' | undefined;
              if (next) {
                setTempFilter(next);
                setPage(1);
              }
            }}
          >
            {(['All', 'Hot', 'Warm', 'Cold'] as const).map((t) => (
              <SegmentedControlItem key={t} id={t}>
                {t}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <BoardInnerCard className="p-3 text-xs">
            <div className="text-muted-foreground">Active Customers</div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-600">
              {activeCustomersCount}
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3 text-xs">
            <div className="text-muted-foreground">Inactive Customers</div>
            <div className="mt-1 font-mono text-lg font-bold text-muted-foreground">
              {inactiveCustomersCount}
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3 text-xs">
            <div className="text-muted-foreground">Hot Leads</div>
            <div className="mt-1 font-mono text-lg font-bold text-orange-500">
              {hotLeadsCount}
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3 text-xs">
            <div className="text-muted-foreground">Warm Leads</div>
            <div className="mt-1 font-mono text-lg font-bold text-brand">
              {warmLeadsCount}
            </div>
          </BoardInnerCard>
          <BoardInnerCard className="p-3 text-xs">
            <div className="text-muted-foreground">Cold Leads</div>
            <div className="mt-1 font-mono text-lg font-bold text-slate-500">
              {coldLeadsCount}
            </div>
          </BoardInnerCard>
        </div>
      </BoardTrayCard>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <BoardTrayCard
          title="Feedback & Quality Score Trend"
          description="Weekly AI conversation quality index across voice & chat"
          icon={RiLineChartLine}
          iconTone="success"
          bodyVariant="tray"
          className="lg:col-span-7"
        >
          <BoardInnerCard className="p-4">
            <SparkAreaTrendChart
              data={csatTrend}
              strokeColor="#16a34a"
              valueSuffix="/100"
            />
          </BoardInnerCard>
        </BoardTrayCard>

        <BoardTrayCard
          title="Sentiment Distribution & Quality Breakdown"
          description="Evaluated from caller tone & post-booking surveys"
          icon={RiPieChartLine}
          iconTone="purple"
          bodyVariant="tray"
          className="lg:col-span-5"
        >
          <BoardInnerCard className="p-4">
            <ProgressBreakdown
              items={[
                {
                  label: 'Positive Sentiment',
                  value: positiveCount,
                  total: totalCount,
                  colorClass: 'bg-status-success',
                },
                {
                  label: 'Neutral Sentiment',
                  value: neutralCount,
                  total: totalCount,
                  colorClass: 'bg-brand',
                },
                {
                  label: 'Negative Sentiment',
                  value: negativeCount,
                  total: totalCount,
                  colorClass: 'bg-status-danger',
                },
              ]}
            />
          </BoardInnerCard>
        </BoardTrayCard>
      </div>

      {/* Feedback List */}
      <BoardTrayCard
        title="Feedback History & AI Call Summaries"
        description="Post-interaction transcripts and caller sentiment scoring"
        icon={RiMessage3Line}
        iconTone="info"
        action={
          <SegmentedControl
            aria-label="Filter feedback by sentiment"
            selectedKeys={[sentimentFilter]}
            onSelectionChange={(keys) => {
              const next = [...keys][0] as 'All' | Sentiment | undefined;
              if (next) {
                setSentimentFilter(next);
                setPage(1);
              }
            }}
          >
            {SENTIMENT_FILTERS.map((s) => (
              <SegmentedControlItem key={s} id={s}>
                {s}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        }
        bodyVariant="tray"
        footer={
          filtered.length > pageSize ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
              <span className="font-mono tabular-nums">
                Showing {formatNumber((safePage - 1) * pageSize + 1)}–
                {formatNumber(Math.min(safePage * pageSize, filtered.length))} of{' '}
                {pluralize(filtered.length, 'review')}
              </span>
              <Pagination
                page={safePage}
                totalPages={totalPages}
                onChange={(nextPage) => setPage(nextPage)}
              />
            </div>
          ) : undefined
        }
      >
        {filtered.length === 0 ? (
          <BoardInnerCard className="py-8">
            <Empty className="border-0 py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageSquareHeart aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>
                  {enrichedRecords.length === 0
                    ? 'No customer feedback recorded yet'
                    : `No feedback entries match "${sentimentFilter}" / "${tempFilter}"`}
                </EmptyTitle>
                <EmptyDescription>
                  Survey scores and caller sentiment reviews will appear here after completed conversations.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </BoardInnerCard>
        ) : (
          <div className="flex flex-col gap-2">
            {paginatedFeedback.map((fb) => (
              <BoardInnerCard key={fb.id} className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <BoardStatusTile
                      icon={fb.sentiment === 'Positive' ? Smile : fb.sentiment === 'Neutral' ? Meh : Frown}
                      tone={
                        fb.sentiment === 'Positive'
                          ? 'success'
                          : fb.sentiment === 'Neutral'
                            ? 'info'
                            : 'error'
                      }
                      size="sm"
                    />
                    <button
                      type="button"
                      dir="auto"
                      onClick={() => onInspectCustomer(fb.customerId)}
                      className="cursor-pointer text-left text-xs font-bold text-text-primary transition-colors hover:text-brand"
                    >
                      {fb.customerName}
                    </button>
                    <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                      {fb.channel}
                    </Badge>
                    {fb.engagementStatus && (
                      <Badge
                        variant={fb.engagementStatus === 'Active' ? 'success' : 'secondary'}
                        className="shrink-0 font-mono text-[10px]"
                      >
                        {fb.engagementStatus}
                      </Badge>
                    )}
                    {fb.temperature && (
                      <Badge
                        variant={
                          fb.temperature === 'Hot'
                            ? 'warning'
                            : fb.temperature === 'Warm'
                              ? 'info'
                              : 'outline'
                        }
                        className="shrink-0 font-mono text-[10px]"
                      >
                        {fb.temperature}
                      </Badge>
                    )}
                    <span className="shrink-0 font-mono text-[11px] font-semibold whitespace-nowrap text-text-primary tabular-nums">
                      {fb.rating.toFixed(1)} / 5 · Quality {fb.qualityScore}%
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-text-tertiary">
                    {fb.date}
                  </span>
                </div>

                <p dir="auto" className="text-xs leading-relaxed text-text-primary [overflow-wrap:anywhere]">
                  "{fb.comment}"
                </p>

                <Separator />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <strong className="text-text-primary">AI Summary:</strong>{' '}
                    {fb.aiCallSummary}
                  </span>
                  <div className="flex items-center gap-2">
                    {fb.recordingUrl && (
                      <span className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] text-brand">
                        <Headphones className="size-3" />
                        AI Call Sample
                      </span>
                    )}
                    <BoardPillAction
                      variant="secondary"
                      size="xs"
                      trailingIcon={ArrowUpRight}
                      onClick={() => onInspectCall(fb.callId)}
                    >
                      Inspect Call
                    </BoardPillAction>
                  </div>
                </div>
                {fb.recordingUrl && (
                  <audio controls preload="metadata" src={fb.recordingUrl} className="mt-1 h-8 w-full" />
                )}
              </BoardInnerCard>
            ))}
          </div>
        )}
      </BoardTrayCard>
    </div>
  );
}
