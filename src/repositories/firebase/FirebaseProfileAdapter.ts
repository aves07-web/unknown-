import {
  AppLocale,
  DiscoveryPreferencesDTO,
  DomainError,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  MAX_PHOTOS_PER_PROFILE,
  PrivacySettingsDTO,
  ProfilePhotoDTO,
  PublicProfileDTO,
  UploadedPhotoDTO,
  UpsertProfileInput,
  validateDiscoveryPreferences,
  validateProfileInput,
} from '../../domain';
import { ProfileRepository } from '../contracts';

/**
 * Typed Firebase Firestore + Cloudflare R2 signed upload storage bridge
 * wired in Stage 10 once Firebase & R2 endpoints are linked.
 */
export interface FirebaseProfileStorageBridge {
  getCurrentUid(): string | null;
  getPublicProfileId(uid: string): Promise<string | null>;
  readPublicProfile(profileId: string): Promise<PublicProfileDTO | null>;
  writePublicProfile(
    profileId: string,
    profile: PublicProfileDTO
  ): Promise<void>;
  readDiscoveryPreferences(uid: string): Promise<DiscoveryPreferencesDTO | null>;
  writeDiscoveryPreferences(
    uid: string,
    prefs: DiscoveryPreferencesDTO
  ): Promise<void>;
  updatePrivacySettings(
    uid: string,
    profileId: string,
    settings: Partial<PrivacySettingsDTO>
  ): Promise<PrivacySettingsDTO>;
  mintR2SignedUpload(
    uid: string,
    mimeType: 'image/webp' | 'image/jpeg',
    byteSize: number
  ): Promise<{ uploadUrl: string; publicUrl: string; photoId: string }>;
  registerUploadedPhoto(
    uid: string,
    profileId: string,
    photo: ProfilePhotoDTO
  ): Promise<UploadedPhotoDTO>;
  replacePhotoRecord?(
    uid: string,
    profileId: string,
    oldPhotoId: string,
    replacement: ProfilePhotoDTO
  ): Promise<UploadedPhotoDTO>;
  updateCoverPhotoUrl?(
    uid: string,
    profileId: string,
    coverPhotoUrl: string | null
  ): Promise<PublicProfileDTO>;
  updateAvatarPhotoUrl?(
    uid: string,
    profileId: string,
    avatarUrl: string | null
  ): Promise<PublicProfileDTO>;
  checkPhotoModeration(
    profileId: string,
    photoId: string
  ): Promise<UploadedPhotoDTO>;
  deletePhotoRecord(
    uid: string,
    profileId: string,
    photoId: string
  ): Promise<void>;
}

function normalizeFirebaseProfile(profile: PublicProfileDTO): PublicProfileDTO {
  const galleryPhotos = (
    profile.galleryPhotos?.length ? profile.galleryPhotos : profile.photos ?? []
  ).slice(0, MAX_PHOTOS_PER_PROFILE);
  return {
    ...profile,
    galleryPhotos,
    photos: galleryPhotos,
    photoUrls: galleryPhotos
      .filter((p) => p.moderationStatus === 'APPROVED')
      .map((p) => p.url),
  };
}

export class FirebaseProfileAdapter implements ProfileRepository {
  private readonly bridge: FirebaseProfileStorageBridge | null;

  constructor(bridge: FirebaseProfileStorageBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): FirebaseProfileStorageBridge {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase / R2 storage bridge is not linked yet. Configure in Stage 10 or use mock mode.'
      );
    }
    return this.bridge;
  }

  async getOwnPublicProfile(): Promise<PublicProfileDTO | null> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) return null;
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) return null;
    const profile = await bridge.readPublicProfile(profileId);
    return profile ? normalizeFirebaseProfile(profile) : null;
  }

  async getPublicProfileById(profileId: string): Promise<PublicProfileDTO> {
    const bridge = this.requireBridge();
    const profile = await bridge.readPublicProfile(profileId);
    if (!profile || !profile.visibilitySettings.discoveryVisible) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const isPublic = profile.visibilitySettings.photoVisibility === 'PUBLIC';
    const sourcePhotos = profile.galleryPhotos?.length
      ? profile.galleryPhotos
      : profile.photos ?? [];
    const approved = isPublic
      ? sourcePhotos
          .filter((p) => p.moderationStatus === 'APPROVED')
          .slice(0, MAX_PHOTOS_PER_PROFILE)
      : [];

    return {
      ...profile,
      coverPhotoUrl: isPublic ? profile.coverPhotoUrl : undefined,
      avatarUrl: isPublic ? profile.avatarUrl : undefined,
      galleryPhotos: approved,
      photos: approved,
      photoUrls: approved.map((p) => p.url),
    };
  }

  async upsertOwnProfile(input: UpsertProfileInput): Promise<PublicProfileDTO> {
    const validated = validateProfileInput(input);
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(
        DomainErrorCode.AGE_VERIFICATION_REQUIRED,
        'Complete 18+ onboarding first.'
      );
    }
    const existing = await bridge.readPublicProfile(profileId);
    if (!existing) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const updated = normalizeFirebaseProfile({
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
      lastActiveBucket: 'RECENT',
    });
    await bridge.writePublicProfile(profileId, updated);
    return updated;
  }

  async getDiscoveryPreferences(): Promise<DiscoveryPreferencesDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return (
      (await bridge.readDiscoveryPreferences(uid)) ?? {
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
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    await bridge.writeDiscoveryPreferences(uid, validated);
    return validated;
  }

  async updatePrivacySettings(
    settings: Partial<PrivacySettingsDTO>
  ): Promise<PrivacySettingsDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(
        DomainErrorCode.AGE_VERIFICATION_REQUIRED,
        'Complete 18+ onboarding first.'
      );
    }
    return bridge.updatePrivacySettings(uid, profileId, settings);
  }

  async uploadProfilePhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    orderIndex: number
  ): Promise<UploadedPhotoDTO> {
    if (compressedBlob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Compressed photo must be strictly under 500 KB.',
        { field: 'photo' }
      );
    }
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(
        DomainErrorCode.AGE_VERIFICATION_REQUIRED,
        'Complete 18+ onboarding first.'
      );
    }

    const signed = await bridge.mintR2SignedUpload(
      uid,
      mimeType,
      compressedBlob.size
    );
    const putResp = await fetch(signed.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: compressedBlob,
    });
    if (!putResp.ok) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Failed to upload compressed photo to storage.'
      );
    }

    const photo: ProfilePhotoDTO = {
      photoId: signed.photoId,
      url: signed.publicUrl,
      orderIndex,
      moderationStatus: 'PENDING_REVIEW',
      uploadedAtIso: new Date().toISOString(),
    };
    return bridge.registerUploadedPhoto(uid, profileId, photo);
  }

  async replaceProfilePhoto(
    photoId: string,
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg'
  ): Promise<UploadedPhotoDTO> {
    if (compressedBlob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Compressed photo must be strictly under 500 KB.',
        { field: 'photo' }
      );
    }
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const signed = await bridge.mintR2SignedUpload(
      uid,
      mimeType,
      compressedBlob.size
    );
    const putResp = await fetch(signed.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: compressedBlob,
    });
    if (!putResp.ok) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Failed to upload compressed photo to storage.'
      );
    }

    const replacement: ProfilePhotoDTO = {
      photoId: signed.photoId,
      url: signed.publicUrl,
      orderIndex: 0,
      moderationStatus: 'PENDING_REVIEW',
      uploadedAtIso: new Date().toISOString(),
    };

    if (bridge.replacePhotoRecord) {
      return bridge.replacePhotoRecord(uid, profileId, photoId, replacement);
    }
    await bridge.deletePhotoRecord(uid, profileId, photoId);
    return bridge.registerUploadedPhoto(uid, profileId, replacement);
  }

  async uploadCoverPhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg'
  ): Promise<PublicProfileDTO> {
    if (compressedBlob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Compressed photo must be strictly under 500 KB.',
        { field: 'photo' }
      );
    }
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const signed = await bridge.mintR2SignedUpload(
      uid,
      mimeType,
      compressedBlob.size
    );
    const putResp = await fetch(signed.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: compressedBlob,
    });
    if (!putResp.ok) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Failed to upload compressed cover photo to storage.'
      );
    }

    if (bridge.updateCoverPhotoUrl) {
      return normalizeFirebaseProfile(
        await bridge.updateCoverPhotoUrl(uid, profileId, signed.publicUrl)
      );
    }
    const existing = await bridge.readPublicProfile(profileId);
    if (!existing) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }
    const updated = normalizeFirebaseProfile({
      ...existing,
      coverPhotoUrl: signed.publicUrl,
    });
    await bridge.writePublicProfile(profileId, updated);
    return updated;
  }

  async removeCoverPhoto(): Promise<PublicProfileDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }
    if (bridge.updateCoverPhotoUrl) {
      return normalizeFirebaseProfile(
        await bridge.updateCoverPhotoUrl(uid, profileId, null)
      );
    }
    const existing = await bridge.readPublicProfile(profileId);
    if (!existing) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }
    const updated = normalizeFirebaseProfile({
      ...existing,
      coverPhotoUrl: undefined,
    });
    await bridge.writePublicProfile(profileId, updated);
    return updated;
  }

  async uploadAvatarPhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg'
  ): Promise<PublicProfileDTO> {
    if (compressedBlob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Compressed photo must be strictly under 500 KB.',
        { field: 'photo' }
      );
    }
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const signed = await bridge.mintR2SignedUpload(
      uid,
      mimeType,
      compressedBlob.size
    );
    const putResp = await fetch(signed.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: compressedBlob,
    });
    if (!putResp.ok) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Failed to upload compressed avatar photo to storage.'
      );
    }

    if (bridge.updateAvatarPhotoUrl) {
      return normalizeFirebaseProfile(
        await bridge.updateAvatarPhotoUrl(uid, profileId, signed.publicUrl)
      );
    }
    const existing = await bridge.readPublicProfile(profileId);
    if (!existing) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }
    const updated = normalizeFirebaseProfile({
      ...existing,
      avatarUrl: signed.publicUrl,
    });
    await bridge.writePublicProfile(profileId, updated);
    return updated;
  }

  async removeAvatarPhoto(): Promise<PublicProfileDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }
    if (bridge.updateAvatarPhotoUrl) {
      return normalizeFirebaseProfile(
        await bridge.updateAvatarPhotoUrl(uid, profileId, null)
      );
    }
    const existing = await bridge.readPublicProfile(profileId);
    if (!existing) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }
    const updated = normalizeFirebaseProfile({
      ...existing,
      avatarUrl: undefined,
    });
    await bridge.writePublicProfile(profileId, updated);
    return updated;
  }

  async refreshPhotoModerationStatus(
    photoId: string
  ): Promise<UploadedPhotoDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }
    return bridge.checkPhotoModeration(profileId, photoId);
  }

  async deleteProfilePhoto(photoId: string): Promise<void> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) return;
    const profileId = await bridge.getPublicProfileId(uid);
    if (!profileId) return;
    await bridge.deletePhotoRecord(uid, profileId, photoId);
  }

  async setPreferredLocale(locale: AppLocale): Promise<void> {
    await this.updatePrivacySettings({ preferredLocale: locale });
  }
}
