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
  blobToDataUrl,
  defaultDiscoveryPreferences,
  ensureOwnProfileRow,
  mapRowToPrivateIdentity,
  mapRowToPublicProfile,
  mapSupabaseError,
  requireAuthenticatedOwnRow,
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
      const row = await ensureOwnProfileRow(supabase, session.user);
      return mapRowToPrivateIdentity(row, session.user);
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
      const row = await ensureOwnProfileRow(supabase, session.user);
      if (!row.onboarding_complete && row.account_status !== 'ACTIVE') {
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
      void ensureOwnProfileRow(client, session.user)
        .then((row) => listener(mapRowToPrivateIdentity(row, session.user)))
        .catch(() => listener(null));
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

    const row = await ensureOwnProfileRow(client, data.user);
    const identity = mapRowToPrivateIdentity(row, data.user);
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

    const row = await ensureOwnProfileRow(client, data.user);
    const identity = mapRowToPrivateIdentity(row, data.user);
    this.emit(identity);
    return identity;
  }

  async signInWithGoogle(): Promise<PrivateIdentityDTO> {
    const client = requireSupabase();
    const redirectTo =
      typeof window !== 'undefined' ? window.location.origin : undefined;

    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: redirectTo ? { redirectTo } : undefined,
    });

    if (error) {
      throw mapSupabaseError(error, DomainErrorCode.UNAUTHENTICATED);
    }

    const {
      data: { session },
    } = await client.auth.getSession();
    if (!session?.user) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Redirecting to Google sign-in...'
      );
    }

    const row = await ensureOwnProfileRow(client, session.user);
    const identity = mapRowToPrivateIdentity(row, session.user);
    this.emit(identity);
    return identity;
  }

  async getOnboardingDraft(): Promise<OnboardingDraftDTO | null> {
    if (!isSupabaseConfigured || !supabase) return null;
    try {
      const { user, row } = await requireAuthenticatedOwnRow(supabase);
      if (row.onboarding_draft) {
        return row.onboarding_draft;
      }
      if (typeof window !== 'undefined') {
        const raw = window.localStorage.getItem(`${LOCAL_DRAFT_PREFIX}${user.id}`);
        return raw ? (JSON.parse(raw) as OnboardingDraftDTO) : null;
      }
      return null;
    } catch {
      return null;
    }
  }

  async saveOnboardingDraft(draft: OnboardingDraftDTO): Promise<void> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);
    const normalizedDraft: OnboardingDraftDTO = {
      ...draft,
      uid: user.id,
      updatedAtIso: new Date().toISOString(),
    };

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `${LOCAL_DRAFT_PREFIX}${user.id}`,
          JSON.stringify(normalizedDraft)
        );
      } catch {
        // Ignore localStorage quota error
      }
    }

    const { error } = await client
      .from('profiles')
      .update({
        onboarding_draft: normalizedDraft,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }
  }

  async clearOnboardingDraft(): Promise<void> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(`${LOCAL_DRAFT_PREFIX}${user.id}`);
    }

    await client
      .from('profiles')
      .update({ onboarding_draft: null, updated_at: new Date().toISOString() })
      .eq('id', user.id);
  }

  async completeAgeAndConsents(
    input: AgeAndConsentInput
  ): Promise<PrivateIdentityDTO> {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);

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
      : row.display_name?.trim() || 'New Member';
    const gender = input.gender ?? row.gender ?? 'NON_BINARY';
    const genderCustom =
      gender === 'CUSTOM'
        ? input.genderCustom?.trim() || row.gender_custom || undefined
        : undefined;
    const interestedIn = input.interestedIn ?? row.interested_in ?? 'EVERYONE';
    const location = input.location?.trim() || row.location || input.city || 'Dhaka';
    const city = input.city ?? resolveBangladeshCity(location);
    const bio =
      input.bio !== undefined ? validateBio(input.bio) : row.bio ?? '';
    const interests = sanitizeInterestsList(
      input.interests ?? row.interests ?? []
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
      ...(row.consent_timestamps ?? {}),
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

    const existingGallery = Array.isArray(row.gallery_photos)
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
        ...(row.discovery_preferences ?? {}),
        interestedIn,
        cities: [city],
      },
      city,
      interestedIn
    );

    const updatePayload = {
      email: row.email ?? user.email ?? null,
      date_of_birth: input.dateOfBirthIso,
      account_status: 'ACTIVE',
      is_18_plus_verified: true,
      onboarding_complete: true,
      consents,
      consent_timestamps: consentTimestamps,
      display_name: displayName,
      age: computedAge,
      gender,
      gender_custom: genderCustom ?? null,
      interested_in: interestedIn,
      intention: input.intention ?? row.intention ?? null,
      city,
      location,
      bio,
      interests,
      avatar_url: avatarDataUrl ?? row.avatar_url ?? null,
      cover_photo_url: coverDataUrl ?? row.cover_photo_url ?? null,
      gallery_photos: resolvedGallery,
      discovery_preferences: nextPrefs,
      onboarding_draft: null,
      updated_at: now,
    };

    const { data: updatedRow, error } = await client
      .from('profiles')
      .update(updatePayload)
      .eq('id', user.id)
      .select()
      .single();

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
