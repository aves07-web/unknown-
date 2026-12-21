import { DomainError, DomainErrorCode } from './errors';
import {
  AnonymousQueuePreferencesDTO,
  AnonymousTextMessageOptions,
  DiscoveryPreferencesDTO,
  SafetyReportReason,
  UpsertProfileInput,
  resolveBangladeshCity,
} from './models';

export const MIN_LEGAL_AGE = 18;
export const MAX_AGE = 99;
export const MAX_BIO_LENGTH = 300;
export const MAX_PROMPT_ANSWER_LENGTH = 200;
export const MAX_PROMPTS_PER_PROFILE = 3;
export const MAX_INTERESTS_PER_PROFILE = 10;
export const MAX_CUSTOM_INTEREST_LENGTH = 24;
export const MAX_PHOTOS_PER_PROFILE = 4;
export const MAX_COMPRESSED_PHOTO_BYTES = 500 * 1024;
export const MAX_CHAT_MESSAGE_LENGTH = 1000;
export const MATCH_PROMPT_DELAY_MS = 5 * 60 * 1000;

const EMAIL_OR_URL_PATTERN =
  /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(https?:\/\/\S+)|(www\.\S+)/i;
const PHONE_DIGITS_PATTERN = /(\+?\d[\d\s\-()]{6,}\d)/;

export function calculateAgeFromIsoDob(
  dobIso: string,
  referenceDate: Date = new Date()
): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso.trim());
  if (!match) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Date of birth must use YYYY-MM-DD format.',
      { field: 'dateOfBirthIso' }
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dob = new Date(Date.UTC(year, month - 1, day));

  if (
    Number.isNaN(dob.getTime()) ||
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month - 1 ||
    dob.getUTCDate() !== day
  ) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Date of birth is not a valid calendar date.',
      { field: 'dateOfBirthIso' }
    );
  }

  let age = referenceDate.getUTCFullYear() - year;
  const monthDiff = referenceDate.getUTCMonth() + 1 - month;
  const dayDiff = referenceDate.getUTCDate() - day;
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    age -= 1;
  }
  return age;
}

export function assertAtLeast18(
  dobIso: string,
  referenceDate: Date = new Date()
): number {
  const age = calculateAgeFromIsoDob(dobIso, referenceDate);
  if (age < MIN_LEGAL_AGE) {
    throw new DomainError(
      DomainErrorCode.AGE_VERIFICATION_REQUIRED,
      'You must be at least 18 years old to use Alap.',
      { field: 'dateOfBirthIso' }
    );
  }
  if (age > 110) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Please enter a valid date of birth.',
      { field: 'dateOfBirthIso' }
    );
  }
  return age;
}

export function validateEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailPattern.test(normalized) || normalized.length > 254) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Please enter a valid email address.',
      { field: 'email' }
    );
  }
  return normalized;
}

export function validatePassword(password: string): string {
  if (password.length < 8 || password.length > 128) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Password must be between 8 and 128 characters.',
      { field: 'password' }
    );
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Password must include at least one letter and one number.',
      { field: 'password' }
    );
  }
  return password;
}

export function validatePseudonym(pseudonym: string): string {
  const trimmed = pseudonym.trim();
  if (trimmed.length < 2 || trimmed.length > 24) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Pseudonym must be between 2 and 24 characters.',
      { field: 'pseudonym' }
    );
  }
  if (EMAIL_OR_URL_PATTERN.test(trimmed) || PHONE_DIGITS_PATTERN.test(trimmed)) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Pseudonym cannot contain contact details, phone numbers, or links.',
      { field: 'pseudonym' }
    );
  }
  return trimmed;
}

export function sanitizeInterestsList(interests: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const raw of interests) {
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed) continue;
    if (trimmed.length > MAX_CUSTOM_INTEREST_LENGTH) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        `Each interest must be ${MAX_CUSTOM_INTEREST_LENGTH} characters or fewer.`,
        { field: 'interests' }
      );
    }
    if (EMAIL_OR_URL_PATTERN.test(trimmed) || PHONE_DIGITS_PATTERN.test(trimmed)) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Interests cannot contain contact details or links.',
        { field: 'interests' }
      );
    }
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    cleaned.push(trimmed);
  }

  if (cleaned.length > MAX_INTERESTS_PER_PROFILE) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      `Select up to ${MAX_INTERESTS_PER_PROFILE} interests.`,
      { field: 'interests' }
    );
  }

  return cleaned;
}

export function validateBio(rawBio: string): string {
  const bio = rawBio.trim();

  if (bio.length > MAX_BIO_LENGTH) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      `Bio must be ${MAX_BIO_LENGTH} characters or fewer.`,
      { field: 'bio' }
    );
  }

  if (EMAIL_OR_URL_PATTERN.test(bio) || PHONE_DIGITS_PATTERN.test(bio)) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Bio cannot contain phone numbers, email addresses, or external links.',
      { field: 'bio' }
    );
  }

  return bio;
}

export function validateProfileInput(
  input: UpsertProfileInput
): UpsertProfileInput {
  const displayName = validatePseudonym(input.displayName);
  const bio = validateBio(input.bio);

  let genderCustom: string | undefined;
  if (input.gender === 'CUSTOM') {
    const trimmedCustom = (input.genderCustom ?? '').trim();
    if (trimmedCustom.length < 1 || trimmedCustom.length > 32) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Enter a custom gender label between 1 and 32 characters.',
        { field: 'genderCustom' }
      );
    }
    if (
      EMAIL_OR_URL_PATTERN.test(trimmedCustom) ||
      PHONE_DIGITS_PATTERN.test(trimmedCustom)
    ) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Gender label cannot contain contact details or links.',
        { field: 'genderCustom' }
      );
    }
    genderCustom = trimmedCustom;
  }

  const trimmedLocation = (input.location ?? '').trim();
  if (trimmedLocation.length > 64) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Location must be 64 characters or fewer.',
      { field: 'location' }
    );
  }
  if (
    trimmedLocation &&
    (EMAIL_OR_URL_PATTERN.test(trimmedLocation) ||
      PHONE_DIGITS_PATTERN.test(trimmedLocation))
  ) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Location cannot contain contact details or links.',
      { field: 'location' }
    );
  }

  const resolvedLocation = trimmedLocation || input.city;
  const resolvedCity = resolveBangladeshCity(resolvedLocation);
  const sanitizedInterests = sanitizeInterestsList(input.interests);

  if (input.prompts.length > MAX_PROMPTS_PER_PROFILE) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      `You can select up to ${MAX_PROMPTS_PER_PROFILE} prompts.`,
      { field: 'prompts' }
    );
  }

  const sanitizedPrompts = input.prompts.map((p) => {
    const answer = p.answer.trim();
    if (answer.length === 0 || answer.length > MAX_PROMPT_ANSWER_LENGTH) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        `Prompt answers must be between 1 and ${MAX_PROMPT_ANSWER_LENGTH} characters.`,
        { field: 'prompts' }
      );
    }
    return { ...p, answer };
  });

  if (input.languages.length === 0) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Select at least one preferred language.',
      { field: 'languages' }
    );
  }

  return {
    ...input,
    displayName,
    genderCustom,
    city: resolvedCity,
    location: resolvedLocation,
    bio,
    intention: input.intention,
    interests: sanitizedInterests,
    area: input.area?.trim() || undefined,
    prompts: sanitizedPrompts,
  };
}

export function validateDiscoveryPreferences(
  prefs: DiscoveryPreferencesDTO
): DiscoveryPreferencesDTO {
  if (
    !Number.isInteger(prefs.minAge) ||
    !Number.isInteger(prefs.maxAge) ||
    prefs.minAge < MIN_LEGAL_AGE ||
    prefs.maxAge > MAX_AGE ||
    prefs.minAge > prefs.maxAge
  ) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      `Age range must be between ${MIN_LEGAL_AGE} and ${MAX_AGE}.`,
      { field: 'ageRange' }
    );
  }
  if (prefs.cities.length === 0) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Select at least one city in Bangladesh.',
      { field: 'cities' }
    );
  }
  return {
    ...prefs,
    intentionFilter: prefs.intentionFilter ?? 'ALL',
  };
}

export function validateAnonymousQueuePreferences(
  prefs: AnonymousQueuePreferencesDTO
): AnonymousQueuePreferencesDTO {
  if (
    !Number.isInteger(prefs.minAge) ||
    !Number.isInteger(prefs.maxAge) ||
    prefs.minAge < MIN_LEGAL_AGE ||
    prefs.maxAge > MAX_AGE ||
    prefs.minAge > prefs.maxAge
  ) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      `Age range must be between ${MIN_LEGAL_AGE} and ${MAX_AGE}.`,
      { field: 'ageRange' }
    );
  }
  return prefs;
}

export function validateChatMessageBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length === 0) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Message cannot be empty.',
      { field: 'body' }
    );
  }
  if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      `Message must be ${MAX_CHAT_MESSAGE_LENGTH} characters or fewer.`,
      { field: 'body' }
    );
  }
  return trimmed;
}

const ANON_INLINE_IMAGE_PATTERN =
  /(data:image\/[a-z0-9.+-]+;base64,|!\[[^\]]*\]\([^)]+\)|<img\b[^>]*>)/i;

export function validateAnonymousTextOnlyMessage(
  body: string,
  options?: AnonymousTextMessageOptions | Record<string, unknown>
): string {
  if (options && typeof options === 'object') {
    const opt = options as Record<string, unknown>;
    const hasMediaPayload =
      Boolean(opt.media) ||
      Boolean(opt.mediaUrl) ||
      (Array.isArray(opt.mediaUrls) && opt.mediaUrls.length > 0) ||
      Boolean(opt.image) ||
      Boolean(opt.imageUrl) ||
      Boolean(opt.attachment) ||
      (Array.isArray(opt.attachments) && opt.attachments.length > 0) ||
      Boolean(opt.mimeType);

    if (hasMediaPayload) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Anonymous sessions are strictly text-only and do not support photos or media.',
        { field: 'body' }
      );
    }
  }

  const trimmed = validateChatMessageBody(body);
  if (ANON_INLINE_IMAGE_PATTERN.test(trimmed)) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Anonymous sessions are strictly text-only and do not support photos or media.',
      { field: 'body' }
    );
  }

  return trimmed;
}

export function validateImageUploadInput(
  mimeType: string,
  byteSize: number
): void {
  const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (!allowed.includes(mimeType.toLowerCase())) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Only JPG, PNG, and WebP images are supported.',
      { field: 'photo' }
    );
  }
  const maxRawBytes = 15 * 1024 * 1024;
  if (byteSize <= 0 || byteSize > maxRawBytes) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Image must be smaller than 15 MB before compression.',
      { field: 'photo' }
    );
  }
}

export function validateReportDetails(
  _reason?: SafetyReportReason,
  details?: string
): string {
  const trimmed = (details ?? '').trim();
  if (trimmed.length > 500) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Report details must be 500 characters or fewer.',
      { field: 'details' }
    );
  }
  return trimmed;
}

export function validateModerationActionReason(reason: string): string {
  const trimmed = reason.trim();
  if (trimmed.length < 4 || trimmed.length > 300) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Moderation audit reason must be between 4 and 300 characters.',
      { field: 'reason' }
    );
  }
  return trimmed;
}

const SAFE_RASTER_DATA_URI =
  /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeImageSrc(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:') || SAFE_RASTER_DATA_URI.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function sanitizeImageSrc(url?: string | null): string | null {
  return isSafeImageSrc(url) ? url!.trim() : null;
}

