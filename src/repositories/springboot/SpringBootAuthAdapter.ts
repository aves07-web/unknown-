import {
  assertAtLeast18,
  ConsentType,
  DeviceSessionDTO,
  DomainError,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  PrivateIdentityDTO,
  PublicProfileDTO,
  validateEmail,
  validatePassword,
} from '../../domain';
import {
  AgeAndConsentInput,
  AuthRepository,
  EmailPasswordInput,
  UnsubscribeFn,
} from '../contracts';
import {
  SpringBootAuthTokenPayload,
  SpringBootClient,
} from './SpringBootClient';

const REQUIRED_CONSENTS: ConsentType[] = [
  'TERMS',
  'PRIVACY_POLICY',
  'COMMUNITY_STANDARDS_18_PLUS',
];

export class SpringBootAuthAdapter implements AuthRepository {
  private readonly client: SpringBootClient;

  constructor(client: SpringBootClient) {
    this.client = client;
  }

  async getCurrentIdentity(): Promise<PrivateIdentityDTO | null> {
    if (!this.client.getAccessToken()) {
      return this.client.getCurrentIdentitySnapshot();
    }
    try {
      const identity = await this.client.request<PrivateIdentityDTO>(
        '/api/v1/auth/me',
        { method: 'GET' }
      );
      this.client.setIdentity(identity);
      return identity;
    } catch (err) {
      if (
        err instanceof DomainError &&
        err.code === DomainErrorCode.UNAUTHENTICATED
      ) {
        return null;
      }
      throw err;
    }
  }

  async getOwnPublicProfileSnapshot(): Promise<PublicProfileDTO | null> {
    if (!this.client.getAccessToken()) {
      return null;
    }
    try {
      return await this.client.request<PublicProfileDTO | null>(
        '/api/v1/profiles/me',
        { method: 'GET' }
      );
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

  onAuthStateChanged(
    listener: (identity: PrivateIdentityDTO | null) => void
  ): UnsubscribeFn {
    return this.client.onIdentityChanged(listener);
  }

  async signInWithEmail(
    input: EmailPasswordInput
  ): Promise<PrivateIdentityDTO> {
    const email = validateEmail(input.email);
    if (!input.password) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Please enter your password.',
        { field: 'password' }
      );
    }

    const payload = await this.client.request<SpringBootAuthTokenPayload>(
      '/api/v1/auth/signin',
      {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          email,
          password: input.password,
          deviceLabel: this.resolveDeviceLabel(),
          platform: 'WEB',
        }),
      }
    );

    this.client.setSession(
      payload.accessToken,
      payload.refreshToken ?? null,
      payload.identity
    );
    return payload.identity;
  }

  async createAccountWithEmail(
    input: EmailPasswordInput
  ): Promise<PrivateIdentityDTO> {
    const email = validateEmail(input.email);
    const password = validatePassword(input.password);

    const payload = await this.client.request<SpringBootAuthTokenPayload>(
      '/api/v1/auth/signup',
      {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          email,
          password,
          deviceLabel: this.resolveDeviceLabel(),
          platform: 'WEB',
        }),
      }
    );

    this.client.setSession(
      payload.accessToken,
      payload.refreshToken ?? null,
      payload.identity
    );
    return payload.identity;
  }

  async signInWithGoogle(): Promise<PrivateIdentityDTO> {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Configure Google Sign-In OAuth verification on the Spring Boot backend to use Google login.'
    );
  }

  async completeAgeAndConsents(
    input: AgeAndConsentInput
  ): Promise<PrivateIdentityDTO> {
    assertAtLeast18(input.dateOfBirthIso);
    for (const required of REQUIRED_CONSENTS) {
      if (!input.acceptedConsents.includes(required)) {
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

    if (input.profilePhotoBlob || input.coverPhotoBlob) {
      // Send multipart/form-data payload to /api/v1/auth/onboarding.
      const formData = new FormData();
      if (input.profilePhotoBlob) {
        formData.append(
          'profile_photo',
          input.profilePhotoBlob,
          input.profilePhotoFilename || 'profile.webp'
        );
      }
      if (input.coverPhotoBlob) {
        formData.append(
          'cover_photo',
          input.coverPhotoBlob,
          input.coverPhotoFilename || 'cover.webp'
        );
      }
      if (input.voiceAudioBlob) {
        formData.append(
          'voice_audio',
          input.voiceAudioBlob,
          input.voiceAudioFilename || 'voice_verification.webm'
        );
      }
      if (input.expectedLine) {
        formData.append('expected_line', input.expectedLine);
      }
      formData.append('dateOfBirthIso', input.dateOfBirthIso);
      formData.append('acceptedConsents', JSON.stringify(input.acceptedConsents));
      formData.append('consentVersion', input.consentVersion);
      if (input.displayName) formData.append('displayName', input.displayName);
      if (input.gender) formData.append('gender', input.gender);
      if (input.genderCustom) formData.append('genderCustom', input.genderCustom);
      if (input.interestedIn) formData.append('interestedIn', input.interestedIn);
      if (input.location) formData.append('location', input.location);
      if (input.city) formData.append('city', input.city);
      if (input.intention) formData.append('intention', input.intention);
      if (input.interests) {
        formData.append('interests', JSON.stringify(input.interests));
      }

      const identity = await this.client.request<PrivateIdentityDTO>(
        '/api/v1/auth/onboarding',
        {
          method: 'POST',
          body: formData,
        }
      );
      this.client.setIdentity(identity);
      return identity;
    }

    const identity = await this.client.request<PrivateIdentityDTO>(
      '/api/v1/auth/onboarding',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
    this.client.setIdentity(identity);
    return identity;
  }

  async listActiveSessions(): Promise<DeviceSessionDTO[]> {
    if (!this.client.getAccessToken()) {
      return [];
    }
    return this.client.request<DeviceSessionDTO[]>('/api/v1/auth/sessions', {
      method: 'GET',
    });
  }

  async signOut(): Promise<void> {
    try {
      if (this.client.getAccessToken()) {
        await this.client.request<void>('/api/v1/auth/signout', {
          method: 'POST',
        });
      }
    } finally {
      this.client.clearSession();
    }
  }

  async signOutAllDevices(): Promise<void> {
    try {
      if (this.client.getAccessToken()) {
        await this.client.request<void>('/api/v1/auth/signout-all', {
          method: 'POST',
        });
      }
    } finally {
      this.client.clearSession();
    }
  }

  private resolveDeviceLabel(): string {
    if (typeof navigator === 'undefined') return 'Web Browser';
    return navigator.userAgent.includes('Mobile')
      ? 'Mobile Web Browser'
      : 'Desktop Web Browser';
  }
}
