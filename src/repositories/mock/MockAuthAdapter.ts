import {
  assertAtLeast18,
  ConsentRecord,
  ConsentType,
  DeviceSessionDTO,
  DiscoveryPreferencesDTO,
  DomainError,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  MAX_PHOTOS_PER_PROFILE,
  OnboardingDraftDTO,
  PrivacySettingsDTO,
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
import {
  AgeAndConsentInput,
  AuthRepository,
  EmailPasswordInput,
  UnsubscribeFn,
} from '../contracts';

const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';
const PUBLIC_STORE_KEY = 'unknown_mock_public_profiles_v1';
const PREFS_STORE_KEY = 'unknown_mock_discovery_prefs_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';
const ONBOARDING_DRAFTS_KEY = 'alap_mock_onboarding_drafts_v1';

const REQUIRED_CONSENTS: ConsentType[] = [
  'TERMS',
  'PRIVACY_POLICY',
  'COMMUNITY_STANDARDS_18_PLUS',
];

interface StoredPrivateRecord {
  identity: PrivateIdentityDTO;
  passwordSalt: string;
  passwordDigest: string;
}

interface StoredCurrentSession {
  uid: string;
  sessionId: string;
  sessionEpoch: number;
}

function randomToken(prefix: string): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const material = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(material);
    const buffer = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buffer), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  }
  let acc = 0;
  for (let i = 0; i < material.length; i += 1) {
    acc = (acc * 31 + material.charCodeAt(i)) >>> 0;
  }
  return acc.toString(16);
}

function detectDeviceLabel(): string {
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

function readPrivateRecords(): Record<string, StoredPrivateRecord> {
  try {
    const raw = window.localStorage.getItem(PRIVATE_STORE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, StoredPrivateRecord>;
  } catch {
    return {};
  }
}

function writePrivateRecords(records: Record<string, StoredPrivateRecord>): void {
  window.localStorage.setItem(PRIVATE_STORE_KEY, JSON.stringify(records));
}

function readPublicProfiles(): Record<string, PublicProfileDTO> {
  try {
    const raw = window.localStorage.getItem(PUBLIC_STORE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, PublicProfileDTO>;
  } catch {
    return {};
  }
}

function writePublicProfiles(profiles: Record<string, PublicProfileDTO>): void {
  window.localStorage.setItem(PUBLIC_STORE_KEY, JSON.stringify(profiles));
}

function readCurrentSession(): StoredCurrentSession | null {
  try {
    const raw = window.localStorage.getItem(CURRENT_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredCurrentSession;
  } catch {
    return null;
  }
}

function writeCurrentSession(session: StoredCurrentSession | null): void {
  if (!session) {
    window.localStorage.removeItem(CURRENT_SESSION_KEY);
  } else {
    window.localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(session));
  }
}

function readOnboardingDrafts(): Record<string, OnboardingDraftDTO> {
  try {
    const raw = window.localStorage.getItem(ONBOARDING_DRAFTS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, OnboardingDraftDTO>;
  } catch {
    return {};
  }
}

function writeOnboardingDrafts(drafts: Record<string, OnboardingDraftDTO>): void {
  window.localStorage.setItem(ONBOARDING_DRAFTS_KEY, JSON.stringify(drafts));
}

function blobToDataUrl(blob: Blob): Promise<string> {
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

function defaultPrivacySettings(): PrivacySettingsDTO {
  let locale: 'en' | 'bn' = 'en';
  try {
    if (window.localStorage.getItem('unknown_locale') === 'bn') {
      locale = 'bn';
    }
  } catch {
    // Ignore storage read error
  }
  return {
    discoveryVisible: true,
    photoVisibility: 'PUBLIC',
    blurPhotosUntilMatched: false,
    anonymousQueueEnabled: true,
    showCityArea: true,
    readReceiptsEnabled: true,
    preferredLocale: locale,
  };
}

export class MockAuthAdapter implements AuthRepository {
  private listeners = new Set<(identity: PrivateIdentityDTO | null) => void>();

  private emit(identity: PrivateIdentityDTO | null): void {
    for (const listener of this.listeners) {
      listener(identity);
    }
  }

  private resolveCurrentRecord(): {
    record: StoredPrivateRecord;
    session: StoredCurrentSession;
  } | null {
    const session = readCurrentSession();
    if (!session) return null;
    const records = readPrivateRecords();
    const record = records[session.uid];
    if (!record) return null;
    if (record.identity.sessionEpoch !== session.sessionEpoch) {
      writeCurrentSession(null);
      return null;
    }
    const hasSession = record.identity.activeSessions.some(
      (s) => s.sessionId === session.sessionId
    );
    if (!hasSession) {
      writeCurrentSession(null);
      return null;
    }
    const hydratedSessions = record.identity.activeSessions.map((s) => ({
      ...s,
      isCurrent: s.sessionId === session.sessionId,
    }));
    return {
      session,
      record: {
        ...record,
        identity: {
          ...record.identity,
          role: record.identity.role ?? 'USER',
          onboardingComplete:
            record.identity.onboardingComplete ??
            record.identity.onboardingCompleted,
          activeSessions: hydratedSessions,
        },
      },
    };
  }

  async getCurrentIdentity(): Promise<PrivateIdentityDTO | null> {
    const resolved = this.resolveCurrentRecord();
    return resolved ? resolved.record.identity : null;
  }

  async getOwnPublicProfileSnapshot(): Promise<PublicProfileDTO | null> {
    const resolved = this.resolveCurrentRecord();
    if (!resolved || !resolved.record.identity.publicProfileId) {
      return null;
    }
    const publicProfiles = readPublicProfiles();
    return publicProfiles[resolved.record.identity.publicProfileId] ?? null;
  }

  onAuthStateChanged(
    listener: (identity: PrivateIdentityDTO | null) => void
  ): UnsubscribeFn {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async signInWithEmail(
    input: EmailPasswordInput
  ): Promise<PrivateIdentityDTO> {
    const email = validateEmail(input.email);
    if (input.password.length === 0) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Please enter your password.',
        { field: 'password' }
      );
    }

    const records = readPrivateRecords();
    const matched = Object.values(records).find(
      (r) => r.identity.email === email
    );

    if (!matched || !matched.passwordDigest) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Invalid email or password.'
      );
    }

    const candidateDigest = await hashPassword(
      input.password,
      matched.passwordSalt
    );
    if (candidateDigest !== matched.passwordDigest) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Invalid email or password.'
      );
    }

    const now = new Date().toISOString();
    const newSessionId = randomToken('sess');
    const newDevice: DeviceSessionDTO = {
      sessionId: newSessionId,
      deviceLabel: detectDeviceLabel(),
      platform: 'WEB',
      createdAtIso: now,
      lastActiveAtIso: now,
      isCurrent: true,
    };

    const updatedIdentity: PrivateIdentityDTO = {
      ...matched.identity,
      activeSessions: [
        newDevice,
        ...matched.identity.activeSessions.map((s) => ({
          ...s,
          isCurrent: false,
        })),
      ].slice(0, 5),
      updatedAt: now,
    };

    records[updatedIdentity.uid] = {
      ...matched,
      identity: updatedIdentity,
    };
    writePrivateRecords(records);
    writeCurrentSession({
      uid: updatedIdentity.uid,
      sessionId: newSessionId,
      sessionEpoch: updatedIdentity.sessionEpoch,
    });

    this.emit(updatedIdentity);
    return updatedIdentity;
  }

  async createAccountWithEmail(
    input: EmailPasswordInput
  ): Promise<PrivateIdentityDTO> {
    const email = validateEmail(input.email);
    const password = validatePassword(input.password);

    const records = readPrivateRecords();
    const existing = Object.values(records).find(
      (r) => r.identity.email === email
    );

    if (existing) {
      // Generic message avoids confirming account existence (enumeration protection)
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Unable to create account with these details.'
      );
    }

    const now = new Date().toISOString();
    const uid = randomToken('uid');
    const salt = randomToken('salt');
    const digest = await hashPassword(password, salt);
    const currentSessionId = randomToken('sess');

    const identity: PrivateIdentityDTO = {
      uid,
      role:
        email === 'admin@unknown.app'
          ? 'ADMIN'
          : email === 'moderator@unknown.app'
            ? 'MODERATOR'
            : 'USER',
      publicProfileId: null,
      email,
      phone: null,
      dateOfBirth: null,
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
      activeSessions: [
        {
          sessionId: currentSessionId,
          deviceLabel: detectDeviceLabel(),
          platform: 'WEB',
          createdAtIso: now,
          lastActiveAtIso: now,
          isCurrent: true,
        },
      ],
      sessionEpoch: 1,
      privacySettings: defaultPrivacySettings(),
      createdAt: now,
      updatedAt: now,
    };

    records[uid] = {
      identity,
      passwordSalt: salt,
      passwordDigest: digest,
    };
    writePrivateRecords(records);
    writeCurrentSession({
      uid,
      sessionId: currentSessionId,
      sessionEpoch: identity.sessionEpoch,
    });

    this.emit(identity);
    return identity;
  }

  async signInWithGoogle(): Promise<PrivateIdentityDTO> {
    const records = readPrivateRecords();
    const googleEmail = 'member.bd@gmail.com';
    const existing = Object.values(records).find(
      (r) => r.identity.email === googleEmail
    );
    const now = new Date().toISOString();
    const currentSessionId = randomToken('sess');

    if (existing) {
      const currentDevice: DeviceSessionDTO = {
        sessionId: currentSessionId,
        deviceLabel: detectDeviceLabel(),
        platform: 'WEB',
        createdAtIso: now,
        lastActiveAtIso: now,
        isCurrent: true,
      };
      const nextSessions: DeviceSessionDTO[] = [
        currentDevice,
        ...existing.identity.activeSessions.map((s) => ({
          ...s,
          isCurrent: false,
        })),
      ].slice(0, 5);
      const updatedIdentity: PrivateIdentityDTO = {
        ...existing.identity,
        activeSessions: nextSessions,
        updatedAt: now,
      };
      records[updatedIdentity.uid] = {
        ...existing,
        identity: updatedIdentity,
      };
      writePrivateRecords(records);
      writeCurrentSession({
        uid: updatedIdentity.uid,
        sessionId: currentSessionId,
        sessionEpoch: updatedIdentity.sessionEpoch,
      });
      this.emit(updatedIdentity);
      return updatedIdentity;
    }

    const uid = randomToken('uid');
    const identity: PrivateIdentityDTO = {
      uid,
      role: 'USER',
      publicProfileId: null,
      email: googleEmail,
      phone: null,
      dateOfBirth: null,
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
      activeSessions: [
        {
          sessionId: currentSessionId,
          deviceLabel: detectDeviceLabel(),
          platform: 'WEB',
          createdAtIso: now,
          lastActiveAtIso: now,
          isCurrent: true,
        },
        {
          sessionId: randomToken('sess'),
          deviceLabel: 'Android Preview · Dhaka',
          platform: 'ANDROID',
          createdAtIso: now,
          lastActiveAtIso: now,
          isCurrent: false,
        },
      ],
      sessionEpoch: 1,
      privacySettings: defaultPrivacySettings(),
      createdAt: now,
      updatedAt: now,
    };

    records[uid] = {
      identity,
      passwordSalt: '',
      passwordDigest: '',
    };
    writePrivateRecords(records);
    writeCurrentSession({
      uid,
      sessionId: currentSessionId,
      sessionEpoch: identity.sessionEpoch,
    });
    this.emit(identity);
    return identity;
  }

  async getOnboardingDraft(): Promise<OnboardingDraftDTO | null> {
    const resolved = this.resolveCurrentRecord();
    if (!resolved) return null;
    const drafts = readOnboardingDrafts();
    return drafts[resolved.record.identity.uid] ?? null;
  }

  async saveOnboardingDraft(draft: OnboardingDraftDTO): Promise<void> {
    const resolved = this.resolveCurrentRecord();
    if (!resolved) return;
    const uid = resolved.record.identity.uid;
    const drafts = readOnboardingDrafts();
    drafts[uid] = {
      ...draft,
      uid,
      updatedAtIso: new Date().toISOString(),
    };
    writeOnboardingDrafts(drafts);
  }

  async clearOnboardingDraft(): Promise<void> {
    const resolved = this.resolveCurrentRecord();
    if (!resolved) return;
    const drafts = readOnboardingDrafts();
    delete drafts[resolved.record.identity.uid];
    writeOnboardingDrafts(drafts);
  }

  async completeAgeAndConsents(
    input: AgeAndConsentInput
  ): Promise<PrivateIdentityDTO> {
    const resolved = this.resolveCurrentRecord();
    if (!resolved) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Please sign in to continue.'
      );
    }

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

    if (input.profilePhotoBlob) {
      if (input.profilePhotoBlob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
        throw new DomainError(
          DomainErrorCode.VALIDATION_ERROR,
          'Profile photo must be strictly under 500 KB.',
          { field: 'photo' }
        );
      }
    }

    if (input.coverPhotoBlob) {
      if (input.coverPhotoBlob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
        throw new DomainError(
          DomainErrorCode.VALIDATION_ERROR,
          'Cover photo must be strictly under 500 KB.',
          { field: 'photo' }
        );
      }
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

    if (input.voiceAudioBlob && input.voiceAudioBlob.size <= 0) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Recorded voice clip cannot be empty.',
        { field: 'voice' }
      );
    }

    const displayName = input.displayName?.trim()
      ? validatePseudonym(input.displayName)
      : 'New Member';
    const gender = input.gender ?? 'NON_BINARY';
    const genderCustom =
      gender === 'CUSTOM' ? input.genderCustom?.trim() || undefined : undefined;
    const interestedIn = input.interestedIn ?? 'EVERYONE';
    const location = input.location?.trim() || input.city || 'Dhaka';
    const city = input.city ?? resolveBangladeshCity(location);
    const bio = input.bio !== undefined ? validateBio(input.bio) : '';
    const interests = sanitizeInterestsList(input.interests ?? []);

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
      ...resolved.record.identity.consentTimestamps,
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

    const publicProfileId =
      resolved.record.identity.publicProfileId ?? randomToken('pub');

    const updatedIdentity: PrivateIdentityDTO = {
      ...resolved.record.identity,
      publicProfileId,
      dateOfBirth: input.dateOfBirthIso,
      birthdate: input.dateOfBirthIso,
      accountStatus: 'ACTIVE',
      is18PlusVerified: true,
      onboardingCompleted: true,
      onboardingComplete: true,
      consentTimestamps,
      consents,
      ageAssurance: {
        tier: 'SELF_DECLARED_DOB',
        verified18Plus: true,
        requiresStrongerAssuranceBeforeStoreLaunch: true,
        storeComplianceNote:
          'Play Age Signals / App Store age-range assurance hook required before public launch.',
      },
      updatedAt: now,
    };

    const records = readPrivateRecords();
    records[updatedIdentity.uid] = {
      ...resolved.record,
      identity: updatedIdentity,
    };
    writePrivateRecords(records);

    // Strictly isolated PublicProfile: separate profileId, integer age only (never DOB or uid)
    const publicProfiles = readPublicProfiles();
    const existingPublic = publicProfiles[publicProfileId];
    const initialGalleryPhotos: ProfilePhotoDTO[] = galleryDataUrls.map(
      (url, idx) => ({
        photoId: `ph_${Date.now().toString(36)}_${idx}`,
        url,
        orderIndex: idx,
        moderationStatus: 'APPROVED' as const,
        uploadedAtIso: now,
      })
    );
    const resolvedGalleryPhotos =
      initialGalleryPhotos.length > 0
        ? initialGalleryPhotos
        : existingPublic?.galleryPhotos ?? [];
    const resolvedPhotoUrls =
      resolvedGalleryPhotos.length > 0
        ? resolvedGalleryPhotos.map((p) => p.url)
        : avatarDataUrl
          ? [avatarDataUrl]
          : existingPublic?.photoUrls ?? [];

    publicProfiles[publicProfileId] = existingPublic
      ? {
          ...existingPublic,
          displayName: input.displayName?.trim()
            ? displayName
            : existingPublic.displayName,
          age: computedAge,
          gender: input.gender ?? existingPublic.gender,
          genderCustom:
            input.gender !== undefined
              ? genderCustom
              : existingPublic.genderCustom,
          interestedIn: input.interestedIn ?? existingPublic.interestedIn,
          intention: input.intention ?? existingPublic.intention,
          city,
          location,
          bio: input.bio !== undefined ? bio : existingPublic.bio,
          interests:
            input.interests !== undefined
              ? interests
              : existingPublic.interests,
          isVerified18Plus: true,
          avatarUrl: avatarDataUrl ?? existingPublic.avatarUrl,
          coverPhotoUrl: coverDataUrl ?? existingPublic.coverPhotoUrl,
          galleryPhotos: resolvedGalleryPhotos,
          photos: resolvedGalleryPhotos,
          photoUrls: resolvedPhotoUrls,
        }
      : {
          profileId: publicProfileId,
          displayName,
          age: computedAge,
          gender,
          genderCustom,
          interestedIn,
          intention: input.intention,
          city,
          location,
          bio,
          interests,
          prompts: [],
          coverPhotoUrl: coverDataUrl,
          avatarUrl: avatarDataUrl,
          galleryPhotos: resolvedGalleryPhotos,
          photos: resolvedGalleryPhotos,
          photoUrls: resolvedPhotoUrls,
          languages: [updatedIdentity.privacySettings.preferredLocale],
          visibilitySettings: updatedIdentity.privacySettings,
          isVerified18Plus: true,
          lastActiveBucket: 'RECENT',
        };
    writePublicProfiles(publicProfiles);

    try {
      const rawPrefs = window.localStorage.getItem(PREFS_STORE_KEY);
      const prefsMap = rawPrefs
        ? (JSON.parse(rawPrefs) as Record<string, DiscoveryPreferencesDTO>)
        : {};
      prefsMap[updatedIdentity.uid] = {
        ...(prefsMap[updatedIdentity.uid] ?? {
          minAge: 18,
          maxAge: 35,
          anonymousQueueEnabled: true,
          intentionFilter: 'ALL',
        }),
        interestedIn,
        cities: [city],
      };
      window.localStorage.setItem(PREFS_STORE_KEY, JSON.stringify(prefsMap));
    } catch {
      // Non-fatal preference initialization fallback
    }

    const drafts = readOnboardingDrafts();
    delete drafts[updatedIdentity.uid];
    writeOnboardingDrafts(drafts);

    this.emit(updatedIdentity);
    return updatedIdentity;
  }

  async listActiveSessions(): Promise<DeviceSessionDTO[]> {
    const resolved = this.resolveCurrentRecord();
    if (!resolved) {
      return [];
    }
    return resolved.record.identity.activeSessions;
  }

  async signOut(): Promise<void> {
    const resolved = this.resolveCurrentRecord();
    if (resolved) {
      const records = readPrivateRecords();
      const target = records[resolved.record.identity.uid];
      if (target) {
        target.identity = {
          ...target.identity,
          activeSessions: target.identity.activeSessions.filter(
            (s) => s.sessionId !== resolved.session.sessionId
          ),
          updatedAt: new Date().toISOString(),
        };
        writePrivateRecords(records);
      }
    }
    writeCurrentSession(null);
    this.emit(null);
  }

  async signOutAllDevices(): Promise<void> {
    const resolved = this.resolveCurrentRecord();
    if (resolved) {
      const records = readPrivateRecords();
      const target = records[resolved.record.identity.uid];
      if (target) {
        target.identity = {
          ...target.identity,
          activeSessions: [],
          sessionEpoch: target.identity.sessionEpoch + 1,
          updatedAt: new Date().toISOString(),
        };
        writePrivateRecords(records);
      }
    }
    writeCurrentSession(null);
    this.emit(null);
  }
}
