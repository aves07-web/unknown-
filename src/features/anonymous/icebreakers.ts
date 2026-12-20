import { AppLocale } from '../../domain';

export interface IcebreakerPrompt {
  id: string;
  tag: string;
  en: string;
  bn: string;
}

const TAGGED_ICEBREAKERS: IcebreakerPrompt[] = [
  {
    id: 'music_1',
    tag: 'music',
    en: 'What song or album has been on repeat for you this month?',
    bn: 'এই মাসে কোন গান বা অ্যালবামটি বারবার শুনছেন?',
  },
  {
    id: 'music_2',
    tag: 'music',
    en: 'Rainy evening in Bangladesh: Rabindra Sangeet, indie acoustic, or something unexpected?',
    bn: 'বৃষ্টির সন্ধ্যায় আপনার পছন্দ কী—রবীন্দ্রসঙ্গীত, অ্যাকুস্টিক গান, নাকি অন্য কিছু?',
  },
  {
    id: 'tea_1',
    tag: 'tea_coffee',
    en: 'Tong er cha on a street corner or a quiet café pour-over—which wins?',
    bn: 'রাস্তার ধারে টং-এর চা নাকি নিরিবিলি ক্যাফের কফি—আপনার কোনটি বেশি পছন্দ?',
  },
  {
    id: 'tea_2',
    tag: 'tea_coffee',
    en: 'How do you take your tea or coffee on a slow Friday afternoon?',
    bn: 'ছুটির দিনের বিকেলে আপনার চা বা কফি ঠিক কেমন হলে ভালো লাগে?',
  },
  {
    id: 'books_1',
    tag: 'books',
    en: 'What book stayed with you long after you finished the last page?',
    bn: 'পড়া শেষ করার অনেক দিন পরও কোন বইটি আপনার মনে গেঁথে ছিল?',
  },
  {
    id: 'books_2',
    tag: 'books',
    en: 'Do you prefer fiction you can get lost in or essays that spark ideas?',
    bn: 'গল্প-উপন্যাসে হারিয়ে যেতে বেশি ভালো লাগে, নাকি ভাবনা জাগানো প্রবন্ধ পড়তে?',
  },
  {
    id: 'travel_1',
    tag: 'travel',
    en: 'Hills, haor, or sea—which corner of Bangladesh feels most peaceful to you?',
    bn: 'পাহাড়, হাওর নাকি সমুদ্র—বাংলাদেশের কোন জায়গায় সবচেয়ে শান্তি খুঁজে পান?',
  },
  {
    id: 'travel_2',
    tag: 'travel',
    en: 'When you visit a new place, are you an early-morning walker or a slow-café observer?',
    bn: 'নতুন জায়গায় গেলে সকালে হাঁটতে বের হন, নাকি ধীরেসুস্থে শহর দেখতে ভালোবাসেন?',
  },
  {
    id: 'cinema_1',
    tag: 'cinema',
    en: 'What is a film you could comfortably rewatch on any weekend?',
    bn: 'কোন সিনেমাটি যেকোনো ছুটির দিনে অনায়াসে আরেকবার দেখতে পারেন?',
  },
  {
    id: 'cinema_2',
    tag: 'cinema',
    en: 'Do you gravitate toward slow slice-of-life films, thrillers, or classic cinema?',
    bn: 'জীবনের গল্পের সিনেমা, থ্রিলার নাকি ক্লাসিক—কোন ঘরানা বেশি টানে?',
  },
  {
    id: 'art_1',
    tag: 'art_design',
    en: 'Where do you usually notice good design or beauty in everyday city life?',
    bn: 'দৈনন্দিন শহরের ব্যস্ততায় কোন ছোট জিনিস বা ডিজাইন আপনার নজর কাড়ে?',
  },
  {
    id: 'cooking_1',
    tag: 'cooking',
    en: 'What is one comfort dish you never get tired of cooking or eating?',
    bn: 'কোন খাবারটি রান্না করতে বা খেতে আপনার কখনোই একঘেয়ে লাগে না?',
  },
  {
    id: 'cricket_1',
    tag: 'cricket',
    en: 'Best cricket memory you watched live or with friends?',
    bn: 'বন্ধুদের সাথে বা সরাসরি দেখা আপনার সবচেয়ে প্রিয় ক্রিকেট স্মৃতি কী?',
  },
  {
    id: 'photo_1',
    tag: 'photography',
    en: 'Golden hour street scenes, architecture, or quiet portraits—what catches your lens?',
    bn: 'সোনালী বিকেলের রাস্তা, স্থাপত্য নাকি মানুষের অভিব্যক্তি—ছবিতে কোনটি বেশি টানে?',
  },
  {
    id: 'tech_1',
    tag: 'tech',
    en: 'What is one thoughtful piece of technology you genuinely appreciate using daily?',
    bn: 'প্রতিদিনের কাজে কোন প্রযুক্তি বা টুলটি আপনার কাছে সত্যিই দরকারি মনে হয়?',
  },
  {
    id: 'fitness_1',
    tag: 'fitness',
    en: 'Morning walks, evening runs, or a sport—how do you like to recharge your energy?',
    bn: 'সকালের হাঁটা, দৌড় নাকি কোনো খেলা—শরীর ও মন চাঙ্গা রাখতে কী করেন?',
  },
  {
    id: 'board_games_1',
    tag: 'board_games',
    en: 'Strategy games that take two hours or fast rounds that spark laughter?',
    bn: 'দীর্ঘ কৌশলের খেলা বেশি পছন্দ, নাকি চটজলদি মজার বোর্ড গেম?',
  },
];

const GENERAL_ICEBREAKERS: IcebreakerPrompt[] = [
  {
    id: 'gen_1',
    tag: 'general',
    en: 'What small routine makes an ordinary weekday feel calmer for you?',
    bn: 'কোন ছোট অভ্যাসটি একটি সাধারণ কর্মদিবসকেও একটু শান্ত করে তোলে?',
  },
  {
    id: 'gen_2',
    tag: 'general',
    en: 'If we had a free Sunday afternoon with zero rush, how would you spend it?',
    bn: 'তাড়াহুড়োহীন একটি ছুটির বিকেল পেলে কীভাবে কাটাতে চাইতেন?',
  },
  {
    id: 'gen_3',
    tag: 'general',
    en: 'What is something you changed your mind about in the last year?',
    bn: 'গত এক বছরে এমন কোনো বিষয় আছে যেটা নিয়ে আপনার দৃষ্টিভঙ্গি বদলেছে?',
  },
  {
    id: 'gen_4',
    tag: 'general',
    en: 'Are you more energized by a deep 1-on-1 talk or a lively small table with friends?',
    bn: 'একান্ত গভীর কথোপকথন বেশি ভালো লাগে, নাকি বন্ধুদের সাথে ছোট আড্ডা?',
  },
];

function hashSeed(value: string): number {
  let acc = 0;
  for (let i = 0; i < value.length; i += 1) {
    acc = (acc * 31 + value.charCodeAt(i)) >>> 0;
  }
  return acc;
}

export function buildIcebreakerDeck(
  sessionId: string,
  sharedInterests: string[] = []
): IcebreakerPrompt[] {
  const sharedSet = new Set(sharedInterests);
  const matching = TAGGED_ICEBREAKERS.filter((p) => sharedSet.has(p.tag));
  const combined =
    matching.length > 0
      ? [...matching, ...GENERAL_ICEBREAKERS]
      : [...GENERAL_ICEBREAKERS, ...TAGGED_ICEBREAKERS.slice(0, 4)];

  if (combined.length <= 1) return combined;
  const startOffset = hashSeed(sessionId) % combined.length;
  return [...combined.slice(startOffset), ...combined.slice(0, startOffset)];
}

export function getIcebreakerText(
  prompt: IcebreakerPrompt,
  locale: AppLocale
): string {
  return locale === 'bn' ? prompt.bn : prompt.en;
}
