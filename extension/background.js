import { DEFAULT_LANGUAGE, DEFAULT_MODEL, FALLBACK_MODELS, LANGUAGES } from './config.js';
import { GlanceError, explain, listModels, translate } from './gemini.js';

const DAY = 24 * 60 * 60 * 1000;

// The API key lives in storage.local, which content scripts (and so anything on
// the Genius page) must not be able to read.
const storageLocked = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

const getKey = async () => (await chrome.storage.local.get('apiKey')).apiKey ?? '';

async function getModels() {
  const key = await getKey();
  if (!key) return FALLBACK_MODELS;
  const { models } = await chrome.storage.local.get('models');
  if (models && Date.now() - models.at < DAY) return models.list;
  try {
    const list = await listModels(key);
    if (!list.length) return FALLBACK_MODELS;
    await chrome.storage.local.set({ models: { at: Date.now(), list } });
    return list;
  } catch {
    return models?.list ?? FALLBACK_MODELS;
  }
}

async function cacheKey(parts) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return 't:' + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function cached(parts, fresh, run) {
  const key = await getKey();
  if (!key) throw new GlanceError('no-key', 'Add your Gemini API key to start translating.');
  const id = await cacheKey(parts);
  if (!fresh) {
    const hit = (await chrome.storage.session.get(id))[id];
    if (hit) return hit;
  }
  const result = await run(key);
  // A full cache only means the next visit asks Gemini again.
  await chrome.storage.session.set({ [id]: result }).catch(() => {});
  return result;
}

const handlers = {
  async settings() {
    const { language = DEFAULT_LANGUAGE, model = DEFAULT_MODEL } = await chrome.storage.local.get(['language', 'model']);
    return {
      language,
      model,
      models: await getModels(),
      languages: LANGUAGES.map(({ id, label }) => ({ id, label })),
    };
  },

  async savePreference({ language, model }) {
    await chrome.storage.local.set({ ...(language && { language }), ...(model && { model }) });
  },

  async translate({ model, language, song, sections, fresh }) {
    return cached([model, language, song, sections], fresh, (key) =>
      translate({ key, model, languageId: language, song, sections }));
  },

  async explain({ model, song, sections, passage }) {
    return cached(['explain', model, song, sections, passage], false, (key) =>
      explain({ key, model, song, sections, passage }));
  },

  async openOptions() {
    await chrome.runtime.openOptionsPage();
  },
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handler = Object.hasOwn(handlers, message?.type) && handlers[message.type];
  if (!handler) return false;
  storageLocked
    .then(() => handler(message))
    .then((data) => sendResponse({ data }))
    .catch((error) => {
      if (!(error instanceof GlanceError)) console.error(error);
      sendResponse({
        error: {
          code: error.code ?? 'unknown',
          message: error instanceof GlanceError ? error.message : 'Something went wrong. Try again.',
        },
      });
    });
  return true;
});
