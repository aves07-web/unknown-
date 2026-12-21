import React, { useMemo, useState } from 'react';
import {
  AppLocale,
  DiscoveryIntentionFilter,
  DiscoveryPreferencesDTO,
  GenderIdentity,
  InterestPreference,
  PublicProfileDTO,
  RELATIONSHIP_INTENTIONS,
  RelationshipIntention,
  UpsertProfileInput,
  isDomainError,
  resolveBangladeshCity,
  validateDiscoveryPreferences,
  validateProfileInput,
} from '../../domain';
import { Button, Card, Input } from '../../components/ui';
import { useI18n } from '../../i18n';
import { getProfileRepository } from '../../repositories';
import { InterestPicker } from './InterestPicker';
import {
  IdentityFormSection,
  LocationIntentionBioSection,
} from './ProfileFormFields';
import { getVisibleProfileGridPhotos } from './ProfileLayout';
import { VisualProfileEditor } from './VisualProfileEditor';

export interface ProfileEditViewProps {
  profile: PublicProfileDTO;
  preferences: DiscoveryPreferencesDTO;
  onSave: (
    profileInput: UpsertProfileInput,
    prefsInput: DiscoveryPreferencesDTO
  ) => Promise<void>;
  onProfileUpdated: (updatedProfile: PublicProfileDTO) => void;
  onCancel: () => void;
}

type LanguageChoice = 'bn' | 'en' | 'both';

function toLanguageChoice(langs: AppLocale[]): LanguageChoice {
  if (langs.includes('bn') && langs.includes('en')) return 'both';
  if (langs.includes('bn')) return 'bn';
  return 'en';
}

function fromLanguageChoice(choice: LanguageChoice): AppLocale[] {
  if (choice === 'both') return ['bn', 'en'];
  return [choice];
}

export function ProfileEditView({
  profile,
  preferences,
  onSave,
  onProfileUpdated,
  onCancel,
}: ProfileEditViewProps) {
  const { t } = useI18n();
  const profileRepo = useMemo(() => getProfileRepository(), []);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [gender, setGender] = useState<GenderIdentity>(profile.gender);
  const [genderCustom, setGenderCustom] = useState(profile.genderCustom ?? '');
  const [interestedIn, setInterestedIn] = useState<InterestPreference>(
    profile.interestedIn
  );
  const [intention, setIntention] = useState<RelationshipIntention | undefined>(
    profile.intention
  );
  const [intentionFilter, setIntentionFilter] =
    useState<DiscoveryIntentionFilter>(preferences.intentionFilter ?? 'ALL');
  const [location, setLocation] = useState(profile.location ?? profile.city);
  const [langChoice, setLangChoice] = useState<LanguageChoice>(
    toLanguageChoice(profile.languages)
  );
  const [minAge, setMinAge] = useState(String(preferences.minAge));
  const [maxAge, setMaxAge] = useState(String(preferences.maxAge));
  const [bio, setBio] = useState(profile.bio);
  const [interests, setInterests] = useState<string[]>(profile.interests);

  const [fieldErrors, setFieldErrors] = useState<{
    displayName?: string;
    genderCustom?: string;
    location?: string;
    bio?: string;
    ageRange?: string;
    form?: string;
  }>({});
  const [saving, setSaving] = useState(false);

  const gridPhotos = useMemo(
    () =>
      getVisibleProfileGridPhotos(profile, true).map((p) => ({
        photoId: p.photoId,
        url: p.url,
      })),
    [profile]
  );

  const refreshProfileAfterMediaMutation = async () => {
    const refreshed = await profileRepo.getOwnPublicProfile();
    if (refreshed) {
      onProfileUpdated(refreshed);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFieldErrors({});

    const parsedMin = Number(minAge);
    const parsedMax = Number(maxAge);
    const trimmedLocation = location.trim();
    if (trimmedLocation.length < 2) {
      setFieldErrors({ location: t('onboarding.locationRequiredError') });
      return;
    }
    const resolvedCity = resolveBangladeshCity(trimmedLocation);

    const profileInput: UpsertProfileInput = {
      displayName,
      gender,
      genderCustom: gender === 'CUSTOM' ? genderCustom.trim() : undefined,
      interestedIn,
      intention,
      city: resolvedCity,
      location: trimmedLocation,
      bio,
      interests,
      prompts: profile.prompts,
      languages: fromLanguageChoice(langChoice),
    };

    const prefsInput: DiscoveryPreferencesDTO = {
      ...preferences,
      minAge: parsedMin,
      maxAge: parsedMax,
      interestedIn,
      cities: [resolvedCity],
      intentionFilter,
    };

    try {
      validateProfileInput(profileInput);
    } catch (err) {
      if (isDomainError(err) && err.field === 'bio') {
        setFieldErrors({ bio: t('profile.validationBio') });
      } else if (isDomainError(err) && err.field === 'genderCustom') {
        setFieldErrors({ genderCustom: err.message });
      } else if (isDomainError(err) && err.field === 'location') {
        setFieldErrors({ location: err.message });
      } else if (isDomainError(err) && err.field === 'interests') {
        setFieldErrors({ form: err.message });
      } else {
        setFieldErrors({ displayName: t('profile.validationDisplayName') });
      }
      return;
    }

    try {
      validateDiscoveryPreferences(prefsInput);
    } catch {
      setFieldErrors({ ageRange: t('profile.validationAgeRange') });
      return;
    }

    setSaving(true);
    try {
      await onSave(profileInput, prefsInput);
    } catch (err) {
      setFieldErrors({
        form: isDomainError(err) ? err.message : t('auth.genericError'),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="flex flex-col gap-4 pb-28 keyboard-safe-bottom"
      noValidate
    >
      {/* Visual Profile Setup (Cover, Avatar & 2x2 Gallery Grid) */}
      <Card padding="md">
        <VisualProfileEditor
          displayName={displayName || profile.displayName}
          avatarUrl={profile.avatarUrl}
          coverUrl={profile.coverPhotoUrl}
          galleryPhotos={gridPhotos}
          disabled={saving}
          onSaveAvatar={async (processed, filename) => {
            const updated = await profileRepo.uploadAvatarPhoto(
              processed.blob,
              processed.mimeType,
              filename
            );
            onProfileUpdated(updated);
          }}
          onRemoveAvatar={async () => {
            const updated = await profileRepo.removeAvatarPhoto();
            onProfileUpdated(updated);
          }}
          onSaveCover={async (processed, filename) => {
            const updated = await profileRepo.uploadCoverPhoto(
              processed.blob,
              processed.mimeType,
              filename
            );
            onProfileUpdated(updated);
          }}
          onRemoveCover={async () => {
            const updated = await profileRepo.removeCoverPhoto();
            onProfileUpdated(updated);
          }}
          onAddGalleryPhoto={async (processed, orderIndex, filename) => {
            await profileRepo.uploadProfilePhoto(
              processed.blob,
              processed.mimeType,
              orderIndex,
              filename
            );
            await refreshProfileAfterMediaMutation();
          }}
          onReplaceGalleryPhoto={async (photoId, processed, filename) => {
            await profileRepo.replaceProfilePhoto(
              photoId,
              processed.blob,
              processed.mimeType,
              filename
            );
            await refreshProfileAfterMediaMutation();
          }}
          onDeleteGalleryPhoto={async (photoId) => {
            await profileRepo.deleteProfilePhoto(photoId);
            await refreshProfileAfterMediaMutation();
          }}
        />
      </Card>

      {/* Shared Identity, Location, Intention, Bio & Interests */}
      <Card padding="md" className="flex flex-col gap-5">
        <IdentityFormSection
          displayName={displayName}
          onChangeDisplayName={(val) => {
            setDisplayName(val);
            if (fieldErrors.displayName) {
              setFieldErrors((prev) => ({ ...prev, displayName: undefined }));
            }
          }}
          displayNameError={fieldErrors.displayName}
          gender={gender}
          onChangeGender={(val) => {
            setGender(val);
            if (val !== 'CUSTOM' && fieldErrors.genderCustom) {
              setFieldErrors((prev) => ({ ...prev, genderCustom: undefined }));
            }
          }}
          genderCustom={genderCustom}
          onChangeGenderCustom={(val) => {
            setGenderCustom(val);
            if (fieldErrors.genderCustom) {
              setFieldErrors((prev) => ({ ...prev, genderCustom: undefined }));
            }
          }}
          genderCustomError={fieldErrors.genderCustom}
          interestedIn={interestedIn}
          onChangeInterestedIn={setInterestedIn}
          disabled={saving}
        />

        <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-4">
          <LocationIntentionBioSection
            location={location}
            onChangeLocation={(val) => {
              setLocation(val);
              if (fieldErrors.location) {
                setFieldErrors((prev) => ({ ...prev, location: undefined }));
              }
            }}
            locationError={fieldErrors.location}
            locationInputId="profile-location-input"
            intention={intention}
            onChangeIntention={setIntention}
            allowClearIntention
            bio={bio}
            onChangeBio={(val) => {
              setBio(val);
              if (fieldErrors.bio) {
                setFieldErrors((prev) => ({ ...prev, bio: undefined }));
              }
            }}
            bioError={fieldErrors.bio}
            bioInputId="profile-bio-input"
            disabled={saving}
          />
        </div>

        <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-4">
          <InterestPicker
            value={interests}
            onChange={setInterests}
            disabled={saving}
          />
        </div>
      </Card>

      {/* Discovery Filter Settings */}
      <Card padding="md" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="discovery-intention-filter"
            className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
          >
            {t('profile.intentionFilterLabel')}
          </label>
          <select
            id="discovery-intention-filter"
            value={intentionFilter}
            onChange={(e) =>
              setIntentionFilter(e.target.value as DiscoveryIntentionFilter)
            }
            disabled={saving}
            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none"
          >
            <option value="ALL">{t('profile.intentionFilterAll')}</option>
            {RELATIONSHIP_INTENTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {t(`profile.intentionOptions.${opt}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {t('profile.languagesLabel')}
          </span>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[8px] bg-[#F4F4F5] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626]">
            {(
              [
                { id: 'bn', label: t('settings.languageBn') },
                { id: 'en', label: t('settings.languageEn') },
                { id: 'both', label: t('profile.languageBoth') },
              ] as const
            ).map((opt) => {
              const active = langChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLangChoice(opt.id)}
                  aria-pressed={active}
                  disabled={saving}
                  className={[
                    'min-h-[44px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer truncate',
                    active
                      ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]'
                      : 'text-[#71717A] dark:text-[#A1A1AA]',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {t('profile.ageRangeLabel')}
          </span>
          <div className="grid grid-cols-2 gap-3">
            <Input
              type="number"
              min={18}
              max={99}
              label={t('profile.minAgeLabel')}
              value={minAge}
              onChange={(e) => setMinAge(e.target.value)}
              disabled={saving}
            />
            <Input
              type="number"
              min={18}
              max={99}
              label={t('profile.maxAgeLabel')}
              value={maxAge}
              onChange={(e) => setMaxAge(e.target.value)}
              disabled={saving}
            />
          </div>
          {fieldErrors.ageRange ? (
            <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
              {fieldErrors.ageRange}
            </p>
          ) : null}
        </div>
      </Card>

      {fieldErrors.form ? (
        <div
          role="alert"
          className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2.5 text-xs text-[#9B1C2E] dark:text-[#F06475]"
        >
          {fieldErrors.form}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <Button
          type="button"
          variant="secondary"
          fullWidth
          disabled={saving}
          onClick={onCancel}
        >
          {t('common.cancel')}
        </Button>
        <Button
          type="submit"
          variant="primary"
          fullWidth
          loading={saving}
        >
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
