import React, { useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import {
  AppLocale,
  BANGLADESH_DISTRICTS,
  DiscoveryIntentionFilter,
  DiscoveryPreferencesDTO,
  GenderIdentity,
  InterestPreference,
  MAX_BIO_LENGTH,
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
import { InterestPicker } from './InterestPicker';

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

  const quickDistricts = useMemo(() => {
    const query = location.trim().toLowerCase();
    if (!query) return BANGLADESH_DISTRICTS.slice(0, 8);
    const matches = BANGLADESH_DISTRICTS.filter((d) =>
      d.toLowerCase().includes(query)
    );
    return (matches.length > 0 ? matches : BANGLADESH_DISTRICTS).slice(0, 8);
  }, [location]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFieldErrors({});

    const parsedMin = Number(minAge);
    const parsedMax = Number(maxAge);
    const resolvedLocation = location.trim() || profile.city;
    const resolvedCity = resolveBangladeshCity(resolvedLocation);

    const profileInput: UpsertProfileInput = {
      displayName,
      gender,
      genderCustom: gender === 'CUSTOM' ? genderCustom.trim() : undefined,
      interestedIn,
      intention,
      city: resolvedCity,
      location: resolvedLocation,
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
          <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {t('profile.genderLabel')}
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {(['WOMAN', 'MAN', 'NON_BINARY', 'CUSTOM'] as const).map((opt) => {
              const active = gender === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setGender(opt)}
                  aria-pressed={active}
                  disabled={saving}
                  className={[
                    'min-h-[42px] px-2.5 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap',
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
                onChange={(e) => setGenderCustom(e.target.value)}
                errorText={fieldErrors.genderCustom}
                disabled={saving}
              />
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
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
                  disabled={saving}
                  className={[
                    'min-h-[40px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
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

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
              {t('profile.intentionLabel')}
            </span>
            <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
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
          <label
            htmlFor="profile-location-input"
            className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
          >
            {t('profile.cityLabel')}
          </label>
          <div className="relative">
            <MapPin
              className="w-4 h-4 text-[#71717A] dark:text-[#A1A1AA] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="profile-location-input"
              type="text"
              value={location}
              maxLength={64}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t('onboarding.locationPlaceholder')}
              disabled={saving}
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none"
            />
          </div>
          {fieldErrors.location ? (
            <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
              {fieldErrors.location}
            </p>
          ) : (
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t('profile.cityPrivacyHint')}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {quickDistricts.map((district) => {
              const active =
                location.trim().toLowerCase() === district.toLowerCase();
              return (
                <button
                  key={district}
                  type="button"
                  onClick={() => setLocation(district)}
                  disabled={saving}
                  className={[
                    'min-h-[34px] px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer',
                    active
                      ? 'bg-[#FCE4E6] text-[#DC2636] border-[#F2C6CA] dark:bg-[#2A1215] dark:text-[#FAFAFA] dark:border-[#593038]'
                      : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#71717A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#262626]',
                  ].join(' ')}
                >
                  {district}
                </button>
              );
            })}
          </div>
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
                    'min-h-[40px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer truncate',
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

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="profile-bio-input"
              className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
            >
              {t('profile.bioLabel')}
            </label>
            <span className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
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
            className="w-full px-3.5 py-2.5 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none resize-none"
          />
          {fieldErrors.bio ? (
            <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
              {fieldErrors.bio}
            </p>
          ) : null}
        </div>

        <InterestPicker
          value={interests}
          onChange={setInterests}
          disabled={saving}
        />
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
