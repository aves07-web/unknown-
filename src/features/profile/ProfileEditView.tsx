import React, { useState } from 'react';
import {
  AppLocale,
  BANGLADESH_CITIES,
  BangladeshCity,
  DiscoveryIntentionFilter,
  DiscoveryPreferencesDTO,
  GenderIdentity,
  INTEREST_CATALOG,
  InterestPreference,
  MAX_BIO_LENGTH,
  MAX_INTERESTS_PER_PROFILE,
  PublicProfileDTO,
  RELATIONSHIP_INTENTIONS,
  RelationshipIntention,
  UpsertProfileInput,
  isDomainError,
  validateDiscoveryPreferences,
  validateProfileInput,
} from '../../domain';
import { Button, Card, Input } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface ProfileEditViewProps {
  profile: PublicProfileDTO;
  preferences: DiscoveryPreferencesDTO;
  onSave: (
    profileInput: UpsertProfileInput,
    prefsInput: DiscoveryPreferencesDTO
  ) => Promise<void>;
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
  onCancel,
}: ProfileEditViewProps) {
  const { t } = useI18n();

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [gender, setGender] = useState<GenderIdentity>(profile.gender);
  const [interestedIn, setInterestedIn] = useState<InterestPreference>(
    profile.interestedIn
  );
  const [intention, setIntention] = useState<RelationshipIntention | undefined>(
    profile.intention
  );
  const [intentionFilter, setIntentionFilter] =
    useState<DiscoveryIntentionFilter>(preferences.intentionFilter ?? 'ALL');
  const [city, setCity] = useState<BangladeshCity>(profile.city);
  const [langChoice, setLangChoice] = useState<LanguageChoice>(
    toLanguageChoice(profile.languages)
  );
  const [minAge, setMinAge] = useState(String(preferences.minAge));
  const [maxAge, setMaxAge] = useState(String(preferences.maxAge));
  const [bio, setBio] = useState(profile.bio);
  const [interests, setInterests] = useState<string[]>(profile.interests);

  const [fieldErrors, setFieldErrors] = useState<{
    displayName?: string;
    bio?: string;
    ageRange?: string;
    form?: string;
  }>({});
  const [saving, setSaving] = useState(false);

  const toggleInterest = (tag: string) => {
    setInterests((prev) => {
      if (prev.includes(tag)) {
        return prev.filter((item) => item !== tag);
      }
      if (prev.length >= MAX_INTERESTS_PER_PROFILE) {
        return prev;
      }
      return [...prev, tag];
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFieldErrors({});

    const parsedMin = Number(minAge);
    const parsedMax = Number(maxAge);

    const profileInput: UpsertProfileInput = {
      displayName,
      gender,
      interestedIn,
      intention,
      city,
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
      cities: [city],
      intentionFilter,
    };

    try {
      validateProfileInput(profileInput);
    } catch (err) {
      if (isDomainError(err) && err.field === 'bio') {
        setFieldErrors({ bio: t('profile.validationBio') });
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
      className="flex flex-col gap-4 pb-4 keyboard-safe-bottom"
      noValidate
    >
      <Card padding="md" className="flex flex-col gap-4">
        <Input
          label={t('profile.displayNameLabel')}
          helperText={t('profile.displayNameHelper')}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          errorText={fieldErrors.displayName}
          disabled={saving}
        />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]">
            {t('profile.genderLabel')}
          </span>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[8px] bg-[#FFF8F5] dark:bg-[#191012] border border-[#EEDCD6] dark:border-[#3B252A]">
            {(['WOMAN', 'MAN', 'NON_BINARY'] as const).map((opt) => {
              const active = gender === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setGender(opt)}
                  aria-pressed={active}
                  disabled={saving}
                  className={[
                    'min-h-[40px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A]'
                      : 'text-[#75565B] dark:text-[#B89AA0]',
                  ].join(' ')}
                >
                  {t(`profile.genderOptions.${opt}`)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]">
            {t('profile.lookingForLabel')}
          </span>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[8px] bg-[#FFF8F5] dark:bg-[#191012] border border-[#EEDCD6] dark:border-[#3B252A]">
            {(['WOMEN', 'MEN', 'EVERYONE'] as const).map((opt) => {
              const active = interestedIn === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setInterestedIn(opt)}
                  aria-pressed={active}
                  disabled={saving}
                  className={[
                    'min-h-[40px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A]'
                      : 'text-[#75565B] dark:text-[#B89AA0]',
                  ].join(' ')}
                >
                  {t(`profile.lookingForOptions.${opt}`)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]">
              {t('profile.intentionLabel')}
            </span>
            <span className="text-[11px] text-[#75565B] dark:text-[#B89AA0]">
              {t('profile.intentionOptionalHint')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {RELATIONSHIP_INTENTIONS.map((opt) => {
              const active = intention === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setIntention(active ? undefined : opt)}
                  aria-pressed={active}
                  disabled={saving}
                  className={[
                    'min-h-[42px] px-2.5 py-1.5 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer text-center',
                    active
                      ? 'bg-[#C83E4D] text-[#FFFFFF] border-[#C83E4D] dark:bg-[#E05A68] dark:text-[#191012] dark:border-[#E05A68]'
                      : 'bg-[#FFF8F5] dark:bg-[#191012] text-[#75565B] dark:text-[#B89AA0] border-[#EEDCD6] dark:border-[#3B252A] hover:text-[#2D1619] dark:hover:text-[#F7ECEE]',
                  ].join(' ')}
                >
                  {t(`profile.intentionOptions.${opt}`)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="discovery-intention-filter"
            className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]"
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
            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A] focus:border-[#C83E4D] dark:focus:border-[#E05A68] focus:outline-none"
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
          <label
            htmlFor="profile-city-select"
            className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]"
          >
            {t('profile.cityLabel')}
          </label>
          <select
            id="profile-city-select"
            value={city}
            onChange={(e) => setCity(e.target.value as BangladeshCity)}
            disabled={saving}
            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A] focus:border-[#C83E4D] dark:focus:border-[#E05A68] focus:outline-none"
          >
            {BANGLADESH_CITIES.map((c) => (
              <option key={c} value={c}>
                {t(`profile.cities.${c}`)}
              </option>
            ))}
          </select>
          <p className="text-xs text-[#75565B] dark:text-[#B89AA0]">
            {t('profile.cityPrivacyHint')}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]">
            {t('profile.languagesLabel')}
          </span>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[8px] bg-[#FFF8F5] dark:bg-[#191012] border border-[#EEDCD6] dark:border-[#3B252A]">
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
                    'min-h-[40px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer truncate',
                    active
                      ? 'bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A]'
                      : 'text-[#75565B] dark:text-[#B89AA0]',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]">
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

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="profile-bio-input"
              className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]"
            >
              {t('profile.bioLabel')}
            </label>
            <span className="text-xs text-[#75565B] dark:text-[#B89AA0] tabular-nums">
              {bio.length} / {MAX_BIO_LENGTH}
            </span>
          </div>
          <textarea
            id="profile-bio-input"
            rows={3}
            maxLength={MAX_BIO_LENGTH}
            placeholder={t('profile.bioPlaceholder')}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            disabled={saving}
            className="w-full px-3.5 py-2.5 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] placeholder:text-[#75565B] dark:placeholder:text-[#B89AA0] border border-[#EEDCD6] dark:border-[#3B252A] focus:border-[#C83E4D] dark:focus:border-[#E05A68] focus:outline-none resize-none"
          />
          {fieldErrors.bio ? (
            <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
              {fieldErrors.bio}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]">
              {t('profile.interestsLabel')}
            </span>
            <span className="text-xs text-[#75565B] dark:text-[#B89AA0] tabular-nums">
              {interests.length} / {MAX_INTERESTS_PER_PROFILE}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {INTEREST_CATALOG.map((tag) => {
              const selected = interests.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleInterest(tag)}
                  aria-pressed={selected}
                  disabled={saving}
                  className={[
                    'min-h-[38px] px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap',
                    selected
                      ? 'bg-[#C83E4D] text-[#FFFFFF] border-[#C83E4D] dark:bg-[#E05A68] dark:text-[#191012] dark:border-[#E05A68]'
                      : 'bg-[#FFF8F5] dark:bg-[#191012] text-[#75565B] dark:text-[#B89AA0] border-[#EEDCD6] dark:border-[#3B252A] hover:text-[#2D1619] dark:hover:text-[#F7ECEE]',
                  ].join(' ')}
                >
                  {t(`profile.interestTags.${tag}`)}
                </button>
              );
            })}
          </div>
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
