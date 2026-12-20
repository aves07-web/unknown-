export type PastelChipTone = 'rose' | 'peach' | 'butter' | 'lavender';

const PASTEL_TONE_ORDER: readonly PastelChipTone[] = [
  'rose',
  'peach',
  'butter',
  'lavender',
];

const PASTEL_CHIP_CLASSES: Record<PastelChipTone, string> = {
  rose: 'bg-[#FCE4E6] text-[#09090B] border-[#F2C6CA] dark:bg-[#3D1F25] dark:text-[#FAFAFA] dark:border-[#593038]',
  peach:
    'bg-[#FDEBD9] text-[#09090B] border-[#F0D1B4] dark:bg-[#3D2A1E] dark:text-[#FAFAFA] dark:border-[#593E2D]',
  butter:
    'bg-[#FFF2CC] text-[#09090B] border-[#E8D69E] dark:bg-[#3B321A] dark:text-[#FAFAFA] dark:border-[#574A28]',
  lavender:
    'bg-[#EFE6FA] text-[#09090B] border-[#D8C7EE] dark:bg-[#302440] dark:text-[#FAFAFA] dark:border-[#47365E]',
};

export function getInterestChipTone(
  keyOrIndex: string | number
): PastelChipTone {
  if (typeof keyOrIndex === 'number') {
    const safeIdx = Math.abs(Math.floor(keyOrIndex)) % PASTEL_TONE_ORDER.length;
    return PASTEL_TONE_ORDER[safeIdx];
  }
  let hash = 0;
  for (let i = 0; i < keyOrIndex.length; i += 1) {
    hash = (hash * 31 + keyOrIndex.charCodeAt(i)) >>> 0;
  }
  return PASTEL_TONE_ORDER[hash % PASTEL_TONE_ORDER.length];
}

export function getInterestChipClasses(
  keyOrIndex: string | number,
  extraClasses = ''
): string {
  const tone = getInterestChipTone(keyOrIndex);
  return [
    'inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-medium whitespace-nowrap',
    PASTEL_CHIP_CLASSES[tone],
    extraClasses,
  ]
    .filter(Boolean)
    .join(' ');
}

export interface InterestChipProps {
  label: string;
  toneKey: string | number;
  className?: string;
}

export function InterestChip({
  label,
  toneKey,
  className = '',
}: InterestChipProps) {
  return <span className={getInterestChipClasses(toneKey, className)}>{label}</span>;
}
