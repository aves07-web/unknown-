import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ShieldCheck } from 'lucide-react';
import {
  ConsentType,
  DomainErrorCode,
  GenderIdentity,
  InterestPreference,
  MAX_PHOTOS_PER_PROFILE,
  OnboardingDraftDTO,
  OnboardingDraftPhotoDTO,
  PublicProfileDTO,
  RelationshipIntention,
  assertAtLeast18,
  calculateAgeFromIsoDob,
  isDomainError,
  resolveBangladeshCity,
  validateBio,
  validatePseudonym,
} from '../../domain';
import { Button, Card } from '../../components/ui';
import { useI18n } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { InterestPicker } from '../profile/InterestPicker';
import { PhotoLightboxModal } from '../profile/PhotoLightboxModal';
import {
  IdentityFormSection,
  LocationIntentionBioSection,
} from '../profile/ProfileFormFields';
import {
  ProfileLayout,
  getVisibleProfileGridPhotos,
} from '../profile/ProfileLayout';
import { VisualProfileEditor } from '../profile/VisualProfileEditor';
import {
  ProcessedPhotoResult,
  blobToDataUrl,
  dataUrlToBlob,
} from '../profile/photoPipeline';

const TOTAL_STEPS = 5;
const LOCAL_DRAFT_PREFIX = 'alap_onboarding_draft_v1_';

function readLocalDraft(uid: string): OnboardingDraftDTO | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_DRAFT_PREFIX}${uid}`);
    return raw ? (JSON.parse(raw) as OnboardingDraftDTO) : null;
  } catch {
    return null;
  }
}

function writeLocalDraft(uid: string, draft: OnboardingDraftDTO): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${LOCAL_DRAFT_PREFIX}${uid}`,
      JSON.stringify(draft)
    );
  } catch {
    // Ignore localStorage quota overflow gracefully
  }
}

function clearLocalDraft(uid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${LOCAL_DRAFT_PREFIX}${uid}`);
  } catch {
    // Ignore storage removal errors
  }
}

async function toDraftPhoto(
  processed: ProcessedPhotoResult,
  filename: string,
  orderIndex: number
): Promise<OnboardingDraftPhotoDTO> {
  const dataUrl = await blobToDataUrl(processed.blob);
  return {
    photoId: `draft_ph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    dataUrl,
    mimeType: processed.mimeType,
    filename,
    byteSize: processed.byteSize,
    width: processed.width,
    height: processed.height,
    orderIndex,
  };
}

export function AgeConsentOnboardingScreen() {
  const { locale, t } = useI18n();
  const {
    identity,
    getOnboardingDraft,
    saveOnboardingDraft,
    completeAgeAndConsents,
    signOut,
  } = useAuth();
  const uid = identity?.uid ?? 'pending_user';

  const [step, setStep] = useState(1);
  const [hydrated, setHydrated] = useState(false);

  // Step 1 — Identity & Basics
  const [displayName, setDisplayName] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<GenderIdentity>('WOMAN');
  const [genderCustom, setGenderCustom] = useState('');
  const [interestedIn, setInterestedIn] =
    useState<InterestPreference>('EVERYONE');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [standardsAccepted, setStandardsAccepted] = useState(false);

  // Step 2 — Location, Intention & Bio
  const [location, setLocation] = useState('Dhaka');
  const [intention, setIntention] = useState<RelationshipIntention>('SERIOUS');
  const [bio, setBio] = useState('');

  // Step 3 — Interests
  const [interests, setInterests] = useState<string[]>([]);

  // Step 4 — Visual Profile Setup
  const [avatarPhoto, setAvatarPhoto] =
    useState<OnboardingDraftPhotoDTO | null>(null);
  const [coverPhoto, setCoverPhoto] =
    useState<OnboardingDraftPhotoDTO | null>(null);
  const [galleryPhotos, setGalleryPhotos] = useState<OnboardingDraftPhotoDTO[]>(
    []
  );

  // Step 5 — Live Preview Lightbox
  const [previewLightboxIndex, setPreviewLightboxIndex] = useState<
    number | null
  >(null);

  // Inline errors
  const [stepError, setStepError] = useState<string | undefined>();
  const [nameError, setNameError] = useState<string | undefined>();
  const [dobError, setDobError] = useState<string | undefined>();
  const [genderCustomError, setGenderCustomError] = useState<
    string | undefined
  >();
  const [locationError, setLocationError] = useState<string | undefined>();
  const [bioError, setBioError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  // Hydrate saved draft on mount from localStorage + active repository adapter
  useEffect(() => {
    let active = true;
    const localDraft = readLocalDraft(uid);
    void getOnboardingDraft()
      .then((repoDraft) => {
        if (!active) return;
        const chosen =
          repoDraft && localDraft
            ? repoDraft.updatedAtIso > localDraft.updatedAtIso
              ? repoDraft
              : localDraft
            : repoDraft ?? localDraft;
        if (chosen) {
          setStep(Math.min(Math.max(1, chosen.step || 1), TOTAL_STEPS));
          setDisplayName(chosen.displayName ?? '');
          setDob(chosen.dob ?? '');
          setTermsAccepted(Boolean(chosen.termsAccepted));
          setPrivacyAccepted(Boolean(chosen.privacyAccepted));
          setStandardsAccepted(Boolean(chosen.standardsAccepted));
          setGender(chosen.gender ?? 'WOMAN');
          setGenderCustom(chosen.genderCustom ?? '');
          setInterestedIn(chosen.interestedIn ?? 'EVERYONE');
          setLocation(chosen.location || 'Dhaka');
          setIntention(chosen.intention ?? 'SERIOUS');
          setBio(chosen.bio ?? '');
          setInterests(chosen.interests ?? []);
          setAvatarPhoto(chosen.avatarPhoto ?? null);
          setCoverPhoto(chosen.coverPhoto ?? null);
          setGalleryPhotos(
            (chosen.galleryPhotos ?? []).slice(0, MAX_PHOTOS_PER_PROFILE)
          );
        }
      })
      .finally(() => {
        if (active) setHydrated(true);
      });

    return () => {
      active = false;
    };
  }, [uid, getOnboardingDraft]);

  const buildDraftPayload = useCallback(
    (overrideStep?: number): OnboardingDraftDTO => ({
      uid,
      step: overrideStep ?? step,
      displayName,
      dob,
      termsAccepted,
      privacyAccepted,
      standardsAccepted,
      gender,
      genderCustom,
      interestedIn,
      location,
      intention,
      bio,
      interests,
      avatarPhoto,
      coverPhoto,
      galleryPhotos,
      updatedAtIso: new Date().toISOString(),
    }),
    [
      uid,
      step,
      displayName,
      dob,
      termsAccepted,
      privacyAccepted,
      standardsAccepted,
      gender,
      genderCustom,
      interestedIn,
      location,
      intention,
      bio,
      interests,
      avatarPhoto,
      coverPhoto,
      galleryPhotos,
    ]
  );

  // Persist locally whenever draft fields change after hydration
  useEffect(() => {
    if (!hydrated) return;
    writeLocalDraft(uid, buildDraftPayload());
  }, [hydrated, uid, buildDraftPayload]);

  const persistDraftNow = useCallback(
    (override?: Partial<OnboardingDraftDTO>) => {
      const payload: OnboardingDraftDTO = {
        ...buildDraftPayload(override?.step),
        ...override,
        updatedAtIso: new Date().toISOString(),
      };
      writeLocalDraft(uid, payload);
      void saveOnboardingDraft(payload).catch(() => undefined);
    },
    [uid, buildDraftPayload, saveOnboardingDraft]
  );

  const computedAge = useMemo(() => {
    if (!dob.trim()) return null;
    try {
      return calculateAgeFromIsoDob(dob);
    } catch {
      return null;
    }
  }, [dob]);

  const previewProfile: PublicProfileDTO = useMemo(() => {
    const resolvedLoc = location.trim() || 'Dhaka';
    const nowIso = new Date().toISOString();
    const mappedGallery = galleryPhotos.map((item, idx) => ({
      photoId: item.photoId,
      url: item.dataUrl,
      orderIndex: idx,
      moderationStatus: 'APPROVED' as const,
      uploadedAtIso: nowIso,
    }));

    return {
      profileId: 'preview',
      displayName: displayName.trim() || t('profile.displayNameFallback'),
      age: computedAge && computedAge >= 18 ? computedAge : 18,
      gender,
      genderCustom: gender === 'CUSTOM' ? genderCustom.trim() : undefined,
      interestedIn,
      intention,
      city: resolveBangladeshCity(resolvedLoc),
      location: resolvedLoc,
      bio: bio.trim(),
      interests,
      prompts: [],
      coverPhotoUrl: coverPhoto?.dataUrl,
      avatarUrl: avatarPhoto?.dataUrl,
      galleryPhotos: mappedGallery,
      photos: mappedGallery,
      photoUrls: mappedGallery.map((p) => p.url),
      languages: [locale],
      visibilitySettings: {
        discoveryVisible: true,
        photoVisibility: 'PUBLIC',
        blurPhotosUntilMatched: false,
        anonymousQueueEnabled: true,
        showCityArea: true,
        readReceiptsEnabled: true,
        preferredLocale: locale,
      },
      isVerified18Plus: true,
      lastActiveBucket: 'RECENT',
    };
  }, [
    location,
    galleryPhotos,
    displayName,
    t,
    computedAge,
    gender,
    genderCustom,
    interestedIn,
    intention,
    bio,
    interests,
    coverPhoto,
    avatarPhoto,
    locale,
  ]);

  const validateStep = (targetStep: number): boolean => {
    setStepError(undefined);
    setNameError(undefined);
    setDobError(undefined);
    setGenderCustomError(undefined);
    setLocationError(undefined);
    setBioError(undefined);

    if (targetStep === 1) {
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

      if (gender === 'CUSTOM') {
        const trimmed = genderCustom.trim();
        if (trimmed.length < 1 || trimmed.length > 32) {
          setGenderCustomError(t('onboarding.genderCustomError'));
          return false;
        }
      }

      if (!termsAccepted || !privacyAccepted || !standardsAccepted) {
        setStepError(t('onboarding.consentRequiredError'));
        return false;
      }
      return true;
    }

    if (targetStep === 2) {
      const trimmedLoc = location.trim();
      if (trimmedLoc.length < 2 || trimmedLoc.length > 64) {
        setLocationError(t('onboarding.locationRequiredError'));
        return false;
      }

      try {
        validateBio(bio);
      } catch {
        setBioError(t('profile.validationBio'));
        return false;
      }
      return true;
    }

    return true;
  };

  const handleNext = () => {
    if (!validateStep(step)) return;
    const nextStep = Math.min(TOTAL_STEPS, step + 1);
    setStep(nextStep);
    persistDraftNow({ step: nextStep });
  };

  const handleBack = () => {
    setStepError(undefined);
    const prevStep = Math.max(1, step - 1);
    setStep(prevStep);
    persistDraftNow({ step: prevStep });
  };

  const submittingRef = useRef(false);

  const handleFinish = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    if (!validateStep(1)) {
      setStep(1);
      return;
    }
    if (!validateStep(2)) {
      setStep(2);
      return;
    }

    const consents: ConsentType[] = [
      'TERMS',
      'PRIVACY_POLICY',
      'COMMUNITY_STANDARDS_18_PLUS',
    ];
    const resolvedLocation = location.trim() || 'Dhaka';
    const resolvedCity = resolveBangladeshCity(resolvedLocation);

    submittingRef.current = true;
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
        bio: bio.trim(),
        interests,
        profilePhotoBlob: avatarPhoto
          ? dataUrlToBlob(avatarPhoto.dataUrl)
          : undefined,
        profilePhotoMimeType: avatarPhoto?.mimeType,
        profilePhotoFilename: avatarPhoto?.filename,
        coverPhotoBlob: coverPhoto
          ? dataUrlToBlob(coverPhoto.dataUrl)
          : undefined,
        coverPhotoMimeType: coverPhoto?.mimeType,
        coverPhotoFilename: coverPhoto?.filename,
        galleryPhotoBlobs: galleryPhotos.map((item) => ({
          blob: dataUrlToBlob(item.dataUrl),
          mimeType: item.mimeType,
          filename: item.filename,
        })),
      });
      clearLocalDraft(uid);
    } catch (err) {
      if (isDomainError(err)) {
        if (err.code === DomainErrorCode.AGE_VERIFICATION_REQUIRED) {
          setStep(1);
          setDobError(t('onboarding.underageError'));
        } else if (err.code === DomainErrorCode.CONSENT_REQUIRED) {
          setStep(1);
          setStepError(t('onboarding.consentRequiredError'));
        } else if (err.field === 'bio') {
          setStep(2);
          setBioError(t('profile.validationBio'));
        } else if (err.field === 'photo') {
          setStep(4);
          setStepError(err.message);
        } else {
          setStepError(err.message);
        }
      } else {
        setStepError(t('auth.genericError'));
      }
    } finally {
      submittingRef.current = false;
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
  const previewGridPhotos = getVisibleProfileGridPhotos(previewProfile, false);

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

      <form
        onSubmit={(e) => void handleFinish(e)}
        className="flex flex-col gap-4"
        noValidate
      >
        {/* STEP 1: Identity & Basics */}
        {step === 1 ? (
          <Card padding="md" className="flex flex-col gap-4">
            <IdentityFormSection
              displayName={displayName}
              onChangeDisplayName={(val) => {
                setDisplayName(val);
                if (nameError) setNameError(undefined);
              }}
              displayNameError={nameError}
              displayNamePlaceholder={t('onboarding.displayNamePlaceholder')}
              birthdateSlot={
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="onboarding-dob-input"
                      className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
                    >
                      {t('onboarding.dobLabel')}
                    </label>
                    {computedAge !== null &&
                    computedAge >= 0 &&
                    computedAge <= 110 ? (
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
              }
              gender={gender}
              onChangeGender={(val) => {
                setGender(val);
                if (val !== 'CUSTOM') setGenderCustomError(undefined);
              }}
              genderCustom={genderCustom}
              onChangeGenderCustom={(val) => {
                setGenderCustom(val);
                if (genderCustomError) setGenderCustomError(undefined);
              }}
              genderCustomError={genderCustomError}
              interestedIn={interestedIn}
              onChangeInterestedIn={setInterestedIn}
              disabled={submitting}
            />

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
          </Card>
        ) : null}

        {/* STEP 2: Location, Intention & Bio */}
        {step === 2 ? (
          <Card padding="md">
            <LocationIntentionBioSection
              location={location}
              onChangeLocation={(val) => {
                setLocation(val);
                if (locationError) setLocationError(undefined);
              }}
              locationError={locationError}
              locationInputId="onboarding-location-input"
              intention={intention}
              onChangeIntention={(val) => {
                if (val) setIntention(val);
              }}
              allowClearIntention={false}
              bio={bio}
              onChangeBio={(val) => {
                setBio(val);
                if (bioError) setBioError(undefined);
              }}
              bioError={bioError}
              bioInputId="onboarding-bio-input"
              disabled={submitting}
            />
          </Card>
        ) : null}

        {/* STEP 3: Interests (Preset + Custom) */}
        {step === 3 ? (
          <Card padding="md">
            <InterestPicker
              value={interests}
              onChange={(next) => {
                setInterests(next);
                persistDraftNow({ interests: next });
              }}
              disabled={submitting}
            />
          </Card>
        ) : null}

        {/* STEP 4: Visual Profile Setup (Avatar, Cover, up to 4 Gallery Photos) */}
        {step === 4 ? (
          <Card padding="md">
            <VisualProfileEditor
              displayName={displayName}
              avatarUrl={avatarPhoto?.dataUrl}
              coverUrl={coverPhoto?.dataUrl}
              galleryPhotos={galleryPhotos.map((p) => ({
                photoId: p.photoId,
                url: p.dataUrl,
              }))}
              disabled={submitting}
              onSaveAvatar={async (processed, filename) => {
                const draftPhoto = await toDraftPhoto(processed, filename, 0);
                setAvatarPhoto(draftPhoto);
                persistDraftNow({ avatarPhoto: draftPhoto });
              }}
              onRemoveAvatar={() => {
                setAvatarPhoto(null);
                persistDraftNow({ avatarPhoto: null });
              }}
              onSaveCover={async (processed, filename) => {
                const draftPhoto = await toDraftPhoto(processed, filename, 0);
                setCoverPhoto(draftPhoto);
                persistDraftNow({ coverPhoto: draftPhoto });
              }}
              onRemoveCover={() => {
                setCoverPhoto(null);
                persistDraftNow({ coverPhoto: null });
              }}
              onAddGalleryPhoto={async (processed, orderIndex, filename) => {
                if (galleryPhotos.length >= MAX_PHOTOS_PER_PROFILE) return;
                const draftPhoto = await toDraftPhoto(
                  processed,
                  filename,
                  orderIndex
                );
                const next = [...galleryPhotos, draftPhoto].map((p, idx) => ({
                  ...p,
                  orderIndex: idx,
                }));
                setGalleryPhotos(next);
                persistDraftNow({ galleryPhotos: next });
              }}
              onReplaceGalleryPhoto={async (photoId, processed, filename) => {
                const target = galleryPhotos.find((p) => p.photoId === photoId);
                const draftPhoto = await toDraftPhoto(
                  processed,
                  filename,
                  target?.orderIndex ?? 0
                );
                const next = galleryPhotos.map((p) =>
                  p.photoId === photoId ? draftPhoto : p
                );
                setGalleryPhotos(next);
                persistDraftNow({ galleryPhotos: next });
              }}
              onDeleteGalleryPhoto={(photoId) => {
                const next = galleryPhotos
                  .filter((p) => p.photoId !== photoId)
                  .map((p, idx) => ({ ...p, orderIndex: idx }));
                setGalleryPhotos(next);
                persistDraftNow({ galleryPhotos: next });
              }}
            />
          </Card>
        ) : null}

        {/* STEP 5: Live Profile Preview & Finish */}
        {step === 5 ? (
          <div className="flex flex-col gap-3">
            <Card padding="md" className="overflow-hidden">
              <ProfileLayout
                profile={previewProfile}
                isOwnProfile={false}
                hideMenu
                bleedClassName="-mx-4 -mt-4"
                bottomClassName="pb-2"
                onSelectGridPhoto={(idx) => setPreviewLightboxIndex(idx)}
              />
            </Card>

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

        {/* Step Navigation Buttons */}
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
              <span>
                {step === TOTAL_STEPS
                  ? t('onboarding.backToEditButton')
                  : t('onboarding.backButton')}
              </span>
            </Button>
          ) : null}

          {step < TOTAL_STEPS ? (
            <Button
              type="button"
              variant="primary"
              fullWidth
              disabled={submitting}
              onClick={handleNext}
            >
              <span>{t('onboarding.nextButton')}</span>
            </Button>
          ) : (
            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={submitting}
            >
              <Check className="w-4 h-4 stroke-[2]" aria-hidden="true" />
              <span>{t('onboarding.finishButton')}</span>
            </Button>
          )}
        </div>
      </form>

      <PhotoLightboxModal
        open={previewLightboxIndex !== null}
        photos={previewGridPhotos}
        currentIndex={previewLightboxIndex ?? 0}
        displayName={previewProfile.displayName}
        isOwnProfile={false}
        onChangeIndex={(next) => setPreviewLightboxIndex(next)}
        onClose={() => setPreviewLightboxIndex(null)}
      />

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
