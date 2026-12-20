import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  DomainErrorCode,
  INTEREST_CATALOG,
  MAX_CUSTOM_INTEREST_LENGTH,
  MAX_INTERESTS_PER_PROFILE,
  isDomainError,
  isPresetInterestTag,
  sanitizeInterestsList,
} from '../../domain';
import { Button, getInterestChipTone } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface InterestPickerProps {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  label?: string;
}

const SELECTED_TONE_CLASSES = {
  rose: 'bg-[#FCE4E6] text-[#09090B] border-[#F2C6CA] dark:bg-[#3D1F25] dark:text-[#FAFAFA] dark:border-[#593038]',
  peach:
    'bg-[#FDEBD9] text-[#09090B] border-[#F0D1B4] dark:bg-[#3D2A1E] dark:text-[#FAFAFA] dark:border-[#593E2D]',
  butter:
    'bg-[#FFF2CC] text-[#09090B] border-[#E8D69E] dark:bg-[#3B321A] dark:text-[#FAFAFA] dark:border-[#574A28]',
  lavender:
    'bg-[#EFE6FA] text-[#09090B] border-[#D8C7EE] dark:bg-[#302440] dark:text-[#FAFAFA] dark:border-[#47365E]',
} as const;

export function InterestPicker({
  value,
  onChange,
  disabled = false,
  label,
}: InterestPickerProps) {
  const { t } = useI18n();
  const [customDraft, setCustomDraft] = useState('');
  const [inputError, setInputError] = useState<string | undefined>();

  const atLimit = value.length >= MAX_INTERESTS_PER_PROFILE;
  const customTags = value.filter((tag) => !isPresetInterestTag(tag));

  const togglePreset = (tag: string) => {
    setInputError(undefined);
    const existingIndex = value.findIndex(
      (item) => item.toLowerCase() === tag.toLowerCase()
    );
    if (existingIndex >= 0) {
      onChange(value.filter((_, idx) => idx !== existingIndex));
      return;
    }
    if (value.length >= MAX_INTERESTS_PER_PROFILE) {
      setInputError(
        t('profile.interestLimitReached').replace(
          '{max}',
          String(MAX_INTERESTS_PER_PROFILE)
        )
      );
      return;
    }
    onChange([...value, tag]);
  };

  const handleAddCustom = () => {
    const trimmed = customDraft.trim().replace(/\s+/g, ' ');
    if (!trimmed) return;
    setInputError(undefined);

    const existingLower = new Set(value.map((item) => item.toLowerCase()));
    const matchedPreset = INTEREST_CATALOG.find(
      (tag) => t(`profile.interestTags.${tag}`).toLowerCase() === trimmed.toLowerCase()
    );
    const candidate = matchedPreset ?? trimmed;

    if (existingLower.has(candidate.toLowerCase())) {
      setInputError(t('profile.customInterestDuplicate'));
      return;
    }

    if (candidate.length > MAX_CUSTOM_INTEREST_LENGTH) {
      setInputError(
        t('profile.customInterestTooLong').replace(
          '{max}',
          String(MAX_CUSTOM_INTEREST_LENGTH)
        )
      );
      return;
    }

    if (value.length >= MAX_INTERESTS_PER_PROFILE) {
      setInputError(
        t('profile.interestLimitReached').replace(
          '{max}',
          String(MAX_INTERESTS_PER_PROFILE)
        )
      );
      return;
    }

    try {
      const sanitized = sanitizeInterestsList([...value, candidate]);
      onChange(sanitized);
      setCustomDraft('');
    } catch (err) {
      if (isDomainError(err) && err.code === DomainErrorCode.VALIDATION_ERROR) {
        setInputError(err.message);
      } else {
        setInputError(t('profile.customInterestInvalid'));
      }
    }
  };

  const handleRemoveTag = (tag: string) => {
    setInputError(undefined);
    onChange(value.filter((item) => item !== tag));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
          {label ?? t('profile.interestsLabel')}
        </span>
        <span className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
          {value.length} / {MAX_INTERESTS_PER_PROFILE}
        </span>
      </div>

      {/* Custom added interests with quick remove button */}
      {customTags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {customTags.map((tag, idx) => {
            const tone = getInterestChipTone(tag || idx);
            return (
              <span
                key={tag}
                className={[
                  'inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full border text-xs font-medium whitespace-nowrap',
                  SELECTED_TONE_CLASSES[tone],
                ].join(' ')}
              >
                <span>{tag}</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemoveTag(tag)}
                  aria-label={`${t('common.delete')} ${tag}`}
                  className="w-5 h-5 inline-flex items-center justify-center rounded-full hover:bg-[#09090B]/10 dark:hover:bg-[#FAFAFA]/15 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <X className="w-3 h-3 stroke-[2]" aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
      ) : null}

      {/* Preset interests catalog */}
      <div className="flex flex-wrap gap-2">
        {INTEREST_CATALOG.map((tag, idx) => {
          const selected = value.some(
            (item) => item.toLowerCase() === tag.toLowerCase()
          );
          const tone = getInterestChipTone(idx);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => togglePreset(tag)}
              aria-pressed={selected}
              disabled={disabled || (!selected && atLimit)}
              className={[
                'min-h-[38px] px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50',
                selected
                  ? SELECTED_TONE_CLASSES[tone]
                  : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#71717A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#262626] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
              ].join(' ')}
            >
              {t(`profile.interestTags.${tag}`)}
            </button>
          );
        })}
      </div>

      {/* Add custom interest input */}
      <div className="flex flex-col gap-1.5 pt-1">
        <label
          htmlFor="custom-interest-input"
          className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]"
        >
          {t('profile.addCustomInterestLabel')}
        </label>
        <div className="flex items-center gap-2">
          <input
            id="custom-interest-input"
            type="text"
            value={customDraft}
            maxLength={MAX_CUSTOM_INTEREST_LENGTH}
            disabled={disabled || atLimit}
            placeholder={t('profile.addCustomInterestPlaceholder')}
            onChange={(e) => {
              setCustomDraft(e.target.value);
              if (inputError) setInputError(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustom();
              }
            }}
            className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none disabled:opacity-50"
          />
          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={disabled || atLimit || customDraft.trim().length === 0}
            onClick={handleAddCustom}
            className="shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
            <span>{t('profile.addCustomInterestButton')}</span>
          </Button>
        </div>
        {inputError ? (
          <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
            {inputError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
