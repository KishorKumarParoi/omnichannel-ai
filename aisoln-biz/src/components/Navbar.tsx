import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, X } from '@phosphor-icons/react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

interface NavbarProps {
  isDrawerOpen: boolean;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
}

const NAV_LINKS = [
  { label: '10 Sites', href: '#network', id: 'network' },
  { label: 'API & Pricing', href: '#api-pricing', id: 'api-pricing' },
  { label: 'Dashboard', href: '#dashboard', id: 'dashboard' },
  { label: 'Services', href: '#services', id: 'services' },
  { label: 'FAQ', href: '#faq', id: 'faq' },
];

export function AisolnLogoMark({ className = 'size-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#06283D" />
      <path
        d="M16 6.5L24.5 23.5H20.3L18.45 19.6H13.55L11.7 23.5H7.5L16 6.5ZM16 11.9L14.55 15.85H17.45L16 11.9Z"
        fill="#FFFFFF"
      />
      <circle cx="24" cy="8.5" r="2.5" fill="#09DD98" />
    </svg>
  );
}

export function Navbar({ isDrawerOpen, onOpenDrawer, onCloseDrawer }: NavbarProps) {
  const [activeSection, setActiveSection] = useState<string>('top');

  useEffect(() => {
    const trackedSections: { id: string; navId: string }[] = [
      { id: 'top', navId: 'top' },
      { id: 'services', navId: 'services' },
      { id: 'products', navId: 'products' },
      { id: 'tech-stack', navId: 'tech-stack' },
      { id: 'faq', navId: 'faq' },
      { id: 'contact', navId: 'contact' },
    ];

    let rafId = 0;

    const updateActiveSection = () => {
      rafId = 0;
      const triggerOffset = 140;
      let current = 'top';

      for (const item of trackedSections) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= triggerOffset) {
          current = item.navId;
        }
      }

      setActiveSection((prev) => (prev === current ? prev : current));
    };

    const onScroll = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(updateActiveSection);
    };

    updateActiveSection();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <Sheet
      open={isDrawerOpen}
      onOpenChange={(open) => {
        if (open) {
          onOpenDrawer();
        } else {
          onCloseDrawer();
        }
      }}
    >
      <header className="fixed top-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-32px)] max-w-[1040px]">
        <div className="bg-surface/88 backdrop-blur-xl border border-border-subtle rounded-2xl px-4 py-2 flex items-center justify-between gap-6 shadow-xs">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
          >
            <AisolnLogoMark className="size-7" />
            <span className="heading-6 tracking-tight text-ink-dark">AISOLN</span>
          </a>

          <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-6">
            {NAV_LINKS.map((item) => {
              const isCurrent = activeSection === item.id;
              return (
                <a
                  key={item.label}
                  href={item.href}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={cn(
                    'title-4 whitespace-nowrap shrink-0 py-1 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] border-b-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand',
                    isCurrent
                      ? 'text-brand border-brand'
                      : 'text-text-muted border-transparent hover:text-ink-dark',
                  )}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="default"
              nativeButton={false}
              render={<a href="#contact" />}
              className="hidden md:inline-flex"
            >
              <span>Start a project</span>
              <ArrowUpRight
                weight="bold"
                data-icon="inline-end"
                className="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/button:translate-x-0.5 group-hover/button:-translate-y-0.5"
              />
            </Button>

            <SheetTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={isDrawerOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  className="md:hidden text-ink-dark hover:bg-surface-ice"
                />
              }
            >
              <span className="relative w-5 h-4 flex flex-col justify-between" aria-hidden="true">
                <span
                  className={cn(
                    'block h-0.5 w-5 bg-current rounded-full origin-center transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    isDrawerOpen && 'translate-y-[7px] rotate-45',
                  )}
                />
                <span
                  className={cn(
                    'block h-0.5 w-5 bg-current rounded-full transition-opacity duration-300',
                    isDrawerOpen ? 'opacity-0' : 'opacity-100',
                  )}
                />
                <span
                  className={cn(
                    'block h-0.5 w-5 bg-current rounded-full origin-center transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
                    isDrawerOpen && '-translate-y-[7px] -rotate-45',
                  )}
                />
              </span>
            </SheetTrigger>
          </div>
        </div>
      </header>

      <SheetContent
        side="right"
        showCloseButton={false}
        className="dark w-full sm:max-w-full bg-navy-deep/96 backdrop-blur-2xl text-white border-none p-6 flex flex-col justify-between md:hidden"
      >
        <div className="flex flex-col gap-6">
          <SheetHeader className="p-0 flex-row items-center justify-between">
            <SheetTitle className="inline-flex items-center gap-2.5 text-white">
              <AisolnLogoMark className="size-7" />
              <span className="heading-6 text-white">AISOLN</span>
            </SheetTitle>
            <SheetClose
              render={
                <Button
                  variant="secondary"
                  size="icon-lg"
                  aria-label="Close navigation menu"
                  className="bg-navy-elevated text-white hover:bg-brand"
                />
              }
            >
              <X weight="bold" />
            </SheetClose>
          </SheetHeader>

          <Separator className="bg-border-dark" />

          <nav aria-label="Mobile Navigation Links" className="flex flex-col gap-3">
            {NAV_LINKS.map((item, idx) => {
              const delayMs = isDrawerOpen ? Math.min(idx * 60, 360) : 0;
              return (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={onCloseDrawer}
                  style={{
                    transitionDelay: `${delayMs}ms`,
                    transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  className={cn(
                    'heading-4 text-white hover:text-mint transition-all duration-500 flex items-center justify-between py-3 px-4 rounded-xl hover:bg-white/10 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-mint',
                    isDrawerOpen ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6',
                  )}
                >
                  <span>{item.label}</span>
                  <ArrowRight weight="bold" className="size-5 text-white/50" />
                </a>
              );
            })}
          </nav>
        </div>

        <SheetFooter className="p-0 flex flex-col gap-4">
          <Separator className="bg-border-dark" />

          <Button
            size="lg"
            nativeButton={false}
            render={<a href="#contact" onClick={onCloseDrawer} />}
            className="w-full"
          >
            <span>Start a project</span>
            <ArrowUpRight weight="bold" data-icon="inline-end" />
          </Button>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 caption-4 font-mono text-outline-variant">
            <a href="mailto:hello@aisoln.biz" className="hover:text-mint transition-colors">
              hello@aisoln.biz
            </a>
            <span>AI Native Software Company</span>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
