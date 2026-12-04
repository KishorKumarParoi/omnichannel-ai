import { ArrowLeft } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { AisolnLogoMark } from './Navbar';

interface NotFoundViewProps {
  onGoHome: () => void;
}

export function NotFoundView({ onGoHome }: NotFoundViewProps) {
  return (
    <div className="min-h-screen bg-background text-ink-secondary flex flex-col items-center justify-center px-4 py-16">
      <Card className="max-w-md w-full border border-border-subtle shadow-xs">
        <CardContent className="p-0">
          <Empty className="p-8">
            <EmptyHeader>
              <EmptyMedia className="mb-2 inline-flex items-center gap-2.5">
                <AisolnLogoMark className="size-8" />
                <span className="heading-6 text-ink-secondary">AISOLN</span>
              </EmptyMedia>
              <span className="font-mono caption-3 uppercase tracking-[0.12em] text-text-muted">
                Error 404
              </span>
              <EmptyTitle className="heading-3 text-ink-secondary">Page not found</EmptyTitle>
              <EmptyDescription className="body-3 text-text-muted">
                The page you requested does not exist or has moved. Return to the main site to
                explore AISOLN and OmniVoice.chat.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button type="button" size="lg" onClick={onGoHome}>
                <ArrowLeft weight="bold" data-icon="inline-start" />
                <span>Back to home</span>
              </Button>
            </EmptyContent>
          </Empty>
        </CardContent>
      </Card>
    </div>
  );
}
