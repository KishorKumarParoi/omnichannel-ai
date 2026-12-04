import { useState } from 'react';
import { ArrowUpRight, Sparkle } from '@phosphor-icons/react';
import engineerOneImg from '../assets/images/engineer-1.jpg';
import engineerTwoImg from '../assets/images/engineer-2.jpg';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { AisolnLogoMark } from './Navbar';

type LegalDoc = 'privacy' | 'terms' | null;

export function Footer() {
  const [openLegal, setOpenLegal] = useState<LegalDoc>(null);

  return (
    <footer className="w-full bg-surface text-ink-dark border-t border-border-subtle overflow-hidden">
      {/* Joyful Pre-Footer Bauhaus Human & Geometric Strip */}
      <div className="w-full bg-surface-ice border-b border-border-subtle py-6">
        <div className="max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20">
          <div className="grid grid-cols-6 gap-2 sm:gap-4 items-center">
            <div className="h-16 sm:h-24 rounded-2xl bg-brand flex items-center justify-center">
              <div className="size-8 sm:size-12 rounded-tl-full bg-white" />
            </div>
            <div className="h-16 sm:h-24 rounded-full bg-amber overflow-hidden flex items-center justify-center p-1">
              <img
                src={engineerOneImg}
                alt="AISOLN engineering team member"
                className="size-full rounded-full object-cover object-top"
              />
            </div>
            <div className="h-16 sm:h-24 rounded-2xl bg-navy-deep flex items-center justify-center">
              <Sparkle weight="fill" className="size-7 sm:size-10 text-mint" aria-hidden="true" />
            </div>
            <div className="h-16 sm:h-24 rounded-full bg-mint overflow-hidden flex items-center justify-center p-1">
              <img
                src={engineerTwoImg}
                alt="AISOLN product lead"
                className="size-full rounded-full object-cover object-top"
              />
            </div>
            <div className="h-16 sm:h-24 rounded-2xl bg-brand-soft flex items-center justify-center">
              <div className="size-8 sm:size-12 rounded-full border-4 border-brand" />
            </div>
            <div className="h-16 sm:h-24 rounded-2xl rounded-tr-[48px] bg-mint flex items-center justify-center">
              <div className="size-6 sm:size-8 rotate-45 rounded-xs bg-navy-deep" />
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20 pt-16 pb-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12">
          <div className="md:col-span-5 flex flex-col justify-between gap-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <AisolnLogoMark className="size-7" />
                <span className="heading-5 text-ink-dark">AISOLN</span>
              </div>
              <p className="body-3 text-text-muted max-w-sm">
                AI native software engineering company partnering with founders from idea to scale,
                plus our in house Product Lab.
              </p>
            </div>
            <div>
              <a
                href="mailto:hello@aisoln.biz"
                className="font-mono caption-1 text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand rounded"
              >
                hello@aisoln.biz
              </a>
            </div>
          </div>

          <div className="md:col-span-4 flex flex-col gap-4">
            <div className="caption-3 uppercase tracking-[0.1em] text-text-muted">Company</div>
            <ul className="flex flex-col gap-3 body-6">
              <li>
                <a
                  href="#services"
                  className="text-text-muted hover:text-brand transition-colors focus-visible:outline-2 focus-visible:outline-brand rounded"
                >
                  Services
                </a>
              </li>
              <li>
                <a
                  href="#products"
                  className="text-text-muted hover:text-brand transition-colors focus-visible:outline-2 focus-visible:outline-brand rounded"
                >
                  Product Lab
                </a>
              </li>
              <li>
                <a
                  href="#tech-stack"
                  className="text-text-muted hover:text-brand transition-colors focus-visible:outline-2 focus-visible:outline-brand rounded"
                >
                  Tech Stack
                </a>
              </li>
              <li>
                <a
                  href="#faq"
                  className="text-text-muted hover:text-brand transition-colors focus-visible:outline-2 focus-visible:outline-brand rounded"
                >
                  FAQ
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 flex flex-col gap-4">
            <div className="caption-3 uppercase tracking-[0.1em] text-text-muted">
              Product Lab
            </div>
            <div className="flex flex-col gap-3">
              <a
                href="https://omnivoice.chat"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 button-md text-brand hover:text-brand-hover transition-colors group focus-visible:outline-2 focus-visible:outline-brand rounded"
              >
                <span>OmniVoice.chat</span>
                <ArrowUpRight
                  weight="bold"
                  className="size-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                />
              </a>
              <a
                href="#products"
                className="body-6 text-text-muted hover:text-brand transition-colors focus-visible:outline-2 focus-visible:outline-brand rounded"
              >
                Wedding Photo Finder (Pipeline)
              </a>
            </div>
          </div>
        </div>

        <Separator className="mt-12 mb-8" />

        <div className="flex flex-col md:flex-row items-center justify-between gap-4 caption-2 text-text-muted">
          <div>&copy; {new Date().getFullYear()} AISOLN. All rights reserved.</div>
          <div className="flex items-center gap-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setOpenLegal('privacy')}
              className="text-text-muted hover:text-brand"
            >
              Privacy Policy
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setOpenLegal('terms')}
              className="text-text-muted hover:text-brand"
            >
              Terms of Service
            </Button>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="pt-8 text-center select-none font-display font-medium tracking-[0.06em] uppercase text-surface-subtle text-4xl sm:text-6xl md:text-8xl leading-none"
        >
          BUILD BEYOND
        </div>
      </div>

      <Dialog
        open={openLegal !== null}
        onOpenChange={(open) => {
          if (!open) {
            setOpenLegal(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="heading-6 text-ink-dark">
              {openLegal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
            </DialogTitle>
            <DialogDescription className="body-6 text-text-muted">
              {openLegal === 'privacy'
                ? 'AISOLN collects only the contact details and project notes you submit through our discovery form. Submissions are used solely to review your inquiry and reply from our engineering team. We never sell or share inquiry records with third party data brokers.'
                : 'Information on this website, including interactive Product Lab previews for OmniVoice.chat and Wedding Photo Finder, is provided for general evaluation. Monthly software and dedicated engineering plans can be canceled anytime with zero long term lock in, and custom software engagements are governed by a mutually signed Master Services Agreement and NDA prior to kickoff.'}
            </DialogDescription>
          </DialogHeader>
          <Separator />
          <DialogFooter>
            <DialogClose render={<Button variant="default" size="sm" />}>Close</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </footer>
  );
}
