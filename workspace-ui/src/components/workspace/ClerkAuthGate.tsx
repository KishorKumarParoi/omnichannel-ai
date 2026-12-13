import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import {
  ClerkDegraded,
  ClerkFailed,
  ClerkLoaded,
  ClerkLoading,
  SignIn,
  SignUp,
  useAuth,
  useOrganization,
  useSession,
  useUser,
} from '@clerk/react';
import { ArrowRight, CheckCircle2, Gift, Loader2, Phone, Sparkles, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { isClerkAuthCallbackLocation, isWorkspacePath } from '../../lib/workspaceRouter';
import { ClerkUserProfile } from '../../types/workspace';
import { WorkspaceLoader } from './WorkspaceLoader';

interface ClerkAuthGateProps {
  onAuthenticated: (profile: ClerkUserProfile, businessName?: string, tenantId?: string) => void;
  onExploreSample: () => void;
}

const PENDING_REF_CODE_KEY = 'omnivoice_pending_reference_code';
const PENDING_PHONE_KEY = 'omnivoice_pending_phone_number';

function readStorage(key: string): string {
  try {
    return (window.localStorage.getItem(key) || '').trim();
  } catch {
    return '';
  }
}

function writeStorage(key: string, val: string): void {
  try {
    const clean = val.trim();
    if (clean) {
      window.localStorage.setItem(key, clean);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function buildClerkSocialPayload(user: NonNullable<ReturnType<typeof useUser>['user']>) {
  const externalAccounts = (user.externalAccounts || []).map((acc) => ({
    provider: acc.provider,
    emailAddress: acc.emailAddress || '',
    username: acc.username || '',
    firstName: acc.firstName || '',
    lastName: acc.lastName || '',
  }));
  const phoneNumbers = (user.phoneNumbers || []).map((p) => p.phoneNumber).filter(Boolean);
  const emailAddresses = (user.emailAddresses || []).map((e) => e.emailAddress).filter(Boolean);
  return {
    auth_provider: 'clerk',
    clerk_user_id: user.id,
    providers: [
      ...new Set([
        ...externalAccounts.map((a) => a.provider).filter(Boolean),
        ...(emailAddresses.length ? ['email'] : []),
        ...(phoneNumbers.length ? ['phone'] : []),
      ]),
    ],
    external_accounts: externalAccounts,
    email_addresses: emailAddresses,
    phone_numbers: phoneNumbers,
  };
}

export function ClerkAuthGate({
  onAuthenticated,
  onExploreSample,
}: ClerkAuthGateProps) {
  const { isLoaded: authLoaded, isSignedIn: authSignedIn } = useAuth();
  const { isLoaded, isSignedIn, user } = useUser();
  const { session } = useSession();
  const { organization } = useOrganization();
  const syncedUserRef = useRef<string | null>(null);

  const hasPendingTask = Boolean(
    session && (session.status === 'pending' || session.currentTask)
  );
  const isFullySignedIn = Boolean(
    (authSignedIn || isSignedIn) && !hasPendingTask
  );

  const isAuthCallback =
    typeof window !== 'undefined' &&
    isClerkAuthCallbackLocation(window.location.search, window.location.hash);

  const [authTab, setAuthTab] = useState<'signin' | 'signup'>(() => {
    if (typeof window !== 'undefined') {
      const mode = new URLSearchParams(window.location.search).get('auth');
      if (mode === 'signup') return 'signup';
      if (window.location.hash.startsWith('#/sign-up')) return 'signup';
    }
    return 'signin';
  });

  const [clerkLoadTimedOut, setClerkLoadTimedOut] = useState(false);
  const [useEmailPassword, setUseEmailPassword] = useState(false);

  // Fallback local auth state (used if Clerk JS fails to load or times out)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState(() =>
    typeof window !== 'undefined' ? readStorage(PENDING_PHONE_KEY) : ''
  );
  const [referenceCode, setReferenceCode] = useState(() =>
    typeof window !== 'undefined' ? readStorage(PENDING_REF_CODE_KEY) : ''
  );
  const [refCheckState, setRefCheckState] = useState<{
    status: 'idle' | 'checking' | 'valid' | 'invalid';
    message: string;
  }>({ status: 'idle', message: '' });
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleValidateReferenceCode(rawCode?: string) {
    const clean = (rawCode ?? referenceCode).trim().toUpperCase();
    setReferenceCode(clean);
    writeStorage(PENDING_REF_CODE_KEY, clean);
    if (!clean) {
      setRefCheckState({ status: 'idle', message: '' });
      return;
    }
    setRefCheckState({ status: 'checking', message: 'Checking reference code...' });
    try {
      const res = await fetch('/api/auth/validate-reference-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference_code: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        valid?: boolean;
        message?: string;
      };
      if (data.valid) {
        setRefCheckState({
          status: 'valid',
          message:
            data.message || 'Approved! You will get Premium Tier free for 10 minutes after sign-up.',
        });
      } else {
        setRefCheckState({
          status: 'invalid',
          message:
            data.message ||
            'Code not approved. You can still sign up — your workspace will start on the Free Tier.',
        });
      }
    } catch {
      setRefCheckState({
        status: 'idle',
        message: 'Reference code saved and will be verified on sign-up.',
      });
    }
  }

  useEffect(() => {
    if (authLoaded && isLoaded) {
      setClerkLoadTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setClerkLoadTimedOut(true);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [authLoaded, isLoaded]);

  function handleSwitchTab(nextTab: 'signin' | 'signup') {
    setAuthTab(nextTab);
    setErrorMsg(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('auth', nextTab);
      if (url.hash.startsWith('#/')) {
        url.hash = '';
      }
      window.history.replaceState({}, '', url.toString());
    }
  }

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn || !user || hasPendingTask) {
      syncedUserRef.current = null;
      if (!authSignedIn) {
        try {
          window.localStorage.removeItem('omnivoice_clerk_user');
        } catch {
          // Ignore storage errors
        }
      }
      return;
    }
    const syncKey = `${user.id}:${organization?.id || 'personal'}`;
    if (syncedUserRef.current === syncKey) return;
    syncedUserRef.current = syncKey;

    const primaryEmail =
      user.primaryEmailAddress?.emailAddress ||
      user.emailAddresses?.[0]?.emailAddress ||
      '';
    const resolvedPhone =
      user.primaryPhoneNumber?.phoneNumber ||
      user.phoneNumbers?.[0]?.phoneNumber ||
      readStorage(PENDING_PHONE_KEY) ||
      '';
    const pendingRefCode = readStorage(PENDING_REF_CODE_KEY);
    const resolvedFirst = user.firstName || primaryEmail.split('@')[0] || 'Workspace';
    const resolvedLast = user.lastName || 'Owner';
    const fullName = user.fullName || `${resolvedFirst} ${resolvedLast}`.trim();
    const socialPayload = buildClerkSocialPayload(user);

    const profile: ClerkUserProfile = {
      userId: user.id,
      email: primaryEmail,
      phoneNumber: resolvedPhone || undefined,
      firstName: resolvedFirst,
      lastName: resolvedLast,
      referenceCode: pendingRefCode || undefined,
      signedInAt: new Date().toISOString(),
    };

    try {
      window.localStorage.setItem('omnivoice_clerk_user', JSON.stringify(profile));
    } catch {
      // Ignore storage errors
    }

    void fetch('/api/auth/clerk-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clerk_user_id: user.id,
        email: primaryEmail,
        phone: resolvedPhone,
        name: fullName,
        first_name: resolvedFirst,
        last_name: resolvedLast,
        reference_code: pendingRefCode,
        credential_social_account: socialPayload,
        company_name: organization?.name || `${resolvedFirst}'s Workspace`,
        org_id: organization?.id || '',
        org_name: organization?.name || '',
        org_slug: organization?.slug || '',
      }),
    })
      .then((res) => res.json().catch(() => ({})))
      .then((data: { token?: string; user?: { company_name?: string; tenant_id?: string } }) => {
        if (data?.token) {
          try {
            window.localStorage.setItem('paroi_auth_token', data.token);
          } catch {
            // Ignore storage errors
          }
        }
        writeStorage(PENDING_REF_CODE_KEY, '');
        writeStorage(PENDING_PHONE_KEY, '');
        const rawCompany = data?.user?.company_name;
        const safeCompany =
          rawCompany && rawCompany !== 'Sample Workspace' ? rawCompany : undefined;
        onAuthenticated(profile, organization?.name || safeCompany, data?.user?.tenant_id);
      })
      .catch(() => {
        onAuthenticated(profile, organization?.name);
      });
  }, [
    authSignedIn,
    hasPendingTask,
    isLoaded,
    isSignedIn,
    user,
    organization,
    onAuthenticated,
  ]);

  async function handleFallbackSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail.includes('@')) {
      setErrorMsg('Please enter a valid work email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (authTab === 'signup' && !firstName.trim()) {
      setErrorMsg('Please enter your first name.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = authTab === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const resolvedCompany =
        businessName.trim() ||
        (firstName.trim() ? `${firstName.trim()}'s Workspace` : 'My Business Workspace');
      const payload =
        authTab === 'signup'
          ? {
              email: cleanEmail,
              password,
              first_name: firstName.trim(),
              last_name: lastName.trim(),
              phone_number: phoneNumber.trim(),
              reference_code: referenceCode.trim().toUpperCase(),
              credential_social_account: {
                auth_provider: 'email_password',
                providers: ['email_password', ...(phoneNumber.trim() ? ['phone'] : [])],
                email: cleanEmail,
                phone: phoneNumber.trim(),
              },
              company_name: resolvedCompany,
              role: 'user',
            }
          : {
              email: cleanEmail,
              password,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        detail?: string | Array<{ msg?: string }>;
        token?: string;
        user?: { id?: string; company_name?: string; tenant_id?: string };
      };

      if (!res.ok) {
        const parsedDetail =
          typeof data.detail === 'string'
            ? data.detail
            : Array.isArray(data.detail)
              ? data.detail.map((d) => d?.msg).filter(Boolean).join('; ')
              : '';
        setErrorMsg(
          parsedDetail || 'Authentication failed. Please check your credentials.'
        );
        return;
      }

      if (data.token) {
        try {
          window.localStorage.setItem('paroi_auth_token', data.token);
        } catch {
          // Ignore storage errors
        }
      }

      const companyFromServer = data.user?.company_name || businessName.trim() || undefined;
      const fallbackName = companyFromServer || cleanEmail.split('@')[0];
      const profile: ClerkUserProfile = {
        userId: data.user?.id || undefined,
        email: cleanEmail,
        phoneNumber: phoneNumber.trim() || undefined,
        firstName: firstName.trim() || fallbackName.split(/\s+/)[0] || 'Workspace',
        lastName: lastName.trim() || fallbackName.split(/\s+/).slice(1).join(' ') || 'Owner',
        referenceCode: referenceCode.trim().toUpperCase() || undefined,
        signedInAt: new Date().toISOString(),
      };
      writeStorage(PENDING_REF_CODE_KEY, '');
      writeStorage(PENDING_PHONE_KEY, '');

      try {
        window.localStorage.setItem('omnivoice_clerk_user', JSON.stringify(profile));
      } catch {
        // Ignore storage errors
      }

      onAuthenticated(profile, companyFromServer, data.user?.tenant_id);
    } catch {
      setErrorMsg('Network error connecting to authentication server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function renderOptionalReferenceSection() {
    return (
      <div className="rounded-xl border border-brand/30 bg-brand/5 p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gift className="h-4 w-4 text-brand shrink-0" />
            <div>
              <div className="text-xs font-semibold text-foreground">
                Optional Reference Code — 10-Min Free Premium Tier
              </div>
              <p className="text-[11px] text-muted-foreground">
                Have an approved reference code? Unlock the Premium Tier free for 10 minutes. Without an approved code, your workspace starts on the Free Tier.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Input
            type="text"
            placeholder="Optional reference code (e.g. OMNI-PREMIUM10)"
            value={referenceCode}
            onChange={(e) => {
              const val = e.target.value.toUpperCase();
              setReferenceCode(val);
              writeStorage(PENDING_REF_CODE_KEY, val);
              if (refCheckState.status !== 'idle') {
                setRefCheckState({ status: 'idle', message: '' });
              }
            }}
            className="h-8 text-xs font-mono uppercase"
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-8 shrink-0 text-xs"
            disabled={!referenceCode.trim() || refCheckState.status === 'checking'}
            onClick={() => void handleValidateReferenceCode()}
          >
            {refCheckState.status === 'checking' ? 'Checking...' : 'Verify'}
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Phone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <Input
            type="tel"
            placeholder="Phone number (optional backup, e.g. +1 555 010 9988)"
            value={phoneNumber}
            onChange={(e) => {
              setPhoneNumber(e.target.value);
              writeStorage(PENDING_PHONE_KEY, e.target.value);
            }}
            autoComplete="tel"
            className="h-8 text-xs"
          />
        </div>

        {refCheckState.message && (
          <div
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] ${
              refCheckState.status === 'valid'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                : refCheckState.status === 'invalid'
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/25'
                  : 'bg-muted text-muted-foreground'
            }`}
          >
            {refCheckState.status === 'valid' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : refCheckState.status === 'invalid' ? (
              <XCircle className="h-3.5 w-3.5 shrink-0" />
            ) : null}
            <span>{refCheckState.message}</span>
          </div>
        )}
      </div>
    );
  }

  function renderFallbackCard(notice?: string) {
    return (
      <div className="rounded-2xl border bg-card p-5 shadow-sm space-y-3">
        {notice && (
          <p className="text-xs text-muted-foreground text-center">{notice}</p>
        )}
        <form onSubmit={handleFallbackSubmit} className="space-y-3">
          {authTab === 'signup' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  required
                  placeholder="First name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  autoComplete="given-name"
                />
                <Input
                  required
                  placeholder="Last name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  autoComplete="family-name"
                />
              </div>
              <Input
                type="tel"
                placeholder="Phone number (e.g. +1 555 234 5678)"
                value={phoneNumber}
                onChange={(e) => {
                  setPhoneNumber(e.target.value);
                  writeStorage(PENDING_PHONE_KEY, e.target.value);
                }}
                autoComplete="tel"
              />
              <Input
                placeholder="Business / Workspace name (e.g. Apex MedSpa)"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                autoComplete="organization"
              />
              {renderOptionalReferenceSection()}
            </>
          )}
          <Input
            required
            type="email"
            placeholder="Work email (you@company.com)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
          <Input
            required
            type="password"
            minLength={6}
            placeholder="Password (min 6 characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
          />
          {errorMsg && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errorMsg}
            </div>
          )}
          <Button type="submit" className="w-full" disabled={submitting}>
            <span>
              {submitting
                ? authTab === 'signup'
                  ? 'Creating workspace...'
                  : 'Signing in...'
                : authTab === 'signup'
                  ? 'Create Workspace'
                  : 'Sign In & Open Workspace'}
            </span>
            <ArrowRight className="ml-1.5 h-4 w-4" />
          </Button>
        </form>
      </div>
    );
  }

  const isHydrating = !authLoaded || !isLoaded;

  function renderAuthShell(body: ReactNode) {
    return (
      <div className="min-h-dvh bg-background text-foreground flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-md space-y-5">
          <div className="grid grid-cols-2 rounded-xl border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => handleSwitchTab('signin')}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                authTab === 'signin'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('signup')}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                authTab === 'signup'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Create Account (Sign Up)
            </button>
          </div>

          {body}

          <div className="rounded-xl border border-dashed bg-muted/20 p-3 text-center space-y-2">
            <p className="text-xs text-muted-foreground">
              Want to preview the full multi-tenant demo with populated calls, agents, and analytics first?
            </p>
            <Button type="button" variant="outline" size="sm" onClick={onExploreSample}>
              <Sparkles className="mr-1.5 h-3.5 w-3.5 text-brand" />
              Explore Sample Workspace (No Login Required)
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const redirectTarget =
    typeof window !== 'undefined' && isWorkspacePath(window.location.pathname)
      ? window.location.pathname
      : '/workspace';

  return (
    <>
      <ClerkLoading>
        {clerkLoadTimedOut ? (
          renderAuthShell(
            renderFallbackCard(
              'Secure sign-in widget is taking longer than expected. You can continue with email & password below:'
            )
          )
        ) : (
          <WorkspaceLoader
            title={
              isAuthCallback
                ? 'Completing sign-in verification...'
                : 'Warming up your workspace...'
            }
            subtitle={
              isAuthCallback
                ? 'Verifying your session and preparing your workspace.'
                : 'Checking your session and loading OmniVoice.'
            }
          />
        )}
      </ClerkLoading>

      <ClerkLoaded>
        {isHydrating || isFullySignedIn ? (
          <WorkspaceLoader
            title={
              isFullySignedIn
                ? 'Opening your workspace...'
                : 'Warming up your workspace...'
            }
            subtitle={
              isFullySignedIn
                ? 'Syncing your organization and workspace settings.'
                : 'Checking your session and loading OmniVoice.'
            }
          />
        ) : useEmailPassword ? (
          renderAuthShell(
            <div className="space-y-3">
              {renderFallbackCard(
                'Sign in or create your workspace with email & password:'
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full text-xs text-muted-foreground"
                onClick={() => setUseEmailPassword(false)}
              >
                Back to Clerk Sign-In
              </Button>
            </div>
          )
        ) : (
          renderAuthShell(
            <div className="space-y-3">
              {isAuthCallback && (
                <div className="rounded-xl border bg-card px-4 py-3 text-center shadow-xs">
                  <div className="flex items-center justify-center gap-2 text-xs font-medium text-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
                    <span>Completing verification...</span>
                  </div>
                </div>
              )}
              {authTab === 'signup' && renderOptionalReferenceSection()}
              <div className="flex justify-center">
                {authTab === 'signin' ? (
                  <SignIn
                    routing="hash"
                    signUpUrl={`${redirectTarget}?auth=signup`}
                    forceRedirectUrl={redirectTarget}
                    fallbackRedirectUrl={redirectTarget}
                    signUpForceRedirectUrl={redirectTarget}
                    signUpFallbackRedirectUrl={redirectTarget}
                  />
                ) : (
                  <SignUp
                    routing="hash"
                    signInUrl={`${redirectTarget}?auth=signin`}
                    forceRedirectUrl={redirectTarget}
                    fallbackRedirectUrl={redirectTarget}
                    signInForceRedirectUrl={redirectTarget}
                    signInFallbackRedirectUrl={redirectTarget}
                  />
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full text-xs text-muted-foreground"
                onClick={() => setUseEmailPassword(true)}
              >
                Or continue with Email & Password
              </Button>
            </div>
          )
        )}
      </ClerkLoaded>

      <ClerkDegraded>
        {renderAuthShell(
          renderFallbackCard(
            'Authentication service is experiencing degraded connectivity. Sign in or create a workspace with email & password:'
          )
        )}
      </ClerkDegraded>

      <ClerkFailed>
        {renderAuthShell(renderFallbackCard())}
      </ClerkFailed>
    </>
  );
}
