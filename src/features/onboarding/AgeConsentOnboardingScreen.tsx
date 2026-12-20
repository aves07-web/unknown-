import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Image as ImageIcon,
  MapPin,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BANGLADESH_DISTRICTS,
  ConsentType,
  DomainErrorCode,
  GenderIdentity,
  InterestPreference,
  MAX_COMPRESSED_PHOTO_BYTES,
  RELATIONSHIP_INTENTIONS,
  RelationshipIntention,
  assertAtLeast18,
  calculateAgeFromIsoDob,
  isDomainError,
  resolveBangladeshCity,
  validatePseudonym,
} from '../../domain';
import { Button, Card, Input } from '../../components/ui';
import { useI18n } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { InterestPicker } from '../profile/InterestPicker';
import { processProfilePhotoForUpload } from '../profile/photoPipeline';

interface ReadyPhoto {
  blob: Blob;
  mimeType: 'image/webp' | 'image/jpeg';
  filename: string;
  previewUrl: string;
  byteSize: number;
  width: number;
  height: number;
}

const TOTAL_STEPS = 5;

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'AL';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function AgeConsentOnboardingScreen() {
  const { t } = useI18n();
  const { completeAgeAndConsents, signOut } = useAuth();

  const [step, setStep] = useState(1);

  // Step 1 — Basics
  const [displayName, setDisplayName] = useState('');
  const [dob, setDob] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [standardsAccepted, setStandardsAccepted] = useState(false);

  // Step 2 — Identity & Preference
  const [gender, setGender] = useState<GenderIdentity>('WOMAN');
  const [genderCustom, setGenderCustom] = useState('');
  const [interestedIn, setInterestedIn] =
    useState<InterestPreference>('EVERYONE');

  // Step 3 — Location & Intention
  const [location, setLocation] = useState('Dhaka');
  const [intention, setIntention] = useState<RelationshipIntention>('SERIOUS');

  // Step 4 — Profile Picture & Cover (skippable)
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [avatarPhoto, setAvatarPhoto] = useState<ReadyPhoto | null>(null);
  const [coverPhoto, setCoverPhoto] = useState<ReadyPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | undefined>();

  // Step 5 — Interests
  const [interests, setInterests] = useState<string[]>([]);

  // Inline errors
  const [stepError, setStepError] = useState<string | undefined>();
  const [nameError, setNameError] = useState<string | undefined>();
  const [dobError, setDobError] = useState<string | undefined>();
  const [genderCustomError, setGenderCustomError] = useState<
    string | undefined
  >();
  const [locationError, setLocationError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  // Revoke object URLs on unmount
  const avatarUrlRef = useRef<string | null>(null);
  const coverUrlRef = useRef<string | null>(null);
  useEffect(() => {
    avatarUrlRef.current = avatarPhoto?.previewUrl ?? null;
  }, [avatarPhoto]);
  useEffect(() => {
    coverUrlRef.current = coverPhoto?.previewUrl ?? null;
  }, [coverPhoto]);
  useEffect(() => {
    return () => {
      if (avatarUrlRef.current) URL.revokeObjectURL(avatarUrlRef.current);
      if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current);
    };
  }, []);

  const computedAge = useMemo(() => {
    if (!dob.trim()) return null;
    try {
      return calculateAgeFromIsoDob(dob);
    } catch {
      return null;
    }
  }, [dob]);

  const filteredDistricts = useMemo(() => {
    const query = location.trim().toLowerCase();
    if (!query) return BANGLADESH_DISTRICTS.slice(0, 8);
    const matches = BANGLADESH_DISTRICTS.filter((d) =>
      d.toLowerCase().includes(query)
    );
    return (matches.length > 0 ? matches : BANGLADESH_DISTRICTS).slice(0, 8);
  }, [location]);

  const handleImageSelected = async (
    kind: 'avatar' | 'cover',
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setPhotoError(undefined);
    setStepError(undefined);

    const allowedTypes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
    ];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      setPhotoError(t('onboarding.photoInvalidFormatError'));
      return;
    }

    if (kind === 'avatar') setAvatarBusy(true);
    else setCoverBusy(true);

    try {
      const processed = await processProfilePhotoForUpload(file);
      if (processed.byteSize >= MAX_COMPRESSED_PHOTO_BYTES) {
        setPhotoError(t('onboarding.photoTooLargeError'));
        return;
      }

      const ext = processed.mimeType === 'image/webp' ? 'webp' : 'jpg';
      const ready: ReadyPhoto = {
        blob: processed.blob,
        mimeType: processed.mimeType,
        filename: `${kind}.${ext}`,
        previewUrl: URL.createObjectURL(processed.blob),
        byteSize: processed.byteSize,
        width: processed.width,
        height: processed.height,
      };

      if (kind === 'avatar') {
        if (avatarPhoto?.previewUrl) {
          URL.revokeObjectURL(avatarPhoto.previewUrl);
        }
        setAvatarPhoto(ready);
      } else {
        if (coverPhoto?.previewUrl) {
          URL.revokeObjectURL(coverPhoto.previewUrl);
        }
        setCoverPhoto(ready);
      }
    } catch (err) {
      setPhotoError(
        isDomainError(err) ? err.message : t('onboarding.photoTooLargeError')
      );
    } finally {
      if (kind === 'avatar') setAvatarBusy(false);
      else setCoverBusy(false);
    }
  };

  const handleRemoveImage = (kind: 'avatar' | 'cover') => {
    setPhotoError(undefined);
    if (kind === 'avatar') {
      if (avatarPhoto?.previewUrl) {
        URL.revokeObjectURL(avatarPhoto.previewUrl);
      }
      setAvatarPhoto(null);
    } else {
      if (coverPhoto?.previewUrl) {
        URL.revokeObjectURL(coverPhoto.previewUrl);
      }
      setCoverPhoto(null);
    }
  };

  const validateCurrentStep = (): boolean => {
    setStepError(undefined);
    setNameError(undefined);
    setDobError(undefined);
    setGenderCustomError(undefined);
    setLocationError(undefined);

    if (step === 1) {
      try {
        validatePseudonym(displayName);
      } catch {
        setNameError(t('profile.validationDisplayName'));
        return false;
      }

      try {
        assertAtLeast18(dob);
      } catch (err) {
        if (
          isDomainError(err) &&
          err.code === DomainErrorCode.AGE_VERIFICATION_REQUIRED
        ) {
          setDobError(t('onboarding.underageError'));
        } else {
          setDobError(t('onboarding.invalidDobError'));
        }
        return false;
      }

      if (!termsAccepted || !privacyAccepted || !standardsAccepted) {
        setStepError(t('onboarding.consentRequiredError'));
        return false;
      }
      return true;
    }

    if (step === 2) {
      if (gender === 'CUSTOM') {
        const trimmed = genderCustom.trim();
        if (trimmed.length < 1 || trimmed.length > 32) {
          setGenderCustomError(t('onboarding.genderCustomError'));
          return false;
        }
      }
      return true;
    }

    if (step === 3) {
      const trimmedLoc = location.trim();
      if (trimmedLoc.length < 2 || trimmedLoc.length > 64) {
        setLocationError(t('onboarding.locationRequiredError'));
        return false;
      }
      return true;
    }

    return true;
  };

  const handleNext = () => {
    if (!validateCurrentStep()) return;
    setStep((prev) => Math.min(TOTAL_STEPS, prev + 1));
  };

  const handleBack = () => {
    setStepError(undefined);
    setStep((prev) => Math.max(1, prev - 1));
  };

  const handleFinish = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!validateCurrentStep()) return;

    const consents: ConsentType[] = [
      'TERMS',
      'PRIVACY_POLICY',
      'COMMUNITY_STANDARDS_18_PLUS',
    ];
    const resolvedLocation = location.trim() || 'Dhaka';
    const resolvedCity = resolveBangladeshCity(resolvedLocation);

    setSubmitting(true);
    setStepError(undefined);
    try {
      await completeAgeAndConsents({
        dateOfBirthIso: dob,
        acceptedConsents: consents,
        displayName: displayName.trim(),
        gender,
        genderCustom: gender === 'CUSTOM' ? genderCustom.trim() : undefined,
        interestedIn,
        location: resolvedLocation,
        city: resolvedCity,
        intention,
        interests,
        profilePhotoBlob: avatarPhoto?.blob,
        profilePhotoMimeType: avatarPhoto?.mimeType,
        profilePhotoFilename: avatarPhoto?.filename,
        coverPhotoBlob: coverPhoto?.blob,
        coverPhotoMimeType: coverPhoto?.mimeType,
        coverPhotoFilename: coverPhoto?.filename,
      });
    } catch (err) {
      if (isDomainError(err)) {
        if (err.code === DomainErrorCode.AGE_VERIFICATION_REQUIRED) {
          setStep(1);
          setDobError(t('onboarding.underageError'));
        } else if (err.code === DomainErrorCode.CONSENT_REQUIRED) {
          setStep(1);
          setStepError(t('onboarding.consentRequiredError'));
        } else if (err.field === 'photo') {
          setStep(4);
          setPhotoError(err.message);
        } else {
          setStepError(err.message);
        }
      } else {
        setStepError(t('auth.genericError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const stepTitles = [
    t('onboarding.step1Title'),
    t('onboarding.step2Title'),
    t('onboarding.step3Title'),
    t('onboarding.step4Title'),
    t('onboarding.step5Title'),
  ];
  const stepSubtitles = [
    t('onboarding.step1Subtitle'),
    t('onboarding.step2Subtitle'),
    t('onboarding.step3Subtitle'),
    t('onboarding.step4Subtitle'),
    t('onboarding.step5Subtitle'),
  ];

  const progressPct = Math.round((step / TOTAL_STEPS) * 100);

  return (
    <div className="flex flex-col gap-4 pb-10">
      {/* Thin Step Progress Header */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
          <span className="font-medium tabular-nums">
            {t('onboarding.stepCounter')
              .replace('{step}', String(step))
              .replace('{total}', String(TOTAL_STEPS))}
          </span>
          <span className="tabular-nums">{progressPct}%</span>
        </div>
        <div
          className="h-1.5 w-full rounded-full bg-[#E4E4E7] dark:bg-[#262626] overflow-hidden"
          role="progressbar"
          aria-valuenow={step}
          aria-valuemin={1}
          aria-valuemax={TOTAL_STEPS}
        >
          <div
            className="h-full rounded-full bg-[#DC2636] dark:bg-[#E53945] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA] text-balance">
          {stepTitles[step - 1]}
        </h2>
        <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
          {stepSubtitles[step - 1]}
        </p>
      </div>

      <Card padding="md">
        <form
          onSubmit={(e) => void handleFinish(e)}
          className="flex flex-col gap-5"
          noValidate
        >
          {/* STEP 1: Basics (Display Name, Birthdate 18+, Consents) */}
          {step === 1 ? (
            <div className="flex flex-col gap-4">
              <Input
                label={t('profile.displayNameLabel')}
                helperText={t('profile.displayNameHelper')}
                placeholder={t('onboarding.displayNamePlaceholder')}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (nameError) setNameError(undefined);
                }}
                errorText={nameError}
                disabled={submitting}
                maxLength={24}
              />

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="onboarding-dob-input"
                    className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    {t('onboarding.dobLabel')}
                  </label>
                  {computedAge !== null && computedAge >= 0 && computedAge <= 110 ? (
                    <span
                      className={[
                        'text-xs font-medium tabular-nums px-2 py-0.5 rounded-full border',
                        computedAge >= 18
                          ? 'bg-[#E6F4EC] text-[#246B45] border-[#C5E4D3] dark:bg-[#1B3326] dark:text-[#6DD39C] dark:border-[#2A4F3B]'
                          : 'bg-[#FDF0F2] text-[#9B1C2E] border-[#EBC2C8] dark:bg-[#31151B] dark:text-[#F06475] dark:border-[#6B2B35]',
                      ].join(' ')}
                    >
                      {t('onboarding.ageBadge').replace(
                        '{age}',
                        String(computedAge)
                      )}
                    </span>
                  ) : null}
                </div>
                <input
                  id="onboarding-dob-input"
                  type="date"
                  value={dob}
                  onChange={(e) => {
                    setDob(e.target.value);
                    if (dobError) setDobError(undefined);
                  }}
                  disabled={submitting}
                  className={[
                    'w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-[8px]',
                    'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA]',
                    'border transition-colors focus:outline-none',
                    dobError
                      ? 'border-[#9B1C2E] dark:border-[#F06475]'
                      : 'border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945]',
                  ].join(' ')}
                />
                {dobError ? (
                  <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
                    {dobError}
                  </p>
                ) : (
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    {t('onboarding.dobHelper')}
                  </p>
                )}
              </div>

              <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-3 flex flex-col gap-1.5">
                <p className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                  {t('onboarding.consentsHeading')}
                </p>

                {[
                  {
                    id: 'consent-terms',
                    checked: termsAccepted,
                    onChange: setTermsAccepted,
                    label: t('onboarding.consentTerms'),
                  },
                  {
                    id: 'consent-privacy',
                    checked: privacyAccepted,
                    onChange: setPrivacyAccepted,
                    label: t('onboarding.consentPrivacy'),
                  },
                  {
                    id: 'consent-standards',
                    checked: standardsAccepted,
                    onChange: setStandardsAccepted,
                    label: t('onboarding.consentStandards'),
                  },
                ].map((item) => (
                  <label
                    key={item.id}
                    htmlFor={item.id}
                    className="flex items-start gap-3 min-h-[40px] py-1 cursor-pointer select-none"
                  >
                    <input
                      id={item.id}
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => item.onChange(e.target.checked)}
                      disabled={submitting}
                      className="mt-0.5 w-4 h-4 accent-[#DC2636] dark:accent-[#E53945] rounded-[4px] shrink-0 cursor-pointer"
                    />
                    <span className="text-xs leading-snug text-[#09090B] dark:text-[#FAFAFA]">
                      {item.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {/* STEP 2: Identity & Preference */}
          {step === 2 ? (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {t('profile.genderLabel')}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    ['WOMAN', 'MAN', 'NON_BINARY', 'CUSTOM'] as const
                  ).map((opt) => {
                    const active = gender === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setGender(opt);
                          if (opt !== 'CUSTOM') setGenderCustomError(undefined);
                        }}
                        aria-pressed={active}
                        disabled={submitting}
                        className={[
                          'min-h-[44px] px-3 py-2 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer text-center',
                          active
                            ? 'bg-[#DC2636] text-[#FFFFFF] border-[#DC2636] dark:bg-[#E53945] dark:text-[#FFFFFF] dark:border-[#E53945]'
                            : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#71717A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#262626] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
                        ].join(' ')}
                      >
                        {t(`profile.genderOptions.${opt}`)}
                      </button>
                    );
                  })}
                </div>

                {gender === 'CUSTOM' ? (
                  <div className="pt-1">
                    <Input
                      label={t('onboarding.genderCustomLabel')}
                      placeholder={t('onboarding.genderCustomPlaceholder')}
                      value={genderCustom}
                      maxLength={32}
                      onChange={(e) => {
                        setGenderCustom(e.target.value);
                        if (genderCustomError) setGenderCustomError(undefined);
                      }}
                      errorText={genderCustomError}
                      disabled={submitting}
                    />
                  </div>
                ) : null}
              </div>

              <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-4 flex flex-col gap-2">
                <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {t('profile.lookingForLabel')}
                </span>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[8px] bg-[#F4F4F5] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626]">
                  {(['WOMEN', 'MEN', 'EVERYONE'] as const).map((opt) => {
                    const active = interestedIn === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setInterestedIn(opt)}
                        aria-pressed={active}
                        disabled={submitting}
                        className={[
                          'min-h-[44px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                          active
                            ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]'
                            : 'text-[#71717A] dark:text-[#A1A1AA]',
                        ].join(' ')}
                      >
                        {t(`profile.lookingForOptions.${opt}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          {/* STEP 3: Location & Intention */}
          {step === 3 ? (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="onboarding-location-input"
                  className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
                >
                  {t('onboarding.locationLabel')}
                </label>
                <div className="relative">
                  <MapPin
                    className="w-4 h-4 text-[#71717A] dark:text-[#A1A1AA] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="onboarding-location-input"
                    type="text"
                    value={location}
                    maxLength={64}
                    onChange={(e) => {
                      setLocation(e.target.value);
                      if (locationError) setLocationError(undefined);
                    }}
                    placeholder={t('onboarding.locationPlaceholder')}
                    disabled={submitting}
                    className={[
                      'w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm rounded-[8px]',
                      'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA]',
                      'border transition-colors focus:outline-none',
                      locationError
                        ? 'border-[#9B1C2E] dark:border-[#F06475]'
                        : 'border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945]',
                    ].join(' ')}
                  />
                </div>
                {locationError ? (
                  <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
                    {locationError}
                  </p>
                ) : (
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    {t('profile.cityPrivacyHint')}
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {filteredDistricts.map((district) => {
                    const isSelected =
                      location.trim().toLowerCase() === district.toLowerCase();
                    return (
                      <button
                        key={district}
                        type="button"
                        onClick={() => {
                          setLocation(district);
                          setLocationError(undefined);
                        }}
                        disabled={submitting}
                        className={[
                          'min-h-[36px] px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer',
                          isSelected
                            ? 'bg-[#FCE4E6] text-[#DC2636] border-[#F2C6CA] dark:bg-[#2A1215] dark:text-[#FAFAFA] dark:border-[#593038]'
                            : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#71717A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#262626] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
                        ].join(' ')}
                      >
                        {district}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-4 flex flex-col gap-2">
                <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {t('profile.intentionLabel')}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {RELATIONSHIP_INTENTIONS.map((opt) => {
                    const active = intention === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setIntention(opt)}
                        aria-pressed={active}
                        disabled={submitting}
                        className={[
                          'min-h-[44px] px-3 py-2 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer text-center',
                          active
                            ? 'bg-[#DC2636] text-[#FFFFFF] border-[#DC2636] dark:bg-[#E53945] dark:text-[#FFFFFF] dark:border-[#E53945]'
                            : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#71717A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#262626] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
                        ].join(' ')}
                      >
                        {t(`profile.intentionOptions.${opt}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          {/* STEP 4: Profile Picture & Cover (EXIF-stripped, skippable) */}
          {step === 4 ? (
            <div className="flex flex-col gap-5">
              <input
                ref={avatarInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void handleImageSelected('avatar', e)}
              />
              <input
                ref={coverInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void handleImageSelected('cover', e)}
              />

              {/* Live Instagram-style Cover + Avatar Preview */}
              <div className="rounded-[12px] border border-[#E4E4E7] dark:border-[#262626] overflow-hidden bg-[#FFFFFF] dark:bg-[#111111]">
                <div className="relative h-[120px] w-full bg-[#FCE4E6] dark:bg-[#3D1F25] border-b border-[#E4E4E7] dark:border-[#262626]">
                  {coverPhoto ? (
                    <img
                      src={coverPhoto.previewUrl}
                      alt={t('onboarding.coverHeading')}
                      className="w-full h-full object-cover"
                    />
                  ) : null}
                  <button
                    type="button"
                    disabled={coverBusy || submitting}
                    onClick={() => coverInputRef.current?.click()}
                    className="absolute bottom-2 right-2 min-h-[36px] px-3 rounded-full bg-[#FFFFFF]/95 dark:bg-[#111111]/95 border border-[#E4E4E7] dark:border-[#262626] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
                    <span>
                      {coverBusy
                        ? t('onboarding.photoCompressing')
                        : coverPhoto
                          ? t('profile.changeCoverPhoto')
                          : t('onboarding.addCoverButton')}
                    </span>
                  </button>
                </div>

                <div className="-mt-11 px-4 pb-4 flex flex-col items-center gap-2.5 relative z-10">
                  <div className="w-22 h-22 w-[88px] h-[88px] rounded-full border-4 border-[#FFFFFF] dark:border-[#111111] bg-[#FCE4E6] dark:bg-[#3D1F25] overflow-hidden flex items-center justify-center">
                    {avatarPhoto ? (
                      <img
                        src={avatarPhoto.previewUrl}
                        alt={displayName || t('onboarding.photoHeading')}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xl font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                        {getInitials(displayName)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={avatarBusy || submitting}
                      onClick={() => avatarInputRef.current?.click()}
                    >
                      {avatarPhoto ? (
                        <Camera className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                      ) : (
                        <Upload className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                      )}
                      <span>
                        {avatarBusy
                          ? t('onboarding.photoCompressing')
                          : avatarPhoto
                            ? t('onboarding.photoChangeButton')
                            : t('onboarding.photoSelectButton')}
                      </span>
                    </Button>
                    {avatarPhoto ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={avatarBusy || submitting}
                        onClick={() => handleRemoveImage('avatar')}
                      >
                        <Trash2 className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                        <span>{t('onboarding.photoRemoveButton')}</span>
                      </Button>
                    ) : null}
                    {coverPhoto ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={coverBusy || submitting}
                        onClick={() => handleRemoveImage('cover')}
                      >
                        <Trash2 className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                        <span>{t('onboarding.removeCoverButton')}</span>
                      </Button>
                    ) : null}
                  </div>

                  {avatarPhoto ? (
                    <p className="text-xs font-medium text-[#246B45] dark:text-[#6DD39C] tabular-nums text-center">
                      {t('onboarding.photoCompressedSize').replace(
                        '{kb}',
                        (avatarPhoto.byteSize / 1024).toFixed(1)
                      )}
                    </p>
                  ) : (
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] text-center">
                      {t('onboarding.photoOptionalHint')}
                    </p>
                  )}
                </div>
              </div>

              {photoError ? (
                <div
                  role="alert"
                  className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2 text-xs text-[#9B1C2E] dark:text-[#F06475]"
                >
                  {photoError}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* STEP 5: Interests (Preset + Custom) */}
          {step === 5 ? (
            <div className="flex flex-col gap-4">
              <InterestPicker
                value={interests}
                onChange={setInterests}
                disabled={submitting}
              />

              <div className="rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] p-3 flex items-start gap-2.5">
                <ShieldCheck
                  className="w-4 h-4 text-[#DC2636] dark:text-[#E53945] shrink-0 mt-0.5 stroke-[1.75]"
                  aria-hidden="true"
                />
                <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('onboarding.privacyFooterNote')}
                </p>
              </div>
            </div>
          ) : null}

          {stepError ? (
            <div
              role="alert"
              className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2.5 text-xs text-[#9B1C2E] dark:text-[#F06475]"
            >
              {stepError}
            </div>
          ) : null}

          {/* Navigation Buttons */}
          <div className="flex items-center gap-2.5 pt-1">
            {step > 1 ? (
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={handleBack}
                className="shrink-0"
              >
                <ArrowLeft className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                <span>{t('onboarding.backButton')}</span>
              </Button>
            ) : null}

            {step < TOTAL_STEPS ? (
              <Button
                type="button"
                variant="primary"
                fullWidth
                disabled={submitting || avatarBusy || coverBusy}
                onClick={handleNext}
              >
                <span>
                  {step === 4 && !avatarPhoto && !coverPhoto
                    ? t('onboarding.skipPhotoButton')
                    : t('onboarding.nextButton')}
                </span>
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={submitting}
              >
                <Check className="w-4 h-4 stroke-[2]" aria-hidden="true" />
                <span>{t('onboarding.submitButton')}</span>
              </Button>
            )}
          </div>
        </form>
      </Card>

      <Button
        variant="ghost"
        size="sm"
        fullWidth
        disabled={submitting}
        onClick={() => void signOut()}
      >
        {t('onboarding.switchAccount')}
      </Button>
    </div>
  );
}
