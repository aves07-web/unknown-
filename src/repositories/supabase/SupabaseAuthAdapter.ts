import {
  assertAtLeast18,
  ConsentRecord,
  ConsentType,
  DeviceSessionDTO,
  DomainError,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  MAX_PHOTOS_PER_PROFILE,
  OnboardingDraftDTO,
  PrivateIdentityDTO,
  ProfilePhotoDTO,
  PublicProfileDTO,
  resolveBangladeshCity,
  sanitizeInterestsList,
  validateBio,
  validateEmail,
  validatePassword,
  validatePseudonym,
} from '../../domain';
import { isSupabaseConfigured, requireSupabase, supabase } from '../../lib/supabase';
import {
  AgeAndConsentInput,
  AuthRepository,
  EmailPasswordInput,
  UnsubscribeFn,
} from '../contracts';
import {
  OWN_PROFILE_COLUMNS,
  SupabaseProfileRow,
  blobToDataUrl,
  defaultAnonymousPreferences,
  defaultDiscoveryPreferences,
  defaultPrivacySettings,
  fetchOwnProfileRow,
  generatePublicProfileId,
  mapAuthUserToPendingIdentity,
  mapRowToPrivateIdentity,
  mapRowToPublicProfile,
  mapSupabaseError,
} from './supabaseHelpers';

const REQUIRED_CONSENTS: ConsentType[] = [
  'TERMS',
  'PRIVACY_POLICY',
  'COMMUNITY_STANDARDS_18_PLUS',
];

const LOCAL_DRAFT_PREFIX = 'alap_supabase_onboarding_draft_';

export class SupabaseAuthAdapter implements AuthRepository {
  private listeners = new Set<(identity: PrivateIdentityDTO | null) => void>();

  private emit(identity: PrivateIdentityDTO | null): void {
    for (const listener of this.listeners) {
      listener(identity);
    }
  }

  private async resolveIdentityFromSessionUser(
    user: NonNullable<
      Awaited<ReturnType<NonNullable<typeof supabase>['auth']['getSession']>>['data']['session']
    >['user']
  ): Promise<PrivateIdentityDTO> {
    const client = requireSupabase();
    const row = await fetchOwnProfileRow(client, user);
    return row
      ? mapRowToPrivateIdentity(row, user)
      : mapAuthUserToPendingIdentity(user);
  }

  async getCurrentIdentity(): Promise<PrivateIdentityDTO | null> {
    if (!isSupabaseConfigured || !supabase) {
      return null;
    }
    try {
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();
      if (error || !session?.user) {
        return null;
      }
      return await this.resolveIdentityFromSessionUser(session.user);
    } catch {
      return null;
    }
  }

  async getOwnPublicProfileSnapshot(): Promise<PublicProfileDTO | null> {
    if (!isSupabaseConfigured || !supabase) {
      return null;
    }
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) return null;
      const row = await fetchOwnProfileRow(supabase, session.user);
      if (!row || (!row.onboarding_complete && row.account_status !== 'ACTIVE')) {
        return null;
      }
      return mapRowToPublicProfile(row, { viewerIsOwner: true });
    } catch {
      return null;
    }
  }

  onAuthStateChanged(
    listener: (identity: PrivateIdentityDTO | null) => void
  ): UnsubscribeFn {
    this.listeners.add(listener);
    if (!isSupabaseConfigured || !supabase) {
      return () => {
        this.listeners.delete(listener);
      };
    }

    const client = supabase;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        listener(null);
        return;
      }
      void fetchOwnProfileRow(client, session.user)
        .then((row) =>
          listener(
            row
              ? mapRowToPrivateIdentity(row, session.user)
              : mapAuthUserToPendingIdentity(session.user)
          )
        )
        .catch(() => listener(mapAuthUserToPendingIdentity(session.user)));
    });

    return () => {
      this.listeners.delete(listener);
      subscription.unsubscribe();
    };
  }

  async signInWithEmail(
    input: EmailPasswordInput
  ): Promise<PrivateIdentityDTO> {
    const client = requireSupabase();
    const email = validateEmail(input.email);
    if (input.password.length === 0) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Please enter your password.',
        { field: 'password' }
      );
    }

    const { data, error } = await client.auth.signInWithPassword({
      email,
      password: input.password,
    });
    if (error || !data.user) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Invalid email or password.'
      );
    }

    const identity = await this.resolveIdentityFromSessionUser(data.user);
    this.emit(identity);
    return identity;
  }

  async createAccountWithEmail(
    input: EmailPasswordInput
  ): Promise<PrivateIdentityDTO> {
    const client = requireSupabase();
    const email = validateEmail(input.email);
    const password = validatePassword(input.password);

    const { data, error } = await client.auth.signUp({
      email,
      password,
    });

    if (error) {
      throw mapSupabaseError(error, DomainErrorCode.VALIDATION_ERROR);
    }
    if (!data.user) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Unable to create account with these details.'
      );
    }
    if (!data.session) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Please check your email inbox to confirm your account, then sign in.'
      );
    }

    const identity = await this.resolveIdentityFromSessionUser(data.user);
    this.emit(identity);
    return identity;
  }

  async signInWithGoogle(): Promise<PrivateIdentityDTO | null> {
    if (import.meta.env.VITE_API_PROVIDER !== 'supabase') {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'Supabase Google sign-in is only enabled when VITE_API_PROVIDER is set to supabase.'
      );
    }

    const client = requireSupabase();
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });

    if (error) {
      throw mapSupabaseError(error, DomainErrorCode.UNAUTHENTICATED);
    }

    const {
      data: { session },
    } = await client.auth.getSession();
    if (!session?.user) {
      // Browser OAuth redirect is in progress; auth state updates on return.
      return null;
    }

    const identity = await this.resolveIdentityFromSessionUser(session.user);
    this.emit(identity);
    return identity;
  }

  async getOnboardingDraft(): Promise<OnboardingDraftDTO | null> {
    if (!isSupabaseConfigured || !supabase) return null;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) return null;

      const row = await fetchOwnProfileRow(supabase, session.user);
      if (row?.onboarding_draft) {
        return row.onboarding_draft;
      }
      if (typeof window !== 'undefined') {
        const raw = window.localStorage.getItem(
          `${LOCAL_DRAFT_PREFIX}${session.user.id}`
        );
        if (raw) {
          return JSON.parse(raw) as OnboardingDraftDTO;
        }
      }

      const meta = session.user.user_metadata as
        | { full_name?: unknown; name?: unknown }
        | undefined;
      const rawName =
        typeof meta?.full_name === 'string'
          ? meta.full_name
          : typeof meta?.name === 'string'
            ? meta.name
            : '';
      const suggestedName = rawName.trim().slice(0, 24);
      if (suggestedName.length >= 2) {
        return {
          uid: session.user.id,
          step: 1,
          displayName: suggestedName,
          dob: '',
          termsAccepted: false,
          privacyAccepted: false,
          standardsAccepted: false,
          gender: 'WOMAN',
          genderCustom: '',
          interestedIn: 'EVERYONE',
          location: 'Dhaka',
          intention: 'SERIOUS',
          bio: '',
          interests: [],
          avatarPhoto: null,
          coverPhoto: null,
          galleryPhotos: [],
          updatedAtIso: new Date().toISOString(),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  async saveOnboardingDraft(draft: OnboardingDraftDTO): Promise<void> {
    const client = requireSupabase();
    const {
      data: { session },
    } = await client.auth.getSession();
    if (!session?.user) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Please sign in to continue.'
      );
    }

    const normalizedDraft: OnboardingDraftDTO = {
      ...draft,
      uid: session.user.id,
      updatedAtIso: new Date().toISOString(),
    };

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `${LOCAL_DRAFT_PREFIX}${session.user.id}`,
          JSON.stringify(normalizedDraft)
        );
      } catch {
        // Ignore localStorage quota error
      }
    }

    const existingRow = await fetchOwnProfileRow(client, session.user);
    if (existingRow) {
      const { error } = await client
        .from('profiles')
        .update({
          onboarding_draft: normalizedDraft,
          updated_at: new Date().toISOString(),
        })
        .eq('id', session.user.id);

      if (error) {
        throw mapSupabaseError(error);
      }
    }
  }

  async clearOnboardingDraft(): Promise<void> {
    const client = requireSupabase();
    const {
      data: { session },
    } = await client.auth.getSession();
    if (!session?.user) return;

    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(`${LOCAL_DRAFT_PREFIX}${session.user.id}`);
    }

    const existingRow = await fetchOwnProfileRow(client, session.user);
    if (existingRow) {
      await client
        .from('profiles')
        .update({ onboarding_draft: null, updated_at: new Date().toISOString() })
        .eq('id', session.user.id);
    }
  }

  async completeAgeAndConsents(
    input: AgeAndConsentInput
  ): Promise<PrivateIdentityDTO> {
    const client = requireSupabase();
    const {
      data: { session },
      error: sessionError,
    } = await client.auth.getSession();
    if (sessionError || !session?.user) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Please sign in to continue.'
      );
    }

    const user = session.user;
    const row = await fetchOwnProfileRow(client, user);

    const computedAge = assertAtLeast18(input.dateOfBirthIso);

    for (const req of REQUIRED_CONSENTS) {
      if (!input.acceptedConsents.includes(req)) {
        throw new DomainError(
          DomainErrorCode.CONSENT_REQUIRED,
          'All required 18+ and privacy consents must be accepted.',
          { field: 'consents' }
        );
      }
    }

    if (
      input.profilePhotoBlob &&
      input.profilePhotoBlob.size >= MAX_COMPRESSED_PHOTO_BYTES
    ) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Profile photo must be strictly under 500 KB.',
        { field: 'photo' }
      );
    }

    if (
      input.coverPhotoBlob &&
      input.coverPhotoBlob.size >= MAX_COMPRESSED_PHOTO_BYTES
    ) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Cover photo must be strictly under 500 KB.',
        { field: 'photo' }
      );
    }

    const galleryInputBlobs = (input.galleryPhotoBlobs ?? []).slice(
      0,
      MAX_PHOTOS_PER_PROFILE
    );
    for (const item of galleryInputBlobs) {
      if (item.blob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
        throw new DomainError(
          DomainErrorCode.VALIDATION_ERROR,
          'Each gallery photo must be strictly under 500 KB.',
          { field: 'photo' }
        );
      }
    }

    const displayName = input.displayName?.trim()
      ? validatePseudonym(input.displayName)
      : row?.display_name?.trim() || 'New Member';
    const gender = input.gender ?? row?.gender ?? 'WOMAN';
    const genderCustom =
      gender === 'CUSTOM'
        ? input.genderCustom?.trim() || row?.gender_custom || undefined
        : undefined;
    const interestedIn = input.interestedIn ?? row?.interested_in ?? 'EVERYONE';
    const location = input.location?.trim() || row?.location || input.city || 'Dhaka';
    const city = input.city ?? resolveBangladeshCity(location);
    const bio =
      input.bio !== undefined ? validateBio(input.bio) : row?.bio ?? '';
    const interests = sanitizeInterestsList(
      input.interests ?? row?.interests ?? []
    );

    const [avatarDataUrl, coverDataUrl, galleryDataUrls] = await Promise.all([
      input.profilePhotoBlob
        ? blobToDataUrl(input.profilePhotoBlob)
        : Promise.resolve(undefined),
      input.coverPhotoBlob
        ? blobToDataUrl(input.coverPhotoBlob)
        : Promise.resolve(undefined),
      Promise.all(galleryInputBlobs.map((item) => blobToDataUrl(item.blob))),
    ]);

    const now = new Date().toISOString();
    const consentTimestamps: Partial<Record<ConsentType, string>> = {
      ...(row?.consent_timestamps ?? {}),
    };
    const consents: ConsentRecord[] = [];
    for (const type of input.acceptedConsents) {
      consentTimestamps[type] = now;
      consents.push({
        type,
        version: input.consentVersion,
        acceptedAtIso: now,
      });
    }

    const existingGallery = Array.isArray(row?.gallery_photos)
      ? row.gallery_photos
      : [];
    const newGallery: ProfilePhotoDTO[] = galleryDataUrls.map((url, idx) => ({
      photoId: `ph_${Date.now().toString(36)}_${idx}`,
      url,
      orderIndex: idx,
      moderationStatus: 'APPROVED',
      uploadedAtIso: now,
    }));
    const resolvedGallery =
      newGallery.length > 0 ? newGallery : existingGallery;

    const nextPrefs = defaultDiscoveryPreferences(
      {
        ...(row?.discovery_preferences ?? {}),
        interestedIn,
        cities: [city],
      },
      city,
      interestedIn
    );

    const upsertPayload = {
      id: user.id,
      public_profile_id: row?.public_profile_id ?? generatePublicProfileId(),
      email: row?.email ?? user.email ?? null,
      phone: row?.phone ?? user.phone ?? null,
      role: row?.role ?? 'USER',
      date_of_birth: input.dateOfBirthIso,
      account_status: 'ACTIVE',
      is_18_plus_verified: true,
      onboarding_complete: true,
      consents,
      consent_timestamps: consentTimestamps,
      privacy_settings: row?.privacy_settings ?? defaultPrivacySettings(),
      discovery_preferences: nextPrefs,
      anonymous_preferences:
        row?.anonymous_preferences ??
        defaultAnonymousPreferences(undefined, interestedIn),
      display_name: displayName,
      age: computedAge,
      gender,
      gender_custom: genderCustom ?? null,
      interested_in: interestedIn,
      intention: input.intention ?? row?.intention ?? null,
      city,
      location,
      bio,
      interests,
      avatar_url: avatarDataUrl ?? row?.avatar_url ?? null,
      cover_photo_url: coverDataUrl ?? row?.cover_photo_url ?? null,
      gallery_photos: resolvedGallery,
      onboarding_draft: null,
      created_at: row?.created_at ?? now,
      updated_at: now,
    };

    const { data: updatedRow, error } = await client
      .from('profiles')
      .upsert(upsertPayload, { onConflict: 'id' })
      .select(OWN_PROFILE_COLUMNS)
      .single<SupabaseProfileRow>();

    if (error || !updatedRow) {
      throw mapSupabaseError(
        error ?? new Error('Unable to save profile onboarding details.')
      );
    }

    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(`${LOCAL_DRAFT_PREFIX}${user.id}`);
    }

    const updatedIdentity = mapRowToPrivateIdentity(updatedRow, user);
    this.emit(updatedIdentity);
    return updatedIdentity;
  }

  async listActiveSessions(): Promise<DeviceSessionDTO[]> {
    const identity = await this.getCurrentIdentity();
    return identity ? identity.activeSessions : [];
  }

  async signOut(): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut({ scope: 'local' });
    }
    this.emit(null);
  }

  async signOutAllDevices(): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut({ scope: 'global' });
    }
    this.emit(null);
  }
}
