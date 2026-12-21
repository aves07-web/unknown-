import React, { useMemo } from 'react';
import { MapPin } from 'lucide-react';
import {
  BANGLADESH_DISTRICTS,
  GenderIdentity,
  InterestPreference,
  MAX_BIO_LENGTH,
  RELATIONSHIP_INTENTIONS,
  RelationshipIntention,
} from '../../domain';
import { Input } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface IdentityFormSectionProps {
  displayName: string;
  onChangeDisplayName: (value: string) => void;
  displayNameError?: string;
  displayNamePlaceholder?: string;
  birthdateSlot?: React.ReactNode;
  gender: GenderIdentity;
  onChangeGender: (value: GenderIdentity) => void;
  genderCustom: string;
  onChangeGenderCustom: (value: string) => void;
  genderCustomError?: string;
  interestedIn: InterestPreference;
  onChangeInterestedIn: (value: InterestPreference) => void;
  disabled?: boolean;
}

export function IdentityFormSection({
  displayName,
  onChangeDisplayName,
  displayNameError,
  displayNamePlaceholder,
  birthdateSlot,
  gender,
  onChangeGender,
  genderCustom,
  onChangeGenderCustom,
  genderCustomError,
  interestedIn,
  onChangeInterestedIn,
  disabled = false,
}: IdentityFormSectionProps) {
  const { t } = useI18n();

  return (
    <div className="flex flex-col gap-4">
      <Input
        label={t('profile.displayNameLabel')}
        helperText={t('profile.displayNameHelper')}
        placeholder={displayNamePlaceholder}
        value={displayName}
        onChange={(e) => onChangeDisplayName(e.target.value)}
        errorText={displayNameError}
        disabled={disabled}
        maxLength={24}
      />

      {birthdateSlot}

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
          {t('profile.genderLabel')}
        </span>
        <div className="grid grid-cols-2 gap-2">
          {(['WOMAN', 'MAN', 'NON_BINARY', 'CUSTOM'] as const).map((opt) => {
            const active = gender === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => onChangeGender(opt)}
                aria-pressed={active}
                disabled={disabled}
                className={[
                  'min-h-[44px] px-3 py-2 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer text-center whitespace-nowrap',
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
              onChange={(e) => onChangeGenderCustom(e.target.value)}
              errorText={genderCustomError}
              disabled={disabled}
            />
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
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
                onClick={() => onChangeInterestedIn(opt)}
                aria-pressed={active}
                disabled={disabled}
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
  );
}

export interface LocationIntentionBioSectionProps {
  location: string;
  onChangeLocation: (value: string) => void;
  locationError?: string;
  locationInputId?: string;
  intention: RelationshipIntention | undefined;
  onChangeIntention: (value: RelationshipIntention | undefined) => void;
  allowClearIntention?: boolean;
  bio: string;
  onChangeBio: (value: string) => void;
  bioError?: string;
  bioInputId?: string;
  disabled?: boolean;
}

export function LocationIntentionBioSection({
  location,
  onChangeLocation,
  locationError,
  locationInputId = 'shared-location-input',
  intention,
  onChangeIntention,
  allowClearIntention = false,
  bio,
  onChangeBio,
  bioError,
  bioInputId = 'shared-bio-input',
  disabled = false,
}: LocationIntentionBioSectionProps) {
  const { t } = useI18n();

  const quickDistricts = useMemo(() => {
    const query = location.trim().toLowerCase();
    if (!query) return BANGLADESH_DISTRICTS.slice(0, 8);
    const matches = BANGLADESH_DISTRICTS.filter((d) =>
      d.toLowerCase().includes(query)
    );
    return (matches.length > 0 ? matches : BANGLADESH_DISTRICTS).slice(0, 8);
  }, [location]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label
          htmlFor={locationInputId}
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
            id={locationInputId}
            type="text"
            value={location}
            maxLength={64}
            onChange={(e) => onChangeLocation(e.target.value)}
            placeholder={t('onboarding.locationPlaceholder')}
            disabled={disabled}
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

        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {quickDistricts.map((district) => {
            const isSelected =
              location.trim().toLowerCase() === district.toLowerCase();
            return (
              <button
                key={district}
                type="button"
                onClick={() => onChangeLocation(district)}
                disabled={disabled}
                className={[
                  'min-h-[36px] px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap',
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
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {t('profile.intentionLabel')}
          </span>
          {allowClearIntention ? (
            <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              {t('profile.intentionOptionalHint')}
            </span>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {RELATIONSHIP_INTENTIONS.map((opt) => {
            const active = intention === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() =>
                  onChangeIntention(
                    allowClearIntention && active ? undefined : opt
                  )
                }
                aria-pressed={active}
                disabled={disabled}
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

      <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-4 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={bioInputId}
            className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
          >
            {t('profile.bioLabel')}
          </label>
          <span className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
            {bio.length} / {MAX_BIO_LENGTH}
          </span>
        </div>
        <textarea
          id={bioInputId}
          rows={3}
          maxLength={MAX_BIO_LENGTH}
          placeholder={t('profile.bioPlaceholder')}
          value={bio}
          onChange={(e) => onChangeBio(e.target.value)}
          disabled={disabled}
          className={[
            'w-full px-3.5 py-2.5 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border focus:outline-none resize-none',
            bioError
              ? 'border-[#9B1C2E] dark:border-[#F06475]'
              : 'border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945]',
          ].join(' ')}
        />
        {bioError ? (
          <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
            {bioError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
