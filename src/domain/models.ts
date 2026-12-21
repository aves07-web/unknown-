export enum DataClassification {
  PUBLIC_PROFILE = 'PUBLIC_PROFILE',
  PRIVATE_IDENTITY = 'PRIVATE_IDENTITY',
  EPHEMERAL_ANONYMOUS_SESSION = 'EPHEMERAL_ANONYMOUS_SESSION',
  MODERATION_EVIDENCE = 'MODERATION_EVIDENCE',
  BILLING_ENTITLEMENTS = 'BILLING_ENTITLEMENTS',
}

export type AppLocale = 'en' | 'bn';

export type GenderIdentity = 'WOMAN' | 'MAN' | 'NON_BINARY' | 'CUSTOM';

export type InterestPreference = 'WOMEN' | 'MEN' | 'EVERYONE';

export type BangladeshCity =
  | 'Dhaka'
  | 'Chattogram'
  | 'Khulna'
  | 'Sylhet'
  | 'Rajshahi'
  | 'Barishal'
  | 'Rangpur'
  | 'Mymensingh'
  | 'Gazipur'
  | 'Narayanganj'
  | 'Cumilla'
  | "Cox's Bazar";

export const BANGLADESH_CITIES: BangladeshCity[] = [
  'Dhaka',
  'Chattogram',
  'Khulna',
  'Sylhet',
  'Rajshahi',
  'Barishal',
  'Rangpur',
  'Mymensingh',
  'Gazipur',
  'Narayanganj',
  'Cumilla',
  "Cox's Bazar",
];

export const BANGLADESH_DISTRICTS: string[] = [
  ...BANGLADESH_CITIES,
  'Savar',
  'Bogura',
  'Jashore',
  'Dinajpur',
  'Tangail',
  'Brahmanbaria',
  'Feni',
  'Pabna',
  'Kushtia',
  'Noakhali',
  'Faridpur',
  'Sirajganj',
  'Satkhira',
  'Jamalpur',
  'Kishoreganj',
  'Narsingdi',
  'Habiganj',
  'Moulvibazar',
  'Rangamati',
  'Bandarban',
  'Khagrachhari',
  'Chandpur',
  'Manikganj',
  'Munshiganj',
];

export function resolveBangladeshCity(location?: string | null): BangladeshCity {
  const normalized = (location ?? '').trim().toLowerCase();
  if (!normalized) return 'Dhaka';
  const exact = BANGLADESH_CITIES.find(
    (c) => c.toLowerCase() === normalized
  );
  if (exact) return exact;
  if (normalized.includes('chittagong') || normalized.includes('chattogram')) {
    return 'Chattogram';
  }
  if (normalized.includes('savar') || normalized.includes('uttara') || normalized.includes('dhanmondi') || normalized.includes('mirpur') || normalized.includes('gulshan') || normalized.includes('banani')) {
    return 'Dhaka';
  }
  if (normalized.includes('comilla') || normalized.includes('cumilla')) {
    return 'Cumilla';
  }
  if (normalized.includes('barisal') || normalized.includes('barishal')) {
    return 'Barishal';
  }
  if (normalized.includes('jessore')) {
    return 'Khulna';
  }
  if (normalized.includes('cox')) {
    return "Cox's Bazar";
  }
  return 'Dhaka';
}

export const INTEREST_CATALOG = [
  'books',
  'tea_coffee',
  'photography',
  'music',
  'cinema',
  'cricket',
  'travel',
  'cooking',
  'art_design',
  'tech',
  'fitness',
  'board_games',
] as const;

export type InterestTag = (typeof INTEREST_CATALOG)[number];

export function isPresetInterestTag(tag: string): tag is InterestTag {
  return (INTEREST_CATALOG as readonly string[]).includes(tag);
}

export function formatInterestLabel(
  tag: string,
  t: (key: string) => string
): string {
  if (isPresetInterestTag(tag)) {
    return t(`profile.interestTags.${tag}`);
  }
  return tag;
}

export function formatLocationLabel(
  profile: { city: BangladeshCity; location?: string },
  t: (key: string) => string
): string {
  const customLoc = profile.location?.trim();
  if (customLoc) {
    const matched = BANGLADESH_CITIES.find(
      (c) => c.toLowerCase() === customLoc.toLowerCase()
    );
    return matched ? t(`profile.cities.${matched}`) : customLoc;
  }
  return t(`profile.cities.${profile.city}`);
}

export function formatGenderLabel(
  profile: { gender: GenderIdentity; genderCustom?: string },
  t: (key: string) => string
): string {
  if (profile.gender === 'CUSTOM' && profile.genderCustom?.trim()) {
    return profile.genderCustom.trim();
  }
  return t(`profile.genderOptions.${profile.gender}`);
}

export type RelationshipIntention =
  | 'SERIOUS'
  | 'CASUAL'
  | 'NEW_FRIENDS'
  | 'FIGURING_IT_OUT';

export const RELATIONSHIP_INTENTIONS: RelationshipIntention[] = [
  'SERIOUS',
  'CASUAL',
  'NEW_FRIENDS',
  'FIGURING_IT_OUT',
];

export type DiscoveryIntentionFilter = RelationshipIntention | 'ALL';

export type PhotoVisibilityMode = 'PUBLIC' | 'MATCHED_ONLY';

export type PhotoModerationStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';

export type ConsentType =
  | 'TERMS'
  | 'PRIVACY_POLICY'
  | 'COMMUNITY_STANDARDS_18_PLUS'
  | 'AGE_18_PLUS'
  | 'TERMS_AND_PRIVACY'
  | 'SAFETY_CONDUCT'
  | 'ANONYMOUS_MODE_RULES';

export interface ConsentRecord {
  type: ConsentType;
  version: string;
  acceptedAtIso: string;
}

export type AccountStatus =
  | 'PENDING_AGE_CONSENT'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'DELETION_REQUESTED';

export interface AgeAssuranceHookDTO {
  tier: 'SELF_DECLARED_DOB';
  verified18Plus: boolean;
  requiresStrongerAssuranceBeforeStoreLaunch: boolean;
  storeComplianceNote: string;
}

export interface DeviceSessionDTO {
  sessionId: string;
  deviceLabel: string;
  platform: 'WEB' | 'ANDROID' | 'IOS';
  createdAtIso: string;
  lastActiveAtIso: string;
  isCurrent: boolean;
}

export interface PrivacySettingsDTO {
  discoveryVisible: boolean;
  photoVisibility: PhotoVisibilityMode;
  blurPhotosUntilMatched?: boolean;
  anonymousQueueEnabled: boolean;
  showCityArea: boolean;
  readReceiptsEnabled: boolean;
  preferredLocale: AppLocale;
}

export type UserRole = 'USER' | 'MODERATOR' | 'ADMIN';

export function isModerationAdminRole(role?: UserRole | null): boolean {
  return role === 'ADMIN' || role === 'MODERATOR';
}

/**
 * PRIVATE_IDENTITY: Strictly restricted to the authenticated owner.
 * Must NEVER be embedded in PublicProfileDTO, DiscoveryCardDTO,
 * MatchDTO, or AnonymousSessionDTO.
 */
export interface PrivateIdentityDTO {
  uid: string;
  role: UserRole;
  publicProfileId: string | null;
  email: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  birthdate?: string | null;
  accountStatus: AccountStatus;
  is18PlusVerified: boolean;
  onboardingCompleted: boolean;
  onboardingComplete?: boolean;
  consentTimestamps: Partial<Record<ConsentType, string>>;
  consents: ConsentRecord[];
  ageAssurance: AgeAssuranceHookDTO;
  activeSessions: DeviceSessionDTO[];
  sessionEpoch: number;
  privacySettings: PrivacySettingsDTO;
  createdAt: string;
  updatedAt: string;
}

export interface ProfilePromptDTO {
  promptId: string;
  questionKey: string;
  answer: string;
}

export type LastActiveBucket = 'RECENT' | 'TODAY' | 'THIS_WEEK' | 'AWAY';

export interface ProfilePhotoDTO {
  photoId: string;
  url: string;
  orderIndex: number;
  moderationStatus: PhotoModerationStatus;
  rejectionReason?: string;
  uploadedAtIso: string;
}

export type ProfilePhoto = ProfilePhotoDTO;

export type ProfilePhotoSlotRole = 'GALLERY' | 'AVATAR' | 'COVER';

/**
 * PUBLIC_PROFILE: Pseudonymous public dating representation.
 * Uses a separate opaque profileId and computed integer age only (never exact DOB or uid).
 * Unapproved photos are never exposed to other members.
 */
export interface PublicProfileDTO {
  profileId: string;
  displayName: string;
  age: number;
  gender: GenderIdentity;
  genderCustom?: string;
  interestedIn: InterestPreference;
  intention?: RelationshipIntention;
  city: BangladeshCity;
  location?: string;
  area?: string;
  bio: string;
  interests: string[];
  prompts: ProfilePromptDTO[];
  coverPhotoUrl?: string;
  avatarUrl?: string;
  galleryPhotos: ProfilePhoto[];
  photos: ProfilePhotoDTO[];
  photoUrls: string[];
  languages: AppLocale[];
  visibilitySettings: PrivacySettingsDTO;
  isVerified18Plus: boolean;
  lastActiveBucket: LastActiveBucket;
}

export interface DiscoveryPreferencesDTO {
  minAge: number;
  maxAge: number;
  interestedIn: InterestPreference;
  cities: BangladeshCity[];
  anonymousQueueEnabled: boolean;
  intentionFilter?: DiscoveryIntentionFilter;
}

export interface UpsertProfileInput {
  displayName: string;
  gender: GenderIdentity;
  genderCustom?: string;
  interestedIn: InterestPreference;
  intention?: RelationshipIntention;
  city: BangladeshCity;
  location?: string;
  area?: string;
  bio: string;
  interests: string[];
  prompts: ProfilePromptDTO[];
  languages: AppLocale[];
}

export interface UploadedPhotoDTO {
  photoId: string;
  url: string;
  orderIndex: number;
  moderationStatus: PhotoModerationStatus;
  rejectionReason?: string;
  uploadedAtIso: string;
}

export interface DiscoveryCardDTO {
  profile: PublicProfileDTO;
  compatibilityHints: string[];
}

export interface DiscoveryLikeQuotaDTO {
  tier: EntitlementTier;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  isUnlimited: boolean;
  resetsAtIso: string;
}

export interface LikeResultDTO {
  likeId: string;
  targetProfileId: string;
  outcome: 'LIKED' | 'MATCHED';
  matchId?: string;
  matchedAtIso?: string;
  quota?: DiscoveryLikeQuotaDTO;
}

export type MatchSource = 'DISCOVERY' | 'ANONYMOUS_REVEAL';

export interface MatchDTO {
  matchId: string;
  peerProfile: PublicProfileDTO;
  source: MatchSource;
  matchedAtIso: string;
  lastMessagePreview?: string;
  lastMessageAtIso?: string;
  unreadCount: number;
  sharedInterests?: string[];
  sharedCity?: BangladeshCity | null;
  myPhotoVisible?: boolean;
  peerPhotoVisible?: boolean;
}

export type QueueLanguagePreference = AppLocale | 'both';

export interface AnonymousQueuePreferencesDTO {
  interestedIn: InterestPreference;
  minAge: number;
  maxAge: number;
  language: QueueLanguagePreference;
}

export type QueueTicketStatus = 'QUEUED' | 'MATCHED' | 'CANCELLED' | 'EXPIRED';

export interface AnonymousQueueTicketDTO {
  ticketId: string;
  status: QueueTicketStatus;
  preferences: AnonymousQueuePreferencesDTO;
  queuedAtIso: string;
  expiresAtIso: string;
  matchedSessionId?: string;
}

export type AnonymousSessionStatus = 'ACTIVE' | 'REVEALED' | 'ENDED' | 'REPORTED';

export type AnonymousRevealState =
  | 'NONE'
  | 'SELF_REQUESTED'
  | 'PEER_REQUESTED'
  | 'MUTUAL_ACCEPTED'
  | 'DECLINED';

export interface AnonymousTextMessageOptions {
  media?: unknown;
  mediaUrl?: string | null;
  mediaUrls?: string[];
  image?: unknown;
  imageUrl?: string | null;
  attachment?: unknown;
  attachments?: unknown[];
  mimeType?: string | null;
}

/**
 * EPHEMERAL_ANONYMOUS_SESSION:
 * Strict privacy boundary: NEVER include peer's userId, profileId, displayName,
 * photos, city, email, or phone while status !== 'REVEALED'.
 * Peer identity fields (revealedMatchId, revealedPeerProfile) MUST remain
 * undefined until status === 'REVEALED' && revealState === 'MUTUAL_ACCEPTED'.
 */
export interface AnonymousSessionDTO {
  sessionId: string;
  selfAlias: string;
  peerAlias: string;
  status: AnonymousSessionStatus;
  revealState: AnonymousRevealState;
  startedAtIso: string;
  endedAtIso?: string;
  reportedAtIso?: string;
  lockedForReview?: boolean;
  matched?: boolean;
  serverNowIso: string;
  sharedInterests?: string[];
  revealedMatchId?: string;
  revealedPeerProfile?: PublicProfileDTO;
}

export interface AnonymousMessageDTO {
  messageId: string;
  clientMessageId?: string;
  sessionId: string;
  senderAlias: string;
  body: string;
  sentAtIso: string;
  isSelf: boolean;
  deliveryStatus?: MessageDeliveryStatus;
}

export type MessageDeliveryStatus = 'SENDING' | 'SENT' | 'FAILED';

export interface MatchMessageDTO {
  messageId: string;
  clientMessageId?: string;
  matchId: string;
  senderProfileId: string;
  body: string;
  sentAtIso: string;
  isSelf: boolean;
  deliveryStatus?: MessageDeliveryStatus;
  readAtIso?: string;
}

export type EntitlementTier = 'FREE' | 'PREMIUM';

export type SubscriptionState =
  | 'ACTIVE'
  | 'GRACE_PERIOD'
  | 'CANCELED'
  | 'EXPIRED'
  | 'REFUNDED';

export type BillingStoreProvider = 'NONE' | 'GOOGLE_PLAY' | 'APP_STORE';

/**
 * BILLING_ENTITLEMENTS: Server-authoritative entitlement & allowance snapshot.
 * Derived strictly server-side from Google Play Developer API or App Store
 * Server API records; never derived from client-side isPremium flags.
 */
export interface BillingEntitlementDTO {
  tier: EntitlementTier;
  status: SubscriptionState;
  provider: BillingStoreProvider;
  productId: string | null;
  validUntilIso: string | null;
  graceUntilIso?: string | null;
  autoRenewing: boolean;
  lastVerifiedAtIso: string | null;
  isSandbox: boolean;
  idempotencyKey?: string;
}

export interface GooglePlayVerifyPurchaseInput {
  packageName: string;
  subscriptionId: string;
  purchaseToken: string;
  idempotencyKey: string;
}

export interface AppStoreVerifyTransactionInput {
  bundleId: string;
  transactionId: string;
  originalTransactionId?: string;
  signedTransactionInfoJws?: string;
  environment: 'Production' | 'Sandbox';
  idempotencyKey: string;
}

export type PushPlatform = 'WEB' | 'ANDROID_FCM' | 'IOS_APNS';

export type PushEventType =
  | 'NEW_MATCH'
  | 'NEW_MESSAGE'
  | 'ANONYMOUS_SESSION_READY';

/**
 * Strictly generic lock-screen-safe payload.
 * Never carries sender display names, message excerpts, photos, or city data.
 */
export interface GenericPushPayloadDTO {
  eventType: PushEventType;
  title: string;
  body: string;
  deepLinkTab: 'matches' | 'anonymous';
  containsPii: false;
}

export interface PushDeviceRegistrationDTO {
  deviceId: string;
  platform: PushPlatform;
  registeredAtIso: string;
  active: boolean;
}

export interface VoiceQuotaDTO {
  tier: EntitlementTier;
  dailyLimitMinutes: number;
  usedTodayMinutes: number;
  remainingTodayMinutes: number;
  dailyLimitCalls: number;
  usedTodayCalls: number;
  maxCallDurationSeconds: number;
  resetsAtIso: string;
}

export interface IceServerDTO {
  urls: string[];
  username?: string;
  credential?: string;
  expiresAtIso: string;
}

export type VoiceCallScope = 'MATCH' | 'ANONYMOUS_SESSION';

export type VoiceCallStatus =
  | 'RINGING'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'ENDED'
  | 'REJECTED'
  | 'QUOTA_EXCEEDED';

export type VoiceCallDirection = 'OUTBOUND' | 'INBOUND';

export type VoiceCallEndedReason =
  | 'HANGUP'
  | 'REJECTED'
  | 'TIMEOUT'
  | 'BLOCKED'
  | 'FAILED';

export interface VoiceCallSessionDTO {
  callId: string;
  scope: VoiceCallScope;
  targetId: string;
  direction?: VoiceCallDirection;
  peerLabel?: string;
  status: VoiceCallStatus;
  endedReason?: VoiceCallEndedReason;
  iceServers: IceServerDTO[];
  maxDurationSeconds: number;
  startedAtIso?: string;
  connectedAtIso?: string;
  endedAtIso?: string;
}

export interface VoiceSignalPayload {
  signalId?: string;
  senderRole?: 'CALLER' | 'CALLEE';
  type: 'OFFER' | 'ANSWER' | 'ICE_CANDIDATE' | 'HANGUP';
  sdp?: string;
  candidateJson?: string;
  sentAtIso?: string;
}

export type SafetyReportReason =
  | 'UNSPECIFIED'
  | 'HARASSMENT'
  | 'THREATS_VIOLENCE'
  | 'SEXUAL_HARASSMENT'
  | 'NON_CONSENSUAL_CONTENT'
  | 'UNDERAGE_SUSPICION'
  | 'SCAM_FRAUD'
  | 'IMPERSONATION_OR_FAKE'
  | 'SPAM'
  | 'OTHER';

export interface SafetyReportInput {
  targetType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION' | 'MESSAGE';
  targetId: string;
  reason?: SafetyReportReason;
  details?: string;
}

export interface ModerationEvidenceMessageDTO {
  messageId?: string;
  senderId?: string;
  senderAlias?: string;
  senderRole: 'REPORTER' | 'REPORTED_MEMBER';
  bodyExcerpt: string;
  sentAtIso: string;
}

/**
 * MODERATION_EVIDENCE: For reported anonymous sessions, retains the full
 * message log (sender ID, timestamp, message text) while locking auto-deletion.
 */
export interface ModerationEvidenceDTO {
  evidenceId: string;
  sourceType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION' | 'MESSAGE';
  boundedMessages: ModerationEvidenceMessageDTO[];
  fullMessages?: ModerationEvidenceMessageDTO[];
  retentionExpiresAtIso: string;
  retentionDays: number;
}

export type ModerationReportStatus = 'OPEN' | 'RESOLVED';

export type ModerationActionType =
  | 'DELETE_CHAT_PERMANENTLY'
  | 'DISMISS'
  | 'WARN_USER'
  | 'HIDE_PHOTO'
  | 'SUSPEND_ACCOUNT';

export interface ModerationReportItemDTO {
  reportId: string;
  targetType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION' | 'MESSAGE';
  reporterId?: string;
  sessionId?: string;
  sessionStatus?: AnonymousSessionStatus;
  lockedForReview?: boolean;
  sessionMatched?: boolean;
  targetProfileId: string;
  targetLabel: string;
  reason: SafetyReportReason;
  details: string;
  status: ModerationReportStatus;
  submittedAtIso: string;
  evidence: ModerationEvidenceDTO;
  targetWarningsCount: number;
  targetPhotosHidden: boolean;
  targetSuspended: boolean;
  resolutionAction?: ModerationActionType;
  resolvedByAdminId?: string;
  resolvedAtIso?: string;
}

export interface ApplyModerationActionInput {
  reportId: string;
  action: ModerationActionType;
  reason: string;
}

export interface AuditEventDTO {
  auditId: string;
  actorId: string;
  targetId: string;
  reportId: string;
  action: ModerationActionType;
  reason: string;
  timestampIso: string;
}

/**
 * MODERATION_EVIDENCE: Write-only receipt returned to reporter.
 * Evidence snapshot is sealed server-side for safety review with strict retention.
 */
export interface SafetyReportReceiptDTO {
  reportId: string;
  submittedAtIso: string;
  status: 'RECEIVED';
  retentionDays: number;
}

export interface BlockEntryDTO {
  blockId: string;
  blockedLabel: string;
  createdAtIso: string;
}

export interface PagedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface OnboardingDraftPhotoDTO {
  photoId: string;
  dataUrl: string;
  mimeType: 'image/webp' | 'image/jpeg';
  filename: string;
  byteSize: number;
  width: number;
  height: number;
  orderIndex: number;
}

export interface OnboardingDraftDTO {
  uid: string;
  step: number;
  displayName: string;
  dob: string;
  termsAccepted: boolean;
  privacyAccepted: boolean;
  standardsAccepted: boolean;
  gender: GenderIdentity;
  genderCustom: string;
  interestedIn: InterestPreference;
  location: string;
  intention: RelationshipIntention;
  bio: string;
  interests: string[];
  avatarPhoto: OnboardingDraftPhotoDTO | null;
  coverPhoto: OnboardingDraftPhotoDTO | null;
  galleryPhotos: OnboardingDraftPhotoDTO[];
  updatedAtIso: string;
}

