import { DEFAULT_LANGUAGE, DEFAULT_MODEL, FALLBACK_MODELS, LANGUAGES } from './config.js';
import { GlanceError, explain, listModels, translate } from './gemini.js';
import { addSlang, readAnswer, readSlang, removeSlang, saveAnswer } from './store.js';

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

async function requireKey() {
  const key = await getKey();
  if (!key) throw new GlanceError('no-key', 'Add your Gemini API key to start translating.');
  return key;
}

function toReply(error) {
  if (!(error instanceof GlanceError)) console.error(error);
  return {
    code: error.code ?? 'unknown',
    message: error instanceof GlanceError ? error.message : 'Something went wrong. Try again.',
  };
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

  async explain({ model, song, sections, passage, annotations }) {
    const parts = ['explain', model, song, sections, passage, annotations];
    const saved = await readAnswer(parts);
    if (saved) return saved;
    const result = await explain({ key: await requireKey(), model, song, sections, passage, annotations });
    await saveAnswer(parts, 'explanation', result);
    return result;
  },

  slang: readSlang,
  addSlang: ({ item }) => addSlang(item),
  removeSlang: ({ phrase }) => removeSlang(phrase),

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
    .catch((error) => sendResponse({ error: toReply(error) }));
  return true;
});

// Translations use a port, so lines can be shown as they arrive. Closing the port
// (another song, another language) stops Gemini.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'translate') return;
  const stop = new AbortController();
  port.onDisconnect.addListener(() => stop.abort());
  const post = (message) => {
    if (!stop.signal.aborted) port.postMessage(message);
  };

  port.onMessage.addListener(async ({ model, language, song, sections, fresh }) => {
    try {
      await storageLocked;
      const parts = ['song', model, language, song, sections];
      const saved = fresh ? null : await readAnswer(parts);
      if (saved) {
        post({ done: saved });
        return;
      }
      let last = 0;
      const result = await translate({
        key: await requireKey(), model, languageId: language, song, sections, signal: stop.signal,
        onPartial(partial) {
          if (Date.now() - last < 120) return;
          last = Date.now();
          post({ partial });
        },
      });
      await saveAnswer(parts, 'song', result);
      post({ done: result });
    } catch (error) {
      if (!stop.signal.aborted) post({ error: toReply(error) });
    }
  });
});
