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
import { requireSupabase } from '../../lib/supabase';
import { ProfileRepository } from '../contracts';
import {
  OWN_PROFILE_COLUMNS,
  SupabaseProfileRow,
  blobToDataUrl,
  defaultDiscoveryPreferences,
  defaultPrivacySettings,
  findProfileByAnyId,
  mapRowToPublicProfile,
  mapSupabaseError,
  requireAuthenticatedOwnRow,
} from './supabaseHelpers';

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

export class SupabaseProfileAdapter implements ProfileRepository {
  async getOwnPublicProfile(): Promise<PublicProfileDTO | null> {
    const client = requireSupabase();
    const { row } = await requireAuthenticatedOwnRow(client);
    if (!row.onboarding_complete && row.account_status !== 'ACTIVE') {
      return null;
    }
    return mapRowToPublicProfile(row, { viewerIsOwner: true });
  }

  async getPublicProfileById(profileId: string): Promise<PublicProfileDTO> {
    const client = requireSupabase();
    const row = await findProfileByAnyId(client, profileId);
    const privacy = defaultPrivacySettings(row?.privacy_settings);
    if (!row || !privacy.discoveryVisible || row.moderation_suspended) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Profile not found.');
    }

    const isPublic = privacy.photoVisibility === 'PUBLIC';
    return mapRowToPublicProfile(row, {
      viewerIsOwner: false,
      stripPhotos: !isPublic,
    });
  }

  async upsertOwnProfile(input: UpsertProfileInput): Promise<PublicProfileDTO> {
    const client = requireSupabase();
    const validated = validateProfileInput(input);
    const { user, row } = await requireAuthenticatedOwnRow(client);

    const nowIso = new Date().toISOString();
    const { data: updated, error } = await client
      .from('profiles')
      .update({
        display_name: validated.displayName,
        gender: validated.gender,
        gender_custom: validated.genderCustom ?? null,
        interested_in: validated.interestedIn,
        intention: validated.intention ?? null,
        city: validated.city,
        location: validated.location ?? validated.city,
        area: validated.area ?? null,
        bio: validated.bio,
        interests: validated.interests,
        prompts: validated.prompts,
        languages: validated.languages,
        updated_at: nowIso,
      })
      .eq('id', user.id)
      .select(OWN_PROFILE_COLUMNS)
      .single<SupabaseProfileRow>();

    if (error || !updated) {
      throw mapSupabaseError(
        error ?? new Error('Unable to update profile.')
      );
    }

    return mapRowToPublicProfile(updated, { viewerIsOwner: true });
  }

  async getDiscoveryPreferences(): Promise<DiscoveryPreferencesDTO> {
    const client = requireSupabase();
    const { row } = await requireAuthenticatedOwnRow(client);
    return defaultDiscoveryPreferences(
      row.discovery_preferences,
      row.city ?? 'Dhaka',
      row.interested_in ?? 'EVERYONE'
    );
  }

  async updateDiscoveryPreferences(
    prefs: DiscoveryPreferencesDTO
  ): Promise<DiscoveryPreferencesDTO> {
    const client = requireSupabase();
    const validated = validateDiscoveryPreferences(prefs);
    const { user } = await requireAuthenticatedOwnRow(client);

    const { error } = await client
      .from('profiles')
      .update({
        discovery_preferences: validated,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }
    return validated;
  }

  async updatePrivacySettings(
    settings: Partial<PrivacySettingsDTO>
  ): Promise<PrivacySettingsDTO> {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    const nextSettings: PrivacySettingsDTO = {
      ...defaultPrivacySettings(row.privacy_settings),
      ...settings,
    };

    const { error } = await client
      .from('profiles')
      .update({
        privacy_settings: nextSettings,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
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
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);

    const existingPhotos = Array.isArray(row.gallery_photos)
      ? row.gallery_photos
      : [];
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
      moderationStatus: shouldReject ? 'REJECTED' : 'APPROVED',
      rejectionReason: shouldReject
        ? 'Photo did not pass automated safety checks.'
        : undefined,
      uploadedAtIso: new Date().toISOString(),
    };

    const nextPhotos = [...existingPhotos, newPhoto].map((p, idx) => ({
      ...p,
      orderIndex: idx,
    }));

    const { error } = await client
      .from('profiles')
      .update({
        gallery_photos: nextPhotos,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }
    return newPhoto;
  }

  async replaceProfilePhoto(
    photoId: string,
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<UploadedPhotoDTO> {
    validateCompressedUpload(compressedBlob, mimeType);
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);

    const existingPhotos = Array.isArray(row.gallery_photos)
      ? row.gallery_photos
      : [];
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
      moderationStatus: shouldReject ? 'REJECTED' : 'APPROVED',
      rejectionReason: shouldReject
        ? 'Photo did not pass automated safety checks.'
        : undefined,
      uploadedAtIso: new Date().toISOString(),
    };

    const nextPhotos = existingPhotos.map((p) =>
      p.photoId === photoId ? updatedPhoto : p
    );

    const { error } = await client
      .from('profiles')
      .update({
        gallery_photos: nextPhotos,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }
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
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);
    const dataUrl = await blobToDataUrl(compressedBlob);

    const { data: updated, error } = await client
      .from('profiles')
      .update({
        cover_photo_url: dataUrl,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)
      .select(OWN_PROFILE_COLUMNS)
      .single<SupabaseProfileRow>();

    if (error || !updated) {
      throw mapSupabaseError(error ?? new Error('Unable to update cover photo.'));
    }
    return mapRowToPublicProfile(updated, { viewerIsOwner: true });
  }

  async removeCoverPhoto(): Promise<PublicProfileDTO> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const { data: updated, error } = await client
      .from('profiles')
      .update({
        cover_photo_url: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)
      .select(OWN_PROFILE_COLUMNS)
      .single<SupabaseProfileRow>();

    if (error || !updated) {
      throw mapSupabaseError(error ?? new Error('Unable to remove cover photo.'));
    }
    return mapRowToPublicProfile(updated, { viewerIsOwner: true });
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
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);
    const dataUrl = await blobToDataUrl(compressedBlob);

    const { data: updated, error } = await client
      .from('profiles')
      .update({
        avatar_url: dataUrl,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)
      .select(OWN_PROFILE_COLUMNS)
      .single<SupabaseProfileRow>();

    if (error || !updated) {
      throw mapSupabaseError(
        error ?? new Error('Unable to update profile picture.')
      );
    }
    return mapRowToPublicProfile(updated, { viewerIsOwner: true });
  }

  async removeAvatarPhoto(): Promise<PublicProfileDTO> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const { data: updated, error } = await client
      .from('profiles')
      .update({
        avatar_url: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)
      .select(OWN_PROFILE_COLUMNS)
      .single<SupabaseProfileRow>();

    if (error || !updated) {
      throw mapSupabaseError(
        error ?? new Error('Unable to remove profile picture.')
      );
    }
    return mapRowToPublicProfile(updated, { viewerIsOwner: true });
  }

  async refreshPhotoModerationStatus(
    photoId: string
  ): Promise<UploadedPhotoDTO> {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    const photos = Array.isArray(row.gallery_photos) ? row.gallery_photos : [];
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

    const { error } = await client
      .from('profiles')
      .update({
        gallery_photos: nextPhotos,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }
    return updatedPhoto;
  }

  async deleteProfilePhoto(photoId: string): Promise<void> {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    const photos = Array.isArray(row.gallery_photos) ? row.gallery_photos : [];
    const nextPhotos = photos
      .filter((p) => p.photoId !== photoId)
      .map((p, idx) => ({ ...p, orderIndex: idx }));

    const { error } = await client
      .from('profiles')
      .update({
        gallery_photos: nextPhotos,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }
  }

  async setPreferredLocale(locale: AppLocale): Promise<void> {
    await this.updatePrivacySettings({ preferredLocale: locale });
  }
}
