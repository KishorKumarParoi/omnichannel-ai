import { useState } from 'react';
import {
  RiEmotionHappyLine,
  RiErrorWarningLine,
  RiLineChartLine,
  RiMessage3Line,
  RiPieChartLine,
  RiSparkling2Line,
  RiStarLine,
} from '@remixicon/react';
import { ArrowUpRight, Frown, Meh, MessageSquareHeart, Smile } from 'lucide-react';
import { Sentiment, WorkspaceTenant } from '../../types/workspace';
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
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const hasFeedback = workspace.feedback.length > 0;
  const positiveCount = workspace.feedback.filter((f) => f.sentiment === 'Positive').length;
  const neutralCount = workspace.feedback.filter((f) => f.sentiment === 'Neutral').length;
  const negativeCount = workspace.feedback.filter((f) => f.sentiment === 'Negative').length;
  const totalCount = Math.max(1, workspace.feedback.length);

  const avgRatingNum = hasFeedback
    ? Number((workspace.feedback.reduce((sum, f) => sum + f.rating, 0) / totalCount).toFixed(1))
    : null;
  const avgQuality = hasFeedback
    ? Math.round(workspace.feedback.reduce((sum, f) => sum + f.qualityScore, 0) / totalCount)
    : null;

  const filtered = workspace.feedback.filter(
    (f) => sentimentFilter === 'All' || f.sentiment === sentimentFilter
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedFeedback = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const csatTrend = hasFeedback && avgQuality !== null
    ? [
        { label: 'W1', value: 89 },
        { label: 'W2', value: 91 },
        { label: 'W3', value: 93 },
        { label: 'W4', value: 92 },
        { label: 'W5', value: 95 },
        { label: 'W6', value: avgQuality },
      ]
    : [];

  const positiveShare = hasFeedback ? Math.round((positiveCount / totalCount) * 100) : 0;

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
      caption: `Of ${pluralize(workspace.feedback.length, 'review')}`,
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
                  {workspace.feedback.length === 0
                    ? 'No customer feedback recorded yet'
                    : `No feedback entries match "${sentimentFilter}"`}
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
                  <BoardPillAction
                    variant="secondary"
                    size="xs"
                    trailingIcon={ArrowUpRight}
                    onClick={() => onInspectCall(fb.callId)}
                  >
                    Inspect Call
                  </BoardPillAction>
                </div>
              </BoardInnerCard>
            ))}
          </div>
        )}
      </BoardTrayCard>
    </div>
  );
}
