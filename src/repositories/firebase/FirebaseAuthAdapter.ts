import {
  assertAtLeast18,
  ConsentType,
  DeviceSessionDTO,
  DomainError,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  MAX_PHOTOS_PER_PROFILE,
  OnboardingDraftDTO,
  PrivateIdentityDTO,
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

/**
 * Typed Firebase SDK bridge wired in Stage 10 once Firebase is provisioned.
 * Keeps UI and domain completely decoupled from firebase/auth and firebase/firestore imports.
 */
export interface FirebaseAuthClientBridge {
  getCurrentUid(): string | null;
  onAuthUidChanged(listener: (uid: string | null) => void): UnsubscribeFn;
  signInWithEmailAndPassword(email: string, password: string): Promise<string>;
  createUserWithEmailAndPassword(
    email: string,
    password: string
  ): Promise<string>;
  signInWithGooglePopup(): Promise<{ uid: string; email: string | null }>;
  signOut(): Promise<void>;
  readPrivateIdentity(uid: string): Promise<PrivateIdentityDTO | null>;
  writePrivateIdentity(
    uid: string,
    identity: PrivateIdentityDTO
  ): Promise<void>;
  readPublicProfile(profileId: string): Promise<PublicProfileDTO | null>;
  writePublicProfile(
    profileId: string,
    profile: PublicProfileDTO
  ): Promise<void>;
  listDeviceSessions(uid: string): Promise<DeviceSessionDTO[]>;
  revokeAllSessionsEpoch(uid: string): Promise<void>;
}

const REQUIRED_CONSENTS: ConsentType[] = [
  'TERMS',
  'PRIVACY_POLICY',
  'COMMUNITY_STANDARDS_18_PLUS',
];

export class FirebaseAuthAdapter implements AuthRepository {
  private readonly bridge: FirebaseAuthClientBridge | null;

  constructor(bridge: FirebaseAuthClientBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): FirebaseAuthClientBridge {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase project is not linked yet. Configure Firebase in Stage 10 or switch VITE_API_PROVIDER to mock.'
      );
    }
    return this.bridge;
  }

  async getCurrentIdentity(): Promise<PrivateIdentityDTO | null> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) return null;
    return bridge.readPrivateIdentity(uid);
  }

  async getOwnPublicProfileSnapshot(): Promise<PublicProfileDTO | null> {
    const bridge = this.requireBridge();
    const identity = await this.getCurrentIdentity();
    if (!identity || !identity.publicProfileId) return null;
    return bridge.readPublicProfile(identity.publicProfileId);
  }

  onAuthStateChanged(
    listener: (identity: PrivateIdentityDTO | null) => void
  ): UnsubscribeFn {
    if (!this.bridge) {
      return () => {};
    }
    const bridge = this.bridge;
    return bridge.onAuthUidChanged((uid) => {
      if (!uid) {
        listener(null);
        return;
      }
      void bridge
        .readPrivateIdentity(uid)
        .then((identity) => listener(identity))
        .catch(() => listener(null));
    });
  }

  async signInWithEmail(
    input: EmailPasswordInput
  ): Promise<PrivateIdentityDTO> {
    const bridge = this.requireBridge();
    const email = validateEmail(input.email);
    if (input.password.length === 0) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Please enter your password.',
        { field: 'password' }
      );
    }

    try {
      const uid = await bridge.signInWithEmailAndPassword(
        email,
        input.password
      );
      const identity = await bridge.readPrivateIdentity(uid);
      if (!identity) {
        throw new DomainError(
          DomainErrorCode.UNAUTHENTICATED,
          'Invalid email or password.'
        );
      }
      return identity;
    } catch (err) {
      if (err instanceof DomainError) throw err;
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Invalid email or password.',
        { cause: err }
      );
    }
  }

  async createAccountWithEmail(
    input: EmailPasswordInput
  ): Promise<PrivateIdentityDTO> {
    const bridge = this.requireBridge();
    const email = validateEmail(input.email);
    const password = validatePassword(input.password);

    try {
      const uid = await bridge.createUserWithEmailAndPassword(email, password);
      const now = new Date().toISOString();
      const identity: PrivateIdentityDTO = {
        uid,
        role: 'USER',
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
        activeSessions: [],
        sessionEpoch: 1,
        privacySettings: {
          discoveryVisible: true,
          photoVisibility: 'PUBLIC',
          anonymousQueueEnabled: true,
          showCityArea: true,
          readReceiptsEnabled: true,
          preferredLocale: 'en',
        },
        createdAt: now,
        updatedAt: now,
      };
      await bridge.writePrivateIdentity(uid, identity);
      return identity;
    } catch (err) {
      if (err instanceof DomainError) throw err;
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Unable to create account with these details.',
        { cause: err }
      );
    }
  }

  async signInWithGoogle(): Promise<PrivateIdentityDTO> {
    const bridge = this.requireBridge();
    const { uid, email } = await bridge.signInWithGooglePopup();
    const existing = await bridge.readPrivateIdentity(uid);
    if (existing) return existing;

    const now = new Date().toISOString();
    const identity: PrivateIdentityDTO = {
      uid,
      role: 'USER',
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
      activeSessions: [],
      sessionEpoch: 1,
      privacySettings: {
        discoveryVisible: true,
        photoVisibility: 'PUBLIC',
        anonymousQueueEnabled: true,
        showCityArea: true,
        readReceiptsEnabled: true,
        preferredLocale: 'en',
      },
      createdAt: now,
      updatedAt: now,
    };
    await bridge.writePrivateIdentity(uid, identity);
    return identity;
  }

  private getDraftStorageKey(uid: string): string {
    return `alap_firebase_onboarding_draft_${uid}`;
  }

  async getOnboardingDraft(): Promise<OnboardingDraftDTO | null> {
    const uid = this.bridge?.getCurrentUid();
    if (!uid || typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(this.getDraftStorageKey(uid));
      return raw ? (JSON.parse(raw) as OnboardingDraftDTO) : null;
    } catch {
      return null;
    }
  }

  async saveOnboardingDraft(draft: OnboardingDraftDTO): Promise<void> {
    const uid = this.bridge?.getCurrentUid() ?? draft.uid;
    if (!uid || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        this.getDraftStorageKey(uid),
        JSON.stringify({ ...draft, uid, updatedAtIso: new Date().toISOString() })
      );
    } catch {
      // Ignore storage quota errors cleanly
    }
  }

  async clearOnboardingDraft(): Promise<void> {
    const uid = this.bridge?.getCurrentUid();
    if (!uid || typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(this.getDraftStorageKey(uid));
    } catch {
      // Ignore storage error
    }
  }

  async completeAgeAndConsents(
    input: AgeAndConsentInput
  ): Promise<PrivateIdentityDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Please sign in to continue.'
      );
    }
    const existing = await bridge.readPrivateIdentity(uid);
    if (!existing) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Please sign in to continue.'
      );
    }

    const age = assertAtLeast18(input.dateOfBirthIso);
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
    for (const item of (input.galleryPhotoBlobs ?? []).slice(
      0,
      MAX_PHOTOS_PER_PROFILE
    )) {
      if (item.blob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
        throw new DomainError(
          DomainErrorCode.VALIDATION_ERROR,
          'Each gallery photo must be strictly under 500 KB.',
          { field: 'photo' }
        );
      }
    }
    for (const req of REQUIRED_CONSENTS) {
      if (!input.acceptedConsents.includes(req)) {
        throw new DomainError(
          DomainErrorCode.CONSENT_REQUIRED,
          'All required 18+ and privacy consents must be accepted.',
          { field: 'consents' }
        );
      }
    }

    const now = new Date().toISOString();
    const publicProfileId =
      existing.publicProfileId ?? `pub_${crypto.randomUUID().slice(0, 12)}`;
    const consentTimestamps: Partial<Record<ConsentType, string>> = {
      ...existing.consentTimestamps,
    };
    for (const type of input.acceptedConsents) {
      consentTimestamps[type] = now;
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

    const updatedIdentity: PrivateIdentityDTO = {
      ...existing,
      publicProfileId,
      dateOfBirth: input.dateOfBirthIso,
      birthdate: input.dateOfBirthIso,
      accountStatus: 'ACTIVE',
      is18PlusVerified: true,
      onboardingCompleted: true,
      onboardingComplete: true,
      consentTimestamps,
      consents: input.acceptedConsents.map((type) => ({
        type,
        version: input.consentVersion,
        acceptedAtIso: now,
      })),
      ageAssurance: {
        tier: 'SELF_DECLARED_DOB',
        verified18Plus: true,
        requiresStrongerAssuranceBeforeStoreLaunch: true,
        storeComplianceNote:
          'Play Age Signals / App Store age-range assurance hook required before public launch.',
      },
      updatedAt: now,
    };

    await bridge.writePrivateIdentity(uid, updatedIdentity);
    await bridge.writePublicProfile(publicProfileId, {
      profileId: publicProfileId,
      displayName,
      age,
      gender,
      genderCustom,
      interestedIn,
      intention: input.intention,
      city,
      location,
      bio,
      interests,
      prompts: [],
      galleryPhotos: [],
      photos: [],
      photoUrls: [],
      languages: [updatedIdentity.privacySettings.preferredLocale],
      visibilitySettings: updatedIdentity.privacySettings,
      isVerified18Plus: true,
      lastActiveBucket: 'RECENT',
    });

    await this.clearOnboardingDraft();
    return updatedIdentity;
  }

  async listActiveSessions(): Promise<DeviceSessionDTO[]> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) return [];
    return bridge.listDeviceSessions(uid);
  }

  async signOut(): Promise<void> {
    const bridge = this.requireBridge();
    await bridge.signOut();
  }

  async signOutAllDevices(): Promise<void> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (uid) {
      await bridge.revokeAllSessionsEpoch(uid);
    }
    await bridge.signOut();
  }
}
