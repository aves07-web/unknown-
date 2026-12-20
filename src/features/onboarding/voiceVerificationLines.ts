import { AppLocale } from '../../domain';

const EN_VERIFICATION_LINES = [
  'My name is verified and I am opening my account today.',
  'I confirm I am opening this UNKNOWN profile honestly today.',
  'This is my real voice verifying my new account.',
  'Today I am verifying my voice to open my profile safely.',
  'I promise to treat every person here with kindness and respect.',
  'My photo and voice both belong to me as an adult member.',
  'I am speaking this line live to verify my new ID.',
] as const;

const BN_VERIFICATION_LINES = [
  'আমার নাম যাচাই করা হয়েছে এবং আমি আজ নিজের অ্যাকাউন্ট খুলছি।',
  'আমি সততার সাথে আজ আমার নতুন অ্যাকাউন্টটি খুলছি।',
  'এটি আমার নিজস্ব কণ্ঠ এবং আমি আমার আইডি যাচাই করছি।',
  'নিরাপদভাবে প্রোফাইল খোলার জন্য আমি আজ এই বাক্যটি বলছি।',
  'আমি এখানে সবার সাথে সম্মান ও ভদ্রতার সাথে কথা বলবো।',
  'আমার ছবি এবং কণ্ঠ দুটিই প্রাপ্তবয়স্ক সদস্য হিসেবে আমার নিজের।',
] as const;

export function pickRandomVerificationLine(
  locale: AppLocale,
  excludeLine?: string
): string {
  const pool = locale === 'bn' ? BN_VERIFICATION_LINES : EN_VERIFICATION_LINES;
  const candidates = excludeLine
    ? pool.filter((line) => line !== excludeLine)
    : [...pool];
  const source = candidates.length > 0 ? candidates : [...pool];
  const idx = Math.floor(Math.random() * source.length);
  return source[idx] ?? source[0];
}
