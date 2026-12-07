import { ArrowLeft, LayoutDashboard } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { BrandLockup } from './BrandLogo';

interface NotFoundViewProps {
  pathname: string;
  onGoHome: () => void;
  onOpenWorkspace: () => void;
}

export function NotFoundView({
  pathname,
  onGoHome,
  onOpenWorkspace,
}: NotFoundViewProps) {
  return (
    <main className="rc-hero-backdrop flex min-h-dvh w-full items-center justify-center px-6 py-16">
      <Card className="w-full max-w-lg rounded-3xl border bg-background/95 p-8 text-center shadow-lg">
        <CardContent className="flex flex-col items-center gap-5 p-0">
          <BrandLockup size="sm" />

          <Badge variant="warning" className="caption-3 px-3 py-1 uppercase">
            404 • Page Not Found
          </Badge>

          <div className="flex flex-col gap-2">
            <h1 className="heading-3 text-foreground">
              We could not find that page
            </h1>
            <p className="body-6 text-muted-foreground">
              The route <span className="font-mono text-foreground">{pathname}</span> does not
              match an active OmniVoice.chat page. Return to the main site or launch your
              workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              type="button"
              onClick={onGoHome}
              className="button-sm h-11 rounded-full px-6"
            >
              <ArrowLeft data-icon="inline-start" />
              <span>Back to OmniVoice.chat</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onOpenWorkspace}
              className="button-sm h-11 rounded-full px-6"
            >
              <LayoutDashboard data-icon="inline-start" />
              <span>Open Workspace</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
