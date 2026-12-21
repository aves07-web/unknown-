import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  AnonymousQueuePreferencesDTO,
  AppLocale,
  BangladeshCity,
  ConsentRecord,
  ConsentType,
  DeviceSessionDTO,
  DiscoveryPreferencesDTO,
  DomainError,
  DomainErrorCode,
  GenderIdentity,
  InterestPreference,
  MAX_PHOTOS_PER_PROFILE,
  OnboardingDraftDTO,
  PrivacySettingsDTO,
  PrivateIdentityDTO,
  ProfilePhotoDTO,
  ProfilePromptDTO,
  PublicProfileDTO,
  RelationshipIntention,
  UserRole,
  resolveBangladeshCity,
} from '../../domain';

export const PUBLIC_PROFILE_COLUMNS = [
  'id',
  'public_profile_id',
  'display_name',
  'age',
  'gender',
  'gender_custom',
  'interested_in',
  'intention',
  'city',
  'location',
  'area',
  'bio',
  'interests',
  'prompts',
  'languages',
  'cover_photo_url',
  'avatar_url',
  'gallery_photos',
  'privacy_settings',
  'is_18_plus_verified',
  'account_status',
  'onboarding_complete',
  'moderation_warnings',
  'moderation_photos_hidden',
  'moderation_suspended',
  'updated_at',
].join(', ');

export const PUBLIC_PROFILE_WITH_BLOCKS_COLUMNS = `${PUBLIC_PROFILE_COLUMNS}, blocked_profile_ids`;

export const OWN_PROFILE_COLUMNS = [
  PUBLIC_PROFILE_COLUMNS,
  'email',
  'phone',
  'date_of_birth',
  'role',
  'consents',
  'consent_timestamps',
  'discovery_preferences',
  'anonymous_preferences',
  'blocked_profile_ids',
  'onboarding_draft',
  'created_at',
].join(', ');

export interface SupabaseProfileRow {
  id: string;
  public_profile_id: string | null;
  email?: string | null;
  phone?: string | null;
  date_of_birth?: string | null;
  role?: UserRole | null;
  account_status?: string | null;
  is_18_plus_verified?: boolean | null;
  onboarding_complete?: boolean | null;
  consents?: ConsentRecord[] | null;
  consent_timestamps?: Partial<Record<ConsentType, string>> | null;
  privacy_settings?: Partial<PrivacySettingsDTO> | null;
  discovery_preferences?: Partial<DiscoveryPreferencesDTO> | null;
  anonymous_preferences?: Partial<AnonymousQueuePreferencesDTO> | null;
  blocked_profile_ids?: string[] | null;
  onboarding_draft?: OnboardingDraftDTO | null;
  display_name?: string | null;
  age?: number | null;
  gender?: GenderIdentity | null;
  gender_custom?: string | null;
  interested_in?: InterestPreference | null;
  intention?: RelationshipIntention | null;
  city?: BangladeshCity | null;
  location?: string | null;
  area?: string | null;
  bio?: string | null;
  interests?: string[] | null;
  prompts?: ProfilePromptDTO[] | null;
  languages?: AppLocale[] | null;
  cover_photo_url?: string | null;
  avatar_url?: string | null;
  gallery_photos?: ProfilePhotoDTO[] | null;
  moderation_warnings?: number | null;
  moderation_photos_hidden?: boolean | null;
  moderation_suspended?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidString(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

export function generatePublicProfileId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `pub_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `pub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') {
    return 'Web Browser';
  }
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Mobile Browser · Android';
  if (/iPhone|iPad/i.test(ua)) return 'Mobile Browser · iOS';
  if (/Mac/i.test(ua)) return 'Desktop Browser · macOS';
  if (/Windows/i.test(ua)) return 'Desktop Browser · Windows';
  return 'Desktop Browser · Web';
}

export function defaultPrivacySettings(
  overrides?: Partial<PrivacySettingsDTO> | null
): PrivacySettingsDTO {
  let locale: AppLocale = 'en';
  try {
    if (
      typeof window !== 'undefined' &&
      window.localStorage.getItem('unknown_locale') === 'bn'
    ) {
      locale = 'bn';
    }
  } catch {
    // Ignore storage read failure
  }
  return {
    discoveryVisible: overrides?.discoveryVisible ?? true,
    photoVisibility: overrides?.photoVisibility ?? 'PUBLIC',
    blurPhotosUntilMatched: overrides?.blurPhotosUntilMatched ?? false,
    anonymousQueueEnabled: overrides?.anonymousQueueEnabled ?? true,
    showCityArea: overrides?.showCityArea ?? true,
    readReceiptsEnabled: overrides?.readReceiptsEnabled ?? true,
    preferredLocale: overrides?.preferredLocale ?? locale,
  };
}

export function defaultDiscoveryPreferences(
  overrides?: Partial<DiscoveryPreferencesDTO> | null,
  fallbackCity: BangladeshCity = 'Dhaka',
  fallbackInterestedIn: InterestPreference = 'EVERYONE'
): DiscoveryPreferencesDTO {
  return {
    minAge: overrides?.minAge ?? 18,
    maxAge: overrides?.maxAge ?? 35,
    interestedIn: overrides?.interestedIn ?? fallbackInterestedIn,
    cities:
      overrides?.cities && overrides.cities.length > 0
        ? overrides.cities
        : [fallbackCity],
    anonymousQueueEnabled: overrides?.anonymousQueueEnabled ?? true,
    intentionFilter: overrides?.intentionFilter ?? 'ALL',
  };
}

export function defaultAnonymousPreferences(
  overrides?: Partial<AnonymousQueuePreferencesDTO> | null,
  fallbackInterestedIn: InterestPreference = 'EVERYONE'
): AnonymousQueuePreferencesDTO {
  return {
    interestedIn: overrides?.interestedIn ?? fallbackInterestedIn,
    minAge: overrides?.minAge ?? 18,
    maxAge: overrides?.maxAge ?? 35,
    language: overrides?.language ?? 'both',
  };
}

export function buildCurrentDeviceSession(
  createdAtIso?: string | null
): DeviceSessionDTO {
  const now = new Date().toISOString();
  return {
    sessionId: 'supabase_current_session',
    deviceLabel: detectDeviceLabel(),
    platform: 'WEB',
    createdAtIso: createdAtIso ?? now,
    lastActiveAtIso: now,
    isCurrent: true,
  };
}

export function mapRowToPrivateIdentity(
  row: SupabaseProfileRow,
  user?: User | null
): PrivateIdentityDTO {
  const nowIso = new Date().toISOString();
  const onboardingComplete = Boolean(row.onboarding_complete);
  const accountStatus =
    row.account_status === 'ACTIVE' ||
    row.account_status === 'SUSPENDED' ||
    row.account_status === 'DELETION_REQUESTED' ||
    row.account_status === 'PENDING_AGE_CONSENT'
      ? row.account_status
      : onboardingComplete
        ? 'ACTIVE'
        : 'PENDING_AGE_CONSENT';

  return {
    uid: row.id,
    role: row.role ?? 'USER',
    publicProfileId: row.public_profile_id ?? row.id,
    email: row.email ?? user?.email ?? null,
    phone: row.phone ?? user?.phone ?? null,
    dateOfBirth: row.date_of_birth ?? null,
    birthdate: row.date_of_birth ?? null,
    accountStatus,
    is18PlusVerified: Boolean(row.is_18_plus_verified),
    onboardingCompleted: onboardingComplete,
    onboardingComplete,
    consentTimestamps: row.consent_timestamps ?? {},
    consents: Array.isArray(row.consents) ? row.consents : [],
    ageAssurance: {
      tier: 'SELF_DECLARED_DOB',
      verified18Plus: Boolean(row.is_18_plus_verified),
      requiresStrongerAssuranceBeforeStoreLaunch: true,
      storeComplianceNote:
        'Play Age Signals / App Store age-range assurance hook required before public launch.',
    },
    activeSessions: [buildCurrentDeviceSession(row.created_at ?? nowIso)],
    sessionEpoch: 1,
    privacySettings: defaultPrivacySettings(row.privacy_settings),
    createdAt: row.created_at ?? nowIso,
    updatedAt: row.updated_at ?? nowIso,
  };
}

export function mapAuthUserToPendingIdentity(user: User): PrivateIdentityDTO {
  const nowIso = new Date().toISOString();
  return {
    uid: user.id,
    role: 'USER',
    publicProfileId: null,
    email: user.email ?? null,
    phone: user.phone ?? null,
    dateOfBirth: null,
    birthdate: null,
    accountStatus: 'PENDING_AGE_CONSENT',
    is18PlusVerified: false,
    onboardingCompleted: false,
    onboardingComplete: false,
    consentTimestamps: {},
    consents: [],
    ageAssurance: {
      tier: 'SELF_DECLARED_DOB',
      verified18Plus: false,
      requiresStrongerAssuranceBeforeStoreLaunch: true,
      storeComplianceNote:
        'Play Age Signals / App Store age-range assurance hook required before public launch.',
    },
    activeSessions: [buildCurrentDeviceSession(user.created_at ?? nowIso)],
    sessionEpoch: 1,
    privacySettings: defaultPrivacySettings(),
    createdAt: user.created_at ?? nowIso,
    updatedAt: nowIso,
  };
}

export function mapRowToPublicProfile(
  row: SupabaseProfileRow,
  options?: { stripPhotos?: boolean; viewerIsOwner?: boolean }
): PublicProfileDTO {
  const privacy = defaultPrivacySettings(row.privacy_settings);
  const rawGallery = Array.isArray(row.gallery_photos)
    ? row.gallery_photos
    : [];
  const viewerIsOwner = Boolean(options?.viewerIsOwner);
  const strip =
    Boolean(options?.stripPhotos) || Boolean(row.moderation_photos_hidden);

  const visibleGallery = strip
    ? []
    : (viewerIsOwner
        ? rawGallery
        : rawGallery.filter((p) => p.moderationStatus === 'APPROVED')
      )
        .slice()
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .slice(0, MAX_PHOTOS_PER_PROFILE);

  const resolvedLocation = row.location?.trim() || row.city || 'Dhaka';
  const resolvedCity = row.city ?? resolveBangladeshCity(resolvedLocation);

  return {
    profileId: row.public_profile_id ?? row.id,
    displayName: row.display_name?.trim() || 'New Member',
    age:
      typeof row.age === 'number' && Number.isFinite(row.age)
        ? Math.max(18, row.age)
        : 18,
    gender: row.gender ?? 'WOMAN',
    genderCustom: row.gender_custom ?? undefined,
    interestedIn: row.interested_in ?? 'EVERYONE',
    intention: row.intention ?? undefined,
    city: resolvedCity,
    location: resolvedLocation,
    area: row.area ?? undefined,
    bio: row.bio ?? '',
    interests: Array.isArray(row.interests) ? row.interests : [],
    prompts: Array.isArray(row.prompts) ? row.prompts : [],
    coverPhotoUrl: strip ? undefined : row.cover_photo_url ?? undefined,
    avatarUrl: strip ? undefined : row.avatar_url ?? undefined,
    galleryPhotos: visibleGallery,
    photos: visibleGallery,
    photoUrls: visibleGallery
      .filter((p) => p.moderationStatus === 'APPROVED')
      .map((p) => p.url),
    languages:
      Array.isArray(row.languages) && row.languages.length > 0
        ? row.languages
        : [privacy.preferredLocale],
    visibilitySettings: privacy,
    isVerified18Plus: Boolean(row.is_18_plus_verified),
    lastActiveBucket: 'RECENT',
  };
}

export async function fetchOwnProfileRow(
  client: SupabaseClient,
  user: User
): Promise<SupabaseProfileRow | null> {
  const { data: existing, error: fetchError } = await client
    .from('profiles')
    .select(OWN_PROFILE_COLUMNS)
    .eq('id', user.id)
    .maybeSingle<SupabaseProfileRow>();

  if (fetchError) {
    throw mapSupabaseError(fetchError);
  }
  return existing ?? null;
}

export async function ensureOwnProfileRow(
  client: SupabaseClient,
  user: User
): Promise<SupabaseProfileRow> {
  const existing = await fetchOwnProfileRow(client, user);
  if (existing) {
    return existing;
  }

  const nowIso = new Date().toISOString();
  const initialRow = {
    id: user.id,
    public_profile_id: generatePublicProfileId(),
    email: user.email ?? null,
    phone: user.phone ?? null,
    role: 'USER' as UserRole,
    account_status: 'PENDING_AGE_CONSENT',
    is_18_plus_verified: false,
    onboarding_complete: false,
    privacy_settings: defaultPrivacySettings(),
    discovery_preferences: defaultDiscoveryPreferences(),
    anonymous_preferences: defaultAnonymousPreferences(),
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { data: inserted, error: insertError } = await client
    .from('profiles')
    .upsert(initialRow, { onConflict: 'id' })
    .select(OWN_PROFILE_COLUMNS)
    .single<SupabaseProfileRow>();

  if (insertError || !inserted) {
    throw mapSupabaseError(
      insertError ?? new Error('Unable to initialize Supabase profile row.')
    );
  }

  return inserted;
}

export async function requireAuthenticatedOwnRow(
  client: SupabaseClient
): Promise<{ user: User; row: SupabaseProfileRow }> {
  const {
    data: { session },
    error,
  } = await client.auth.getSession();

  if (error || !session?.user) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to continue.'
    );
  }

  const row = await ensureOwnProfileRow(client, session.user);
  return { user: session.user, row };
}

export async function findProfileByAnyId(
  client: SupabaseClient,
  idOrPublicProfileId: string
): Promise<SupabaseProfileRow | null> {
  const trimmed = idOrPublicProfileId.trim();
  if (!trimmed) return null;

  const query = isUuidString(trimmed)
    ? client
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .or(`id.eq.${trimmed},public_profile_id.eq.${trimmed}`)
    : client
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq('public_profile_id', trimmed);

  const { data, error } = await query.maybeSingle<SupabaseProfileRow>();
  if (error) {
    throw mapSupabaseError(error);
  }
  return data ?? null;
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image blob.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

export function mapSupabaseError(
  error: unknown,
  fallbackCode: DomainErrorCode = DomainErrorCode.NETWORK_ERROR
): DomainError {
  if (error instanceof DomainError) {
    return error;
  }

  const rawMessage =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : 'Request failed. Please try again.';
  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes('invalid login credentials') ||
    normalized.includes('invalid email or password') ||
    normalized.includes('jwt expired') ||
    normalized.includes('not authenticated')
  ) {
    return new DomainError(DomainErrorCode.UNAUTHENTICATED, rawMessage);
  }
  if (
    normalized.includes('already registered') ||
    normalized.includes('already exists') ||
    normalized.includes('duplicate key')
  ) {
    return new DomainError(DomainErrorCode.DUPLICATE_ACTION, rawMessage);
  }
  if (
    normalized.includes('permission denied') ||
    normalized.includes('row-level security')
  ) {
    return new DomainError(DomainErrorCode.FORBIDDEN, rawMessage);
  }

  return new DomainError(fallbackCode, rawMessage);
}
