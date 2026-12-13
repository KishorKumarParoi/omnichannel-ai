import { createRoot } from 'react-dom/client';
import { ClerkProvider } from '@clerk/react';
import { Analytics } from '@vercel/analytics/react';
import { ThemeProvider } from 'next-themes';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const PROD_CLERK_KEY = 'pk_live_Y2xlcmsub21uaXZvaWNlLmNoYXQk';
const DEV_CLERK_KEY = 'pk_test_cmVsYXRpdmUtZHVja2xpbmctNzk3Mi5jbGVyay5hY2NvdW50cy5kZXYk';

function resolvePublishableKey(): string {
  const envKey = (import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined)?.trim();
  if (envKey) return envKey;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'omnivoice.chat' || host.endsWith('.omnivoice.chat')) {
      return PROD_CLERK_KEY;
    }
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) {
      return DEV_CLERK_KEY;
    }
    // Non-production preview/staging domains (e.g. *.vercel.app) cannot use omnivoice.chat live key
    return DEV_CLERK_KEY;
  }
  return PROD_CLERK_KEY;
}

const PUBLISHABLE_KEY = resolvePublishableKey();
const rootElement = document.getElementById('root');

if (rootElement) {
  createRoot(rootElement).render(
    <ErrorBoundary>
      <ClerkProvider
        publishableKey={PUBLISHABLE_KEY}
        afterSignOutUrl="/"
        signInUrl="/workspace?auth=signin"
        signUpUrl="/workspace?auth=signup"
        signInForceRedirectUrl="/workspace"
        signUpForceRedirectUrl="/workspace"
        signInFallbackRedirectUrl="/workspace"
        signUpFallbackRedirectUrl="/workspace"
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
        </ThemeProvider>
        {typeof window !== 'undefined' &&
          !['localhost', '127.0.0.1'].includes(window.location.hostname) && <Analytics />}
      </ClerkProvider>
    </ErrorBoundary>
  );
}
