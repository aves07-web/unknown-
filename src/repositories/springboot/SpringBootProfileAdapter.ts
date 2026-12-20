import {
  AppLocale,
  DiscoveryPreferencesDTO,
  DomainError,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  MAX_PHOTOS_PER_PROFILE,
  PrivacySettingsDTO,
  PublicProfileDTO,
  UploadedPhotoDTO,
  UpsertProfileInput,
  validateDiscoveryPreferences,
  validateProfileInput,
} from '../../domain';
import { ProfileRepository } from '../contracts';
import { SpringBootClient } from './SpringBootClient';

function normalizeSpringProfile(profile: PublicProfileDTO): PublicProfileDTO {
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

function buildPhotoFormData(
  compressedBlob: Blob,
  mimeType: 'image/webp' | 'image/jpeg',
  originalFilename?: string,
  extraFields?: Record<string, string>
): FormData {
  if (compressedBlob.size >= MAX_COMPRESSED_PHOTO_BYTES) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Compressed photo must be strictly under 500 KB.',
      { field: 'photo' }
    );
  }
  const ext = mimeType === 'image/webp' ? 'webp' : 'jpg';
  const safeName = originalFilename?.trim() || `photo.${ext}`;
  const formData = new FormData();
  formData.append('file', compressedBlob, safeName);
  formData.append('mimeType', mimeType);
  if (extraFields) {
    for (const [key, value] of Object.entries(extraFields)) {
      formData.append(key, value);
    }
  }
  return formData;
}

export class SpringBootProfileAdapter implements ProfileRepository {
  private readonly client: SpringBootClient;

  constructor(client: SpringBootClient) {
    this.client = client;
  }

  async getOwnPublicProfile(): Promise<PublicProfileDTO | null> {
    if (!this.client.getAccessToken()) return null;
    try {
      const profile = await this.client.request<PublicProfileDTO | null>(
        '/api/v1/profiles/me',
        { method: 'GET' }
      );
      return profile ? normalizeSpringProfile(profile) : null;
    } catch (err) {
      if (
        err instanceof DomainError &&
        err.code === DomainErrorCode.NOT_FOUND
      ) {
        return null;
      }
      throw err;
    }
  }

  async getPublicProfileById(profileId: string): Promise<PublicProfileDTO> {
    const profile = await this.client.request<PublicProfileDTO>(
      `/api/v1/profiles/${encodeURIComponent(profileId)}`,
      { method: 'GET' }
    );
    return normalizeSpringProfile(profile);
  }

  async upsertOwnProfile(input: UpsertProfileInput): Promise<PublicProfileDTO> {
    const validated = validateProfileInput(input);
    const profile = await this.client.request<PublicProfileDTO>(
      '/api/v1/profiles/me',
      {
        method: 'PUT',
        body: JSON.stringify(validated),
      }
    );
    return normalizeSpringProfile(profile);
  }

  async getDiscoveryPreferences(): Promise<DiscoveryPreferencesDTO> {
    return this.client.request<DiscoveryPreferencesDTO>(
      '/api/v1/profiles/me/preferences',
      { method: 'GET' }
    );
  }

  async updateDiscoveryPreferences(
    prefs: DiscoveryPreferencesDTO
  ): Promise<DiscoveryPreferencesDTO> {
    const validated = validateDiscoveryPreferences(prefs);
    return this.client.request<DiscoveryPreferencesDTO>(
      '/api/v1/profiles/me/preferences',
      {
        method: 'PUT',
        body: JSON.stringify(validated),
      }
    );
  }

  async updatePrivacySettings(
    settings: Partial<PrivacySettingsDTO>
  ): Promise<PrivacySettingsDTO> {
    return this.client.request<PrivacySettingsDTO>(
      '/api/v1/profiles/me/privacy',
      {
        method: 'PATCH',
        body: JSON.stringify(settings),
      }
    );
  }

  async uploadProfilePhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    orderIndex: number,
    originalFilename?: string
  ): Promise<UploadedPhotoDTO> {
    const formData = buildPhotoFormData(
      compressedBlob,
      mimeType,
      originalFilename,
      { orderIndex: String(orderIndex) }
    );
    return this.client.request<UploadedPhotoDTO>('/api/v1/profiles/me/photos', {
      method: 'POST',
      body: formData,
    });
  }

  async replaceProfilePhoto(
    photoId: string,
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<UploadedPhotoDTO> {
    const formData = buildPhotoFormData(
      compressedBlob,
      mimeType,
      originalFilename
    );
    return this.client.request<UploadedPhotoDTO>(
      `/api/v1/profiles/me/photos/${encodeURIComponent(photoId)}`,
      {
        method: 'PUT',
        body: formData,
      }
    );
  }

  async uploadCoverPhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<PublicProfileDTO> {
    const formData = buildPhotoFormData(
      compressedBlob,
      mimeType,
      originalFilename
    );
    const profile = await this.client.request<PublicProfileDTO>(
      '/api/v1/profiles/me/cover',
      {
        method: 'PUT',
        body: formData,
      }
    );
    return normalizeSpringProfile(profile);
  }

  async removeCoverPhoto(): Promise<PublicProfileDTO> {
    const profile = await this.client.request<PublicProfileDTO>(
      '/api/v1/profiles/me/cover',
      { method: 'DELETE' }
    );
    return normalizeSpringProfile(profile);
  }

  async uploadAvatarPhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<PublicProfileDTO> {
    const formData = buildPhotoFormData(
      compressedBlob,
      mimeType,
      originalFilename
    );
    const profile = await this.client.request<PublicProfileDTO>(
      '/api/v1/profiles/me/avatar',
      {
        method: 'PUT',
        body: formData,
      }
    );
    return normalizeSpringProfile(profile);
  }

  async removeAvatarPhoto(): Promise<PublicProfileDTO> {
    const profile = await this.client.request<PublicProfileDTO>(
      '/api/v1/profiles/me/avatar',
      { method: 'DELETE' }
    );
    return normalizeSpringProfile(profile);
  }

  async refreshPhotoModerationStatus(
    photoId: string
  ): Promise<UploadedPhotoDTO> {
    return this.client.request<UploadedPhotoDTO>(
      `/api/v1/profiles/me/photos/${encodeURIComponent(photoId)}/moderation`,
      { method: 'POST' }
    );
  }

  async deleteProfilePhoto(photoId: string): Promise<void> {
    await this.client.request<void>(
      `/api/v1/profiles/me/photos/${encodeURIComponent(photoId)}`,
      { method: 'DELETE' }
    );
  }

  async setPreferredLocale(locale: AppLocale): Promise<void> {
    await this.updatePrivacySettings({ preferredLocale: locale });
  }
}
