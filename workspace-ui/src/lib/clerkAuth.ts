import { ClerkUserProfile } from '../types/workspace';

const DEFAULT_CLERK_PUB_KEY = 'pk_live_Y2xlcmsub21uaXZvaWNlLmNoYXQk';
const CLERK_BROWSER_JS_URL =
  'https://clerk.omnivoice.chat/npm/@clerk/clerk-js@6/dist/clerk.browser.js';

export interface ClerkGlobal {
  loaded?: boolean;
  load?: (opts?: Record<string, unknown>) => Promise<void>;
  openSignIn?: (opts?: Record<string, unknown>) => void;
  openSignUp?: (opts?: Record<string, unknown>) => void;
  mountSignIn?: (node: HTMLElement, opts?: Record<string, unknown>) => void;
  mountSignUp?: (node: HTMLElement, opts?: Record<string, unknown>) => void;
  unmountSignIn?: (node: HTMLElement) => void;
  unmountSignUp?: (node: HTMLElement) => void;
  addListener?: (cb: (resources: { user?: ClerkGlobal['user'] }) => void) => () => void;
  signOut?: () => Promise<void>;
  user?: {
    firstName?: string | null;
    lastName?: string | null;
    primaryEmailAddress?: { emailAddress?: string } | null;
    emailAddresses?: Array<{ emailAddress?: string }>;
  } | null;
}

let clerkInitPromise: Promise<ClerkGlobal | null> | null = null;

/**
 * Load Clerk JS bound to clerk.kishor.tech (same production Clerk instance
 * used on ai-voice-receptionist.kishor.tech).
 */
export async function ensureClerkLoaded(): Promise<ClerkGlobal | null> {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Clerk?: ClerkGlobal;
    __clerk_publishable_key?: string;
  };
  if (win.Clerk?.loaded) {
    return win.Clerk;
  }
  if (clerkInitPromise) return clerkInitPromise;

  clerkInitPromise = (async () => {
    try {
      let pubKey = win.__clerk_publishable_key || DEFAULT_CLERK_PUB_KEY;
      const isProdDomain =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'omnivoice.chat' ||
          window.location.hostname.endsWith('.omnivoice.chat'));
      if (!isProdDomain && !win.__clerk_publishable_key) {
        try {
          const res = await fetch('/api/config');
          if (res.ok) {
            const cfg = (await res.json()) as { clerk_publishable_key?: string };
            if (cfg.clerk_publishable_key?.trim()) {
              pubKey = cfg.clerk_publishable_key.trim();
            }
          }
        } catch {
          // Use DEFAULT_CLERK_PUB_KEY
        }
      }

      if (!win.Clerk) {
        await new Promise<void>((resolve, reject) => {
          const existing = document.querySelector<HTMLScriptElement>(
            'script[data-clerk-publishable-key]'
          );
          if (existing) {
            if ((window as unknown as { Clerk?: ClerkGlobal }).Clerk) {
              resolve();
              return;
            }
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener('error', () => reject(new Error('Clerk script error')), {
              once: true,
            });
            setTimeout(() => resolve(), 2500);
            return;
          }
          const script = document.createElement('script');
          script.src = CLERK_BROWSER_JS_URL;
          script.async = true;
          script.crossOrigin = 'anonymous';
          script.setAttribute('data-clerk-publishable-key', pubKey);
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Clerk script failed to load'));
          document.head.appendChild(script);
        });
      }

      const clerk = (window as unknown as { Clerk?: ClerkGlobal }).Clerk;
      if (!clerk) return null;
      if (typeof clerk.load === 'function' && !clerk.loaded) {
        await clerk.load();
      }
      return clerk;
    } catch {
      return null;
    }
  })();

  return clerkInitPromise;
}

export function extractClerkProfile(
  clerk: { user?: ClerkGlobal['user'] } | null | undefined
): ClerkUserProfile | null {
  const user = clerk?.user;
  if (!user) return null;
  const email =
    user.primaryEmailAddress?.emailAddress ||
    user.emailAddresses?.[0]?.emailAddress ||
    '';
  if (!email) return null;
  return {
    email,
    firstName: user.firstName || 'Business',
    lastName: user.lastName || 'Owner',
    signedInAt: new Date().toISOString(),
  };
}
