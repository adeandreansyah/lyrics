export const DEFAULT_LANGUAGE = 'id';
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

// Shown until a key is saved; afterwards the list comes from the Gemini API.
export const FALLBACK_MODELS = [{ id: DEFAULT_MODEL, label: 'Gemini 3.5 Flash Lite' }];

export const LANGUAGES = [
  {
    id: 'id',
    label: 'Indonesia',
    name: 'everyday conversational Indonesian',
    style:
      'Write the way a young Indonesian would explain the song to a friend: relaxed, warm, instantly understood. ' +
      'Use "aku/kamu" by default; use "gue/lo" only when the narrator is brash or streetwise, and never mix the two in one song. ' +
      'Colloquial forms such as "nggak", "bakal", "udah", "cuma", "banget" are welcome when they fit the mood. ' +
      'Avoid stiff textbook wording ("sangatlah", "merupakan", "diriku ini", "tidaklah") and avoid translationese: ' +
      'drop pronouns Indonesians would drop, prefer active verbs, and restructure sentences freely.',
  },
  {
    id: 'id-formal',
    label: 'Indonesia (Formal)',
    name: 'polished standard Indonesian (bahasa baku)',
    style:
      'Use correct standard Indonesian with "aku/kamu" or "saya/Anda" as suits the narrator, without slang. ' +
      'It must still read smoothly and be easy to understand, never bureaucratic or archaic.',
  },
  { id: 'en', label: 'English', name: 'natural contemporary English', style: 'Use plain, idiomatic English.' },
  { id: 'ms', label: 'Melayu', name: 'natural Malaysian Malay', style: 'Use Malaysian, not Indonesian, vocabulary.' },
  {
    id: 'jv',
    label: 'Jawa',
    name: 'everyday Javanese (ngoko) in Latin script',
    style: 'Use familiar ngoko as spoken between friends.',
  },
  {
    id: 'su',
    label: 'Sunda',
    name: 'everyday Sundanese (loma) in Latin script',
    style: 'Use familiar loma as spoken between friends.',
  },
];
