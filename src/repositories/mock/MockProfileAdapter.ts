import {
  AppLocale,
  DiscoveryPreferencesDTO,
  DomainError,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  MAX_PHOTOS_PER_PROFILE,
  PrivacySettingsDTO,
  PrivateIdentityDTO,
  ProfilePhotoDTO,
  PublicProfileDTO,
  UploadedPhotoDTO,
  UpsertProfileInput,
  validateDiscoveryPreferences,
  validateProfileInput,
} from '../../domain';
import { ProfileRepository } from '../contracts';

const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';
const PUBLIC_STORE_KEY = 'unknown_mock_public_profiles_v1';
const PREFS_STORE_KEY = 'unknown_mock_discovery_prefs_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';

interface StoredSession {
  uid: string;
  sessionId: string;
  sessionEpoch: number;
}

interface StoredPrivateRecord {
  identity: PrivateIdentityDTO;
  passwordSalt: string;
  passwordDigest: string;
}

function readCurrentUidAndProfileId(): {
  uid: string;
  profileId: string;
  identity: PrivateIdentityDTO;
} {
  const rawSession = window.localStorage.getItem(CURRENT_SESSION_KEY);
  if (!rawSession) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to manage your profile.'
    );
  }
  const session = JSON.parse(rawSession) as StoredSession;
  const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
  const records = rawPrivate
    ? (JSON.parse(rawPrivate) as Record<string, StoredPrivateRecord>)
    : {};
  const record = records[session.uid];
  if (!record || !record.identity.publicProfileId) {
    throw new DomainError(
      DomainErrorCode.AGE_VERIFICATION_REQUIRED,
      'Complete 18+ onboarding before editing your profile.'
    );
  }
  return {
    uid: session.uid,
    profileId: record.identity.publicProfileId,
    identity: record.identity,
  };
}

function readPublicProfiles(): Record<string, PublicProfileDTO> {
  try {
    const raw = window.localStorage.getItem(PUBLIC_STORE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PublicProfileDTO>) : {};
  } catch {
    return {};
  }
}

function writePublicProfiles(profiles: Record<string, PublicProfileDTO>): void {
  window.localStorage.setItem(PUBLIC_STORE_KEY, JSON.stringify(profiles));
}

function readAllPrefs(): Record<string, DiscoveryPreferencesDTO> {
  try {
    const raw = window.localStorage.getItem(PREFS_STORE_KEY);
    return raw
      ? (JSON.parse(raw) as Record<string, DiscoveryPreferencesDTO>)
      : {};
  } catch {
    return {};
  }
}

function writeAllPrefs(prefs: Record<string, DiscoveryPreferencesDTO>): void {
  window.localStorage.setItem(PREFS_STORE_KEY, JSON.stringify(prefs));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read compressed image blob.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

function syncApprovedPhotoUrls(photos: ProfilePhotoDTO[]): string[] {
  return [...photos]
    .filter((p) => p.moderationStatus === 'APPROVED')
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((p) => p.url);
}

function normalizeProfilePhotos(profile: PublicProfileDTO): PublicProfileDTO {
  const galleryPhotos = (
    profile.galleryPhotos?.length ? profile.galleryPhotos : profile.photos ?? []
  ).slice(0, MAX_PHOTOS_PER_PROFILE);
  return {
    ...profile,
    galleryPhotos,
    photos: galleryPhotos,
    photoUrls: syncApprovedPhotoUrls(galleryPhotos),
  };
}

function validateCompressedUpload(
  compressedBlob: Blob,
  mimeType: 'image/webp' | 'image/jpeg'
): void {
  if (mimeType !== 'image/webp' && mimeType !== 'image/jpeg') {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Compressed upload must be WebP or JPEG.',
      { field: 'photo' }
    );
  }
  if (compressedBlob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Compressed photo must be strictly under 500 KB.',
      { field: 'photo' }
    );
  }
}

export class MockProfileAdapter implements ProfileRepository {
  async getOwnPublicProfile(): Promise<PublicProfileDTO | null> {
    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) return null;
    return normalizeProfilePhotos(profile);
  }

  async getPublicProfileById(profileId: string): Promise<PublicProfileDTO> {
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile || !profile.visibilitySettings.discoveryVisible) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const isPublic = profile.visibilitySettings.photoVisibility === 'PUBLIC';
    const sourcePhotos = profile.galleryPhotos?.length
      ? profile.galleryPhotos
      : profile.photos ?? [];
    const approvedPhotos = isPublic
      ? sourcePhotos
          .filter((p) => p.moderationStatus === 'APPROVED')
          .slice(0, MAX_PHOTOS_PER_PROFILE)
      : [];

    return {
      ...profile,
      coverPhotoUrl: isPublic ? profile.coverPhotoUrl : undefined,
      avatarUrl: isPublic ? profile.avatarUrl : undefined,
      galleryPhotos: approvedPhotos,
      photos: approvedPhotos,
      photoUrls: approvedPhotos.map((p) => p.url),
    };
  }

  async upsertOwnProfile(input: UpsertProfileInput): Promise<PublicProfileDTO> {
    const validated = validateProfileInput(input);
    const { profileId, identity } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const existing = profiles[profileId];

    if (!existing) {
      throw new DomainError(
        DomainErrorCode.NOT_FOUND,
        'Public profile record was not initialized.'
      );
    }

    const galleryPhotos = (
      existing.galleryPhotos?.length
        ? existing.galleryPhotos
        : existing.photos ?? []
    ).slice(0, MAX_PHOTOS_PER_PROFILE);
    const updated: PublicProfileDTO = {
      ...existing,
      displayName: validated.displayName,
      gender: validated.gender,
      genderCustom: validated.genderCustom,
      interestedIn: validated.interestedIn,
      intention: validated.intention,
      city: validated.city,
      location: validated.location,
      area: validated.area,
      bio: validated.bio,
      interests: validated.interests,
      prompts: validated.prompts,
      languages: validated.languages,
      galleryPhotos,
      photos: galleryPhotos,
      photoUrls: syncApprovedPhotoUrls(galleryPhotos),
      visibilitySettings: identity.privacySettings,
      lastActiveBucket: 'RECENT',
    };

    profiles[profileId] = updated;
    writePublicProfiles(profiles);
    return updated;
  }

  async getDiscoveryPreferences(): Promise<DiscoveryPreferencesDTO> {
    const { uid } = readCurrentUidAndProfileId();
    const allPrefs = readAllPrefs();
    return (
      allPrefs[uid] ?? {
        minAge: 18,
        maxAge: 35,
        interestedIn: 'EVERYONE',
        cities: ['Dhaka'],
        anonymousQueueEnabled: true,
        intentionFilter: 'ALL',
      }
    );
  }

  async updateDiscoveryPreferences(
    prefs: DiscoveryPreferencesDTO
  ): Promise<DiscoveryPreferencesDTO> {
    const validated = validateDiscoveryPreferences(prefs);
    const { uid } = readCurrentUidAndProfileId();
    const allPrefs = readAllPrefs();
    allPrefs[uid] = validated;
    writeAllPrefs(allPrefs);
    return validated;
  }

  async updatePrivacySettings(
    settings: Partial<PrivacySettingsDTO>
  ): Promise<PrivacySettingsDTO> {
    const { uid, profileId } = readCurrentUidAndProfileId();
    const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
    const records = rawPrivate
      ? (JSON.parse(rawPrivate) as Record<string, StoredPrivateRecord>)
      : {};
    const record = records[uid];
    if (!record) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Session expired. Please sign in again.'
      );
    }

    const nextSettings: PrivacySettingsDTO = {
      ...record.identity.privacySettings,
      ...settings,
    };

    record.identity = {
      ...record.identity,
      privacySettings: nextSettings,
      updatedAt: new Date().toISOString(),
    };
    records[uid] = record;
    window.localStorage.setItem(PRIVATE_STORE_KEY, JSON.stringify(records));

    const profiles = readPublicProfiles();
    if (profiles[profileId]) {
      profiles[profileId] = {
        ...profiles[profileId],
        visibilitySettings: nextSettings,
      };
      writePublicProfiles(profiles);
    }

    return nextSettings;
  }

  async uploadProfilePhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    orderIndex: number,
    originalFilename?: string
  ): Promise<UploadedPhotoDTO> {
    validateCompressedUpload(compressedBlob, mimeType);

    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const existingPhotos = profile.galleryPhotos?.length
      ? profile.galleryPhotos
      : profile.photos ?? [];
    if (existingPhotos.length >= MAX_PHOTOS_PER_PROFILE) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        `Maximum ${MAX_PHOTOS_PER_PROFILE} photos allowed.`,
        { field: 'photo' }
      );
    }

    const dataUrl = await blobToDataUrl(compressedBlob);
    const shouldReject = Boolean(
      originalFilename && originalFilename.toLowerCase().includes('reject')
    );

    const newPhoto: ProfilePhotoDTO = {
      photoId: `ph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      url: dataUrl,
      orderIndex: Math.min(orderIndex, existingPhotos.length),
      moderationStatus: shouldReject ? 'REJECTED' : 'PENDING_REVIEW',
      rejectionReason: shouldReject
        ? 'Photo did not pass automated safety checks.'
        : undefined,
      uploadedAtIso: new Date().toISOString(),
    };

    const nextPhotos = [...existingPhotos, newPhoto].map((p, idx) => ({
      ...p,
      orderIndex: idx,
    }));
    profiles[profileId] = {
      ...profile,
      galleryPhotos: nextPhotos,
      photos: nextPhotos,
      photoUrls: syncApprovedPhotoUrls(nextPhotos),
    };
    writePublicProfiles(profiles);

    return newPhoto;
  }

  async replaceProfilePhoto(
    photoId: string,
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<UploadedPhotoDTO> {
    validateCompressedUpload(compressedBlob, mimeType);

    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const existingPhotos = profile.galleryPhotos?.length
      ? profile.galleryPhotos
      : profile.photos ?? [];
    const target = existingPhotos.find((p) => p.photoId === photoId);
    if (!target) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Photo not found.');
    }

    const dataUrl = await blobToDataUrl(compressedBlob);
    const shouldReject = Boolean(
      originalFilename && originalFilename.toLowerCase().includes('reject')
    );

    const updatedPhoto: ProfilePhotoDTO = {
      photoId: `ph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      url: dataUrl,
      orderIndex: target.orderIndex,
      moderationStatus: shouldReject ? 'REJECTED' : 'PENDING_REVIEW',
      rejectionReason: shouldReject
        ? 'Photo did not pass automated safety checks.'
        : undefined,
      uploadedAtIso: new Date().toISOString(),
    };

    const nextPhotos = existingPhotos.map((p) =>
      p.photoId === photoId ? updatedPhoto : p
    );
    profiles[profileId] = {
      ...profile,
      galleryPhotos: nextPhotos,
      photos: nextPhotos,
      photoUrls: syncApprovedPhotoUrls(nextPhotos),
    };
    writePublicProfiles(profiles);

    return updatedPhoto;
  }

  async uploadCoverPhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<PublicProfileDTO> {
    validateCompressedUpload(compressedBlob, mimeType);
    if (originalFilename && originalFilename.toLowerCase().includes('reject')) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Photo did not pass automated safety checks.',
        { field: 'photo' }
      );
    }

    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const dataUrl = await blobToDataUrl(compressedBlob);
    const updated = normalizeProfilePhotos({
      ...profile,
      coverPhotoUrl: dataUrl,
    });
    profiles[profileId] = updated;
    writePublicProfiles(profiles);
    return updated;
  }

  async removeCoverPhoto(): Promise<PublicProfileDTO> {
    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const updated = normalizeProfilePhotos({
      ...profile,
      coverPhotoUrl: undefined,
    });
    profiles[profileId] = updated;
    writePublicProfiles(profiles);
    return updated;
  }

  async uploadAvatarPhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<PublicProfileDTO> {
    validateCompressedUpload(compressedBlob, mimeType);
    if (originalFilename && originalFilename.toLowerCase().includes('reject')) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Photo did not pass automated safety checks.',
        { field: 'photo' }
      );
    }

    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const dataUrl = await blobToDataUrl(compressedBlob);
    const updated = normalizeProfilePhotos({
      ...profile,
      avatarUrl: dataUrl,
    });
    profiles[profileId] = updated;
    writePublicProfiles(profiles);
    return updated;
  }

  async removeAvatarPhoto(): Promise<PublicProfileDTO> {
    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const updated = normalizeProfilePhotos({
      ...profile,
      avatarUrl: undefined,
    });
    profiles[profileId] = updated;
    writePublicProfiles(profiles);
    return updated;
  }

  async refreshPhotoModerationStatus(
    photoId: string
  ): Promise<UploadedPhotoDTO> {
    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const photos = profile.galleryPhotos?.length
      ? profile.galleryPhotos
      : profile.photos ?? [];
    const target = photos.find((p) => p.photoId === photoId);
    if (!target) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Photo not found.');
    }

    const updatedPhoto: ProfilePhotoDTO =
      target.moderationStatus === 'PENDING_REVIEW'
        ? { ...target, moderationStatus: 'APPROVED' }
        : target;

    const nextPhotos = photos.map((p) =>
      p.photoId === photoId ? updatedPhoto : p
    );
    profiles[profileId] = {
      ...profile,
      galleryPhotos: nextPhotos,
      photos: nextPhotos,
      photoUrls: syncApprovedPhotoUrls(nextPhotos),
    };
    writePublicProfiles(profiles);
    return updatedPhoto;
  }

  async deleteProfilePhoto(photoId: string): Promise<void> {
    const { profileId } = readCurrentUidAndProfileId();
    const profiles = readPublicProfiles();
    const profile = profiles[profileId];
    if (!profile) return;

    const photos = profile.galleryPhotos?.length
      ? profile.galleryPhotos
      : profile.photos ?? [];
    const nextPhotos = photos
      .filter((p) => p.photoId !== photoId)
      .map((p, idx) => ({ ...p, orderIndex: idx }));

    profiles[profileId] = {
      ...profile,
      galleryPhotos: nextPhotos,
      photos: nextPhotos,
      photoUrls: syncApprovedPhotoUrls(nextPhotos),
    };
    writePublicProfiles(profiles);
  }

  async setPreferredLocale(locale: AppLocale): Promise<void> {
    await this.updatePrivacySettings({ preferredLocale: locale });
  }
}
