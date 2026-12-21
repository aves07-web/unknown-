import {
  AnonymousMessageDTO,
  AnonymousQueuePreferencesDTO,
  AnonymousQueueTicketDTO,
  AnonymousSessionDTO,
  AnonymousTextMessageOptions,
  AppLocale,
  AppStoreVerifyTransactionInput,
  ApplyModerationActionInput,
  AuditEventDTO,
  BangladeshCity,
  BillingEntitlementDTO,
  BlockEntryDTO,
  ConsentType,
  DeviceSessionDTO,
  DiscoveryCardDTO,
  DiscoveryLikeQuotaDTO,
  DiscoveryPreferencesDTO,
  GenderIdentity,
  GooglePlayVerifyPurchaseInput,
  InterestPreference,
  LikeResultDTO,
  MatchDTO,
  MatchMessageDTO,
  ModerationReportItemDTO,
  ModerationReportStatus,
  OnboardingDraftDTO,
  PagedResult,
  PrivacySettingsDTO,
  PrivateIdentityDTO,
  PublicProfileDTO,
  PushDeviceRegistrationDTO,
  PushPlatform,
  RelationshipIntention,
  SafetyReportInput,
  SafetyReportReceiptDTO,
  UploadedPhotoDTO,
  UpsertProfileInput,
  VoiceCallScope,
  VoiceCallSessionDTO,
  VoiceQuotaDTO,
  VoiceSignalPayload,
} from '../domain';

export type UnsubscribeFn = () => void;

export interface EmailPasswordInput {
  email: string;
  password: string;
}

export interface AgeAndConsentInput {
  dateOfBirthIso: string;
  acceptedConsents: ConsentType[];
  consentVersion: string;
  displayName?: string;
  gender?: GenderIdentity;
  genderCustom?: string;
  interestedIn?: InterestPreference;
  location?: string;
  city?: BangladeshCity;
  intention?: RelationshipIntention;
  bio?: string;
  interests?: string[];
  profilePhotoBlob?: Blob;
  profilePhotoMimeType?: 'image/webp' | 'image/jpeg';
  profilePhotoFilename?: string;
  coverPhotoBlob?: Blob;
  coverPhotoMimeType?: 'image/webp' | 'image/jpeg';
  coverPhotoFilename?: string;
  galleryPhotoBlobs?: Array<{
    blob: Blob;
    mimeType: 'image/webp' | 'image/jpeg';
    filename?: string;
  }>;
  voiceAudioBlob?: Blob;
  voiceAudioFilename?: string;
  expectedLine?: string;
}

/**
 * Handles authentication, 18+ eligibility, explicit consent capture,
 * active device sessions, and strict private-identity retrieval.
 */
export interface AuthRepository {
  getCurrentIdentity(): Promise<PrivateIdentityDTO | null>;
  getOwnPublicProfileSnapshot(): Promise<PublicProfileDTO | null>;
  onAuthStateChanged(
    listener: (identity: PrivateIdentityDTO | null) => void
  ): UnsubscribeFn;
  signInWithEmail(input: EmailPasswordInput): Promise<PrivateIdentityDTO>;
  createAccountWithEmail(input: EmailPasswordInput): Promise<PrivateIdentityDTO>;
  signInWithGoogle(): Promise<PrivateIdentityDTO | null>;
  getOnboardingDraft(): Promise<OnboardingDraftDTO | null>;
  saveOnboardingDraft(draft: OnboardingDraftDTO): Promise<void>;
  clearOnboardingDraft(): Promise<void>;
  completeAgeAndConsents(
    input: AgeAndConsentInput
  ): Promise<PrivateIdentityDTO>;
  listActiveSessions(): Promise<DeviceSessionDTO[]>;
  signOut(): Promise<void>;
  signOutAllDevices(): Promise<void>;
}

/**
 * Handles the user's own pseudonymous public profile, discovery preferences,
 * privacy visibility toggles, and bounded photo storage.
 */
export interface ProfileRepository {
  getOwnPublicProfile(): Promise<PublicProfileDTO | null>;
  getPublicProfileById(profileId: string): Promise<PublicProfileDTO>;
  upsertOwnProfile(input: UpsertProfileInput): Promise<PublicProfileDTO>;
  getDiscoveryPreferences(): Promise<DiscoveryPreferencesDTO>;
  updateDiscoveryPreferences(
    prefs: DiscoveryPreferencesDTO
  ): Promise<DiscoveryPreferencesDTO>;
  updatePrivacySettings(
    settings: Partial<PrivacySettingsDTO>
  ): Promise<PrivacySettingsDTO>;
  uploadProfilePhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    orderIndex: number,
    originalFilename?: string
  ): Promise<UploadedPhotoDTO>;
  replaceProfilePhoto(
    photoId: string,
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<UploadedPhotoDTO>;
  uploadCoverPhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<PublicProfileDTO>;
  removeCoverPhoto(): Promise<PublicProfileDTO>;
  uploadAvatarPhoto(
    compressedBlob: Blob,
    mimeType: 'image/webp' | 'image/jpeg',
    originalFilename?: string
  ): Promise<PublicProfileDTO>;
  removeAvatarPhoto(): Promise<PublicProfileDTO>;
  refreshPhotoModerationStatus(photoId: string): Promise<UploadedPhotoDTO>;
  deleteProfilePhoto(photoId: string): Promise<void>;
  setPreferredLocale(locale: AppLocale): Promise<void>;
}

/**
 * Bounded discovery feed and idempotent like/pass actions.
 */
export interface DiscoveryRepository {
  fetchDiscoveryBatch(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<DiscoveryCardDTO>>;
  getDailyLikeQuota(): Promise<DiscoveryLikeQuotaDTO>;
  sendLike(targetProfileId: string): Promise<LikeResultDTO>;
  passProfile(targetProfileId: string): Promise<void>;
}

/**
 * Mutual matches derived from discovery likes or anonymous mutual reveals.
 */
export interface MatchRepository {
  listMatches(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchDTO>>;
  getMatchById(matchId: string): Promise<MatchDTO>;
  setMatchPhotoVisibility(
    matchId: string,
    visible: boolean
  ): Promise<MatchDTO>;
  unmatch(matchId: string): Promise<void>;
  subscribeMatchUpdates(
    listener: (matches: MatchDTO[]) => void
  ): UnsubscribeFn;
}

/**
 * Preference-matched Anonymous Introduction Queue,
 * server-authoritative elapsed tracking, and mutual conversion to Match Chat.
 */
export interface SessionRepository {
  getQueuePreferences(): Promise<AnonymousQueuePreferencesDTO>;
  updateQueuePreferences(
    prefs: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueuePreferencesDTO>;
  enterQueue(
    prefs?: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueueTicketDTO>;
  leaveQueue(ticketId: string): Promise<void>;
  getActiveQueueTicket(): Promise<AnonymousQueueTicketDTO | null>;
  subscribeQueueTicket(
    ticketId: string,
    listener: (ticket: AnonymousQueueTicketDTO) => void
  ): UnsubscribeFn;
  getActiveSession(): Promise<AnonymousSessionDTO | null>;
  getSessionById(sessionId: string): Promise<AnonymousSessionDTO | null>;
  subscribeSession(
    sessionId: string,
    listener: (session: AnonymousSessionDTO) => void
  ): UnsubscribeFn;
  requestReveal(sessionId: string): Promise<AnonymousSessionDTO>;
  respondToReveal(
    sessionId: string,
    accept: boolean
  ): Promise<AnonymousSessionDTO>;
  endSession(sessionId: string): Promise<AnonymousSessionDTO>;
}

/**
 * Ephemeral anonymous session messaging and persistent match messaging.
 *
 * Security & Storage Model:
 * - In transit: Protected by HTTPS/TLS (and WSS for Phase 2 WebSockets).
 * - At rest: Access-controlled database storage (Firestore rules in Phase 1 /
 *   PostgreSQL ACLs in Phase 2). Messages are NOT end-to-end encrypted (E2EE)
 *   so safety reporting snapshots and multi-device history remain supported.
 */
export interface ChatRepository {
  listMatchMessages(
    matchId: string,
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchMessageDTO>>;
  sendMatchMessage(
    matchId: string,
    body: string,
    clientMessageId?: string
  ): Promise<MatchMessageDTO>;
  markMatchRead(matchId: string, upToMessageId: string): Promise<void>;
  subscribeMatchMessages(
    matchId: string,
    listener: (messages: MatchMessageDTO[]) => void
  ): UnsubscribeFn;

  listAnonymousMessages(
    sessionId: string,
    limit: number
  ): Promise<AnonymousMessageDTO[]>;
  sendAnonymousMessage(
    sessionId: string,
    body: string,
    clientMessageId?: string,
    textOnlyOptions?: AnonymousTextMessageOptions
  ): Promise<AnonymousMessageDTO>;
  subscribeAnonymousMessages(
    sessionId: string,
    listener: (messages: AnonymousMessageDTO[]) => void
  ): UnsubscribeFn;
}

/**
 * WebRTC audio signaling, short-lived ICE/TURN minting,
 * and server-authoritative daily voice quota enforcement.
 */
export interface VoiceRepository {
  getVoiceQuota(): Promise<VoiceQuotaDTO>;
  startVoiceCall(
    scope: VoiceCallScope,
    targetId: string
  ): Promise<VoiceCallSessionDTO>;
  acceptVoiceCall(callId: string): Promise<VoiceCallSessionDTO>;
  rejectVoiceCall(callId: string): Promise<void>;
  endVoiceCall(callId: string): Promise<void>;
  sendSignal(callId: string, signal: VoiceSignalPayload): Promise<void>;
  subscribeCallEvents(
    callId: string,
    listener: (
      session: VoiceCallSessionDTO,
      incomingSignals: VoiceSignalPayload[]
    ) => void
  ): UnsubscribeFn;
  subscribeIncomingCalls(
    listener: (incomingCall: VoiceCallSessionDTO | null) => void
  ): UnsubscribeFn;
}

/**
 * Safety controls (always free): bidirectional blocking, structured reporting,
 * full account + data deletion, and role-gated moderation queue/audit log.
 */
export interface SafetyRepository {
  blockTarget(
    targetType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION',
    targetId: string
  ): Promise<BlockEntryDTO>;
  unblock(blockId: string): Promise<void>;
  listBlocks(): Promise<BlockEntryDTO[]>;
  submitReport(input: SafetyReportInput): Promise<SafetyReportReceiptDTO>;
  requestAccountDeletion(confirmationPhrase: string): Promise<void>;

  // Role-gated MODERATOR operations (always throw FORBIDDEN for ordinary USERs)
  listModerationQueue(
    status?: ModerationReportStatus
  ): Promise<ModerationReportItemDTO[]>;
  applyModerationAction(
    input: ApplyModerationActionInput
  ): Promise<AuditEventDTO>;
  listAuditEvents(limit?: number): Promise<AuditEventDTO[]>;
}

/**
 * Server-authoritative subscription verification (Google Play Billing &
 * Apple App Store Server API) and privacy-safe push device registration.
 */
export interface BillingRepository {
  getEntitlement(): Promise<BillingEntitlementDTO>;
  verifyGooglePlayPurchase(
    input: GooglePlayVerifyPurchaseInput
  ): Promise<BillingEntitlementDTO>;
  verifyAppStoreTransaction(
    input: AppStoreVerifyTransactionInput
  ): Promise<BillingEntitlementDTO>;
  registerPushToken(
    platform: PushPlatform,
    token: string
  ): Promise<PushDeviceRegistrationDTO>;
  revokePushTokens(): Promise<void>;
}

export interface RepositoryBundle {
  auth: AuthRepository;
  profile: ProfileRepository;
  discovery: DiscoveryRepository;
  matches: MatchRepository;
  sessions: SessionRepository;
  chat: ChatRepository;
  voice: VoiceRepository;
  safety: SafetyRepository;
  billing: BillingRepository;
}
