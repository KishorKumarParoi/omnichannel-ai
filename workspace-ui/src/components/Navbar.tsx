import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { LayoutDashboard, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { ToastType } from '../types/omnibook';
import { BrandBadge, BrandLockup } from './BrandLogo';

interface NavbarProps {
  onShowToast: (message: string, type?: ToastType) => void;
  onOpenSignIn: () => void;
  onOpenWorkspace: () => void;
}

const EASE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const NAV_LINKS = [
  { href: '#simulator', label: 'Live Demo' },
  { href: '#roi-calculator', label: 'ROI' },
  { href: '#integrations', label: 'Integrations' },
  { href: '#security', label: 'Security' },
  { href: '#faq', label: 'FAQ' },
];

export function Navbar({
  onShowToast,
  onOpenSignIn,
  onOpenWorkspace,
}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeHref, setActiveHref] = useState<string>('#simulator');
  const [themeMounted, setThemeMounted] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    setThemeMounted(true);
  }, []);

  const isDark = themeMounted && resolvedTheme === 'dark';

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    const sectionIds = ['simulator', 'roi-calculator', 'integrations', 'security', 'faq', 'book-appointment'];
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveHref(`#${visible[0].target.id}`);
        }
      },
      { rootMargin: '-25% 0px -55% 0px', threshold: [0.1, 0.35, 0.6] }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
      <header className="pointer-events-none fixed top-4 left-0 right-0 z-40 px-4">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-center gap-3">
          <div className="apple-glass-pill pointer-events-auto flex w-full max-w-lg items-center justify-between gap-2 rounded-full border border-black/[0.08] p-1.5 md:flex-1 md:max-w-md lg:w-fit lg:flex-none lg:max-w-none lg:gap-7">
            <div className="flex shrink-0 items-center gap-2">
              <a
                href="#"
                aria-label="OmniVoice.chat home"
                title="OmniVoice.chat"
                onClick={() =>
                  onShowToast(
                    'OmniVoice.chat: All 5 omnichannel pipes online • 99.99% SLA',
                    'info'
                  )
                }
                className="inline-flex rounded-full transition-transform duration-160 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:hover:scale-[1.03] active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <BrandBadge size="md" shape="circle" />
              </a>
            </div>

            <nav className="hidden items-center gap-6 lg:flex" aria-label="Primary">
              {NAV_LINKS.map((link) => {
                const isActive = activeHref === link.href;
                return (
                  <a
                    key={link.href}
                    href={link.href}
                    aria-current={isActive ? 'location' : undefined}
                    onClick={() => setActiveHref(link.href)}
                    className={cn(
                      'title-4 relative shrink-0 whitespace-nowrap transition-[color,transform] duration-150 ease hover:text-brand active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isActive ? 'font-semibold text-brand' : 'text-foreground/80'
                    )}
                  >
                    {link.label}
                    {isActive && (
                      <motion.span
                        layoutId="landing-nav-active-dot"
                        aria-hidden="true"
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', bounce: 0, duration: 0.34 }
                        }
                        className="pointer-events-none absolute -bottom-1.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-brand"
                      />
                    )}
                  </a>
                );
              })}
              <button
                type="button"
                onClick={onOpenSignIn}
                className="title-4 shrink-0 cursor-pointer whitespace-nowrap text-foreground/80 transition-[color,transform] duration-150 ease hover:text-brand active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Sign in
              </button>
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              <Button
                nativeButton={false}
                render={
                  <a
                    href="#book-appointment"
                    style={{
                      backgroundImage:
                        'radial-gradient(circle at 82% 20%, rgba(255, 122, 0, 0.24), transparent 55%), radial-gradient(circle at 18% 85%, rgba(6, 110, 180, 0.28), transparent 60%)',
                    }}
                  />
                }
                size="sm"
                className="button-sm h-10 touch-manipulation rounded-full border-0 bg-[#16181d] px-4 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_12px_-2px_rgba(22,24,29,0.28)] transition-[transform,background-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#1f232b] active:scale-[0.97] motion-reduce:active:scale-100 sm:px-5"
              >
                Contact sales
              </Button>

              <SheetTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                    className="size-10 rounded-full border-border/80 bg-secondary/70 text-foreground hover:bg-secondary lg:hidden"
                  />
                }
              >
                <span className="relative flex size-4 flex-col items-center justify-center">
                  <span
                    className={`block h-[1.75px] w-4 rounded-full bg-current transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                      mobileMenuOpen ? 'translate-y-[1px] rotate-45' : '-translate-y-[3px]'
                    }`}
                  />
                  <span
                    className={`block h-[1.75px] w-4 rounded-full bg-current transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                      mobileMenuOpen ? '-translate-y-[1px] -rotate-45' : 'translate-y-[3px]'
                    }`}
                  />
                </span>
              </SheetTrigger>
            </div>
          </div>

          <div className="pointer-events-auto hidden shrink-0 items-center gap-1 rounded-full border border-black/[0.08] bg-white/85 p-1.5 shadow-[0_14px_38px_-12px_rgba(26,29,33,0.16),0_2px_6px_-1px_rgba(26,29,33,0.06)] backdrop-blur-xl dark:border-white/15 dark:bg-card/85 md:flex">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setTheme(isDark ? 'light' : 'dark')}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Light mode' : 'Dark mode'}
              className="size-10 rounded-full text-foreground hover:bg-secondary"
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenWorkspace}
              className="button-sm h-10 touch-manipulation rounded-full px-4 text-foreground transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-secondary active:scale-[0.97] motion-reduce:active:scale-100"
            >
              <LayoutDashboard data-icon="inline-start" className="text-brand" />
              <span>Workspace</span>
            </Button>
          </div>
        </div>
      </header>

      <SheetContent
        side="right"
        className="flex flex-col justify-between bg-background/95 p-6 backdrop-blur-xl lg:hidden"
      >
        <div className="flex flex-col gap-5">
          <SheetHeader className="p-0">
            <SheetTitle className="flex items-center">
              <BrandLockup size="sm" />
            </SheetTitle>
          </SheetHeader>

          <Separator />

          <nav aria-label="Mobile Navigation" className="flex flex-col gap-1.5">
            {NAV_LINKS.map((link, idx) => {
              const isActive = activeHref === link.href;
              return (
                <motion.div
                  key={link.href}
                  initial={{ opacity: 0, y: 24 }}
                  animate={mobileMenuOpen ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
                  transition={{
                    duration: 0.45,
                    delay: Math.min(idx * 0.06, 0.3),
                    ease: EASE_CURVE,
                  }}
                >
                  <Button
                    variant="ghost"
                    nativeButton={false}
                    render={
                      <a
                        href={link.href}
                        aria-current={isActive ? 'location' : undefined}
                        onClick={() => {
                          setActiveHref(link.href);
                          setMobileMenuOpen(false);
                        }}
                      />
                    }
                    className={cn(
                      'button-sm w-full justify-start',
                      isActive && 'bg-accent text-brand'
                    )}
                  >
                    {link.label}
                  </Button>
                </motion.div>
              );
            })}
          </nav>
        </div>

        <SheetFooter className="flex flex-col gap-2.5 p-0">
          <Separator />
          <Button
            type="button"
            variant="outline"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className="button-sm w-full rounded-full"
          >
            {isDark ? <Sun className="mr-1.5 size-4" /> : <Moon className="mr-1.5 size-4" />}
            <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
          </Button>
          <Button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenWorkspace();
            }}
            className="button-sm w-full rounded-full"
          >
            <LayoutDashboard data-icon="inline-start" />
            <span>Open Workspace</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenSignIn();
            }}
            className="button-sm w-full rounded-full"
          >
            Sign in
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
