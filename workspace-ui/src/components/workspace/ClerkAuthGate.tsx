import { FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ClerkGlobal,
  ensureClerkLoaded,
  extractClerkProfile,
} from '../../lib/clerkAuth';
import { ClerkUserProfile } from '../../types/workspace';

interface ClerkAuthGateProps {
  onAuthenticated: (profile: ClerkUserProfile) => void;
  onExploreSample: () => void;
}

export function ClerkAuthGate({
  onAuthenticated,
  onExploreSample,
}: ClerkAuthGateProps) {
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [clerkInstance, setClerkInstance] = useState<ClerkGlobal | null>(null);
  const [clerkFailed, setClerkFailed] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    ensureClerkLoaded().then((clerk) => {
      if (!active) return;
      if (!clerk) {
        setClerkFailed(true);
        return;
      }
      setClerkInstance(clerk);

      const existing = extractClerkProfile(clerk);
      if (existing) {
        onAuthenticated(existing);
        return;
      }

      if (typeof clerk.addListener === 'function') {
        unsubscribe = clerk.addListener((res) => {
          const prof = extractClerkProfile(res);
          if (prof) onAuthenticated(prof);
        });
      }
    });

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [onAuthenticated]);

  useEffect(() => {
    const node = mountRef.current;
    if (!clerkInstance || !node) return;
    node.innerHTML = '';

    try {
      if (authTab === 'signin' && typeof clerkInstance.mountSignIn === 'function') {
        clerkInstance.mountSignIn(node, {
          afterSignInUrl: '/workspace.html',
          afterSignUpUrl: '/workspace.html',
        });
      } else if (authTab === 'signup' && typeof clerkInstance.mountSignUp === 'function') {
        clerkInstance.mountSignUp(node, {
          afterSignInUrl: '/workspace.html',
          afterSignUpUrl: '/workspace.html',
        });
      } else {
        setClerkFailed(true);
      }
    } catch {
      setClerkFailed(true);
    }

    return () => {
      try {
        if (authTab === 'signin' && typeof clerkInstance.unmountSignIn === 'function') {
          clerkInstance.unmountSignIn(node);
        } else if (authTab === 'signup' && typeof clerkInstance.unmountSignUp === 'function') {
          clerkInstance.unmountSignUp(node);
        }
      } catch {
        // Ignore unmount cleanup errors
      }
    };
  }, [authTab, clerkInstance]);

  function handleFallbackSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim().includes('@')) return;
    const profile: ClerkUserProfile = {
      email: email.trim(),
      firstName: firstName.trim() || 'Business',
      lastName: lastName.trim() || 'Owner',
      signedInAt: new Date().toISOString(),
    };
    try {
      window.localStorage.setItem('omnivoice_clerk_user', JSON.stringify(profile));
    } catch {
      // Ignore storage errors
    }
    onAuthenticated(profile);
  }

  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <Badge variant="outline" className="gap-1.5 px-3 py-1">
            <ShieldCheck className="h-3.5 w-3.5 text-brand" />
            Clerk Production Auth · OmniVoice.chat
          </Badge>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {authTab === 'signin' ? 'Sign in to your workspace' : 'Create your business workspace'}
          </h1>
          <p className="text-sm text-muted-foreground">
            Get a clean, live operations dashboard—create AI agents, connect channels, and invite teammates.
          </p>
        </div>

        <div className="flex rounded-xl border bg-muted/40 p-1">
          <button
            type="button"
            onClick={() => setAuthTab('signin')}
            className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
              authTab === 'signin'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => setAuthTab('signup')}
            className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
              authTab === 'signup'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Sign up free
          </button>
        </div>

        {!clerkFailed ? (
          <div className="flex justify-center">
            <div ref={mountRef} className="w-full flex justify-center min-h-[320px]" />
          </div>
        ) : (
          <form
            onSubmit={handleFallbackSubmit}
            className="rounded-2xl border bg-card p-6 shadow-xs space-y-3"
          >
            <div className="grid grid-cols-2 gap-2">
              <Input
                placeholder="First name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required={authTab === 'signup'}
              />
              <Input
                placeholder="Last name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                required={authTab === 'signup'}
              />
            </div>
            <Input
              type="email"
              placeholder="Work email (e.g. owner@salon.com)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Button type="submit" className="w-full gap-1.5">
              <span>{authTab === 'signin' ? 'Continue to Workspace' : 'Create Free Workspace'}</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
        )}

        <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
          <a href="/" className="hover:text-foreground">
            ← Back to OmniVoice.chat
          </a>
          <button
            type="button"
            onClick={onExploreSample}
            className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Explore Sample Workspace
          </button>
        </div>
      </div>
    </div>
  );
}
