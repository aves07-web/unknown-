import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  DeviceSessionDTO,
  OnboardingDraftDTO,
  PrivateIdentityDTO,
  PublicProfileDTO,
} from '../../domain';
import { AgeAndConsentInput, getAuthRepository } from '../../repositories';

export type AuthGateStatus =
  | 'LOADING'
  | 'UNAUTHENTICATED'
  | 'ONBOARDING_INCOMPLETE'
  | 'AUTHENTICATED';

export type OnboardingSubmissionInput = Omit<
  AgeAndConsentInput,
  'consentVersion'
> & {
  consentVersion?: string;
};

interface AuthContextValue {
  gateStatus: AuthGateStatus;
  identity: PrivateIdentityDTO | null;
  publicProfile: PublicProfileDTO | null;
  activeSessions: DeviceSessionDTO[];
  signInWithEmail: (email: string, password: string) => Promise<void>;
  createAccountWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  getOnboardingDraft: () => Promise<OnboardingDraftDTO | null>;
  saveOnboardingDraft: (draft: OnboardingDraftDTO) => Promise<void>;
  completeAgeAndConsents: (input: OnboardingSubmissionInput) => Promise<void>;
  refreshSessions: () => Promise<void>;
  signOut: () => Promise<void>;
  signOutAllDevices: () => Promise<void>;
  clearDeletedSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const repo = useMemo(() => getAuthRepository(), []);
  const [loading, setLoading] = useState(true);
  const [identity, setIdentity] = useState<PrivateIdentityDTO | null>(null);
  const [publicProfile, setPublicProfile] = useState<PublicProfileDTO | null>(
    null
  );
  const [activeSessions, setActiveSessions] = useState<DeviceSessionDTO[]>([]);

  const syncDerivedSnapshots = useCallback(
    async (nextIdentity: PrivateIdentityDTO | null) => {
      if (!nextIdentity) {
        setPublicProfile(null);
        setActiveSessions([]);
        return;
      }
      const [pub, sessions] = await Promise.all([
        repo.getOwnPublicProfileSnapshot(),
        repo.listActiveSessions(),
      ]);
      setPublicProfile(pub);
      setActiveSessions(sessions);
    },
    [repo]
  );

  useEffect(() => {
    let active = true;
    void repo.getCurrentIdentity().then(async (current) => {
      if (!active) return;
      setIdentity(current);
      await syncDerivedSnapshots(current);
      if (active) setLoading(false);
    });

    const unsub = repo.onAuthStateChanged((nextIdentity) => {
      setIdentity(nextIdentity);
      void syncDerivedSnapshots(nextIdentity);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [repo, syncDerivedSnapshots]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const next = await repo.signInWithEmail({ email, password });
      setIdentity(next);
      await syncDerivedSnapshots(next);
    },
    [repo, syncDerivedSnapshots]
  );

  const createAccountWithEmail = useCallback(
    async (email: string, password: string) => {
      const next = await repo.createAccountWithEmail({ email, password });
      setIdentity(next);
      await syncDerivedSnapshots(next);
    },
    [repo, syncDerivedSnapshots]
  );

  const signInWithGoogle = useCallback(async () => {
    const next = await repo.signInWithGoogle();
    if (next) {
      setIdentity(next);
      await syncDerivedSnapshots(next);
    }
  }, [repo, syncDerivedSnapshots]);

  const getOnboardingDraft = useCallback(async () => {
    return repo.getOnboardingDraft();
  }, [repo]);

  const saveOnboardingDraft = useCallback(
    async (draft: OnboardingDraftDTO) => {
      await repo.saveOnboardingDraft(draft);
    },
    [repo]
  );

  const completeAgeAndConsents = useCallback(
    async (input: OnboardingSubmissionInput) => {
      const next = await repo.completeAgeAndConsents({
        ...input,
        consentVersion: input.consentVersion ?? '2026.1',
      });
      setIdentity(next);
      await syncDerivedSnapshots(next);
    },
    [repo, syncDerivedSnapshots]
  );

  const refreshSessions = useCallback(async () => {
    const sessions = await repo.listActiveSessions();
    setActiveSessions(sessions);
  }, [repo]);

  const signOut = useCallback(async () => {
    await repo.signOut();
    setIdentity(null);
    setPublicProfile(null);
    setActiveSessions([]);
  }, [repo]);

  const signOutAllDevices = useCallback(async () => {
    await repo.signOutAllDevices();
    setIdentity(null);
    setPublicProfile(null);
    setActiveSessions([]);
  }, [repo]);

  const clearDeletedSession = useCallback(async () => {
    try {
      await repo.signOut();
    } catch {
      // Backend deletion may have already invalidated the bearer token
    } finally {
      setIdentity(null);
      setPublicProfile(null);
      setActiveSessions([]);
    }
  }, [repo]);

  const isOnboardingComplete =
    identity?.onboardingComplete === true ||
    (identity?.onboardingComplete === undefined &&
      identity?.onboardingCompleted === true);

  const gateStatus: AuthGateStatus = loading
    ? 'LOADING'
    : !identity
      ? 'UNAUTHENTICATED'
      : !isOnboardingComplete || identity.accountStatus === 'PENDING_AGE_CONSENT'
        ? 'ONBOARDING_INCOMPLETE'
        : 'AUTHENTICATED';

  const value = useMemo<AuthContextValue>(
    () => ({
      gateStatus,
      identity,
      publicProfile,
      activeSessions,
      signInWithEmail,
      createAccountWithEmail,
      signInWithGoogle,
      getOnboardingDraft,
      saveOnboardingDraft,
      completeAgeAndConsents,
      refreshSessions,
      signOut,
      signOutAllDevices,
      clearDeletedSession,
    }),
    [
      gateStatus,
      identity,
      publicProfile,
      activeSessions,
      signInWithEmail,
      createAccountWithEmail,
      signInWithGoogle,
      getOnboardingDraft,
      saveOnboardingDraft,
      completeAgeAndConsents,
      refreshSessions,
      signOut,
      signOutAllDevices,
      clearDeletedSession,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
