// What Glance keeps in this Chrome profile: answers from Gemini, so a song opened
// again is instant and free, and the slang the user collected.
const PREFIX = 't:';
const MAX_ANSWERS = 300; // about 20 KB for a long song; Chrome allows 10 MB in total
const VERSION = 2; // raise when prompts change, so old answers are not reused

async function keyFor(parts) {
  const bytes = new TextEncoder().encode(JSON.stringify([VERSION, ...parts]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return PREFIX + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function readAnswer(parts) {
  const key = await keyFor(parts);
  return (await chrome.storage.local.get(key))[key]?.value ?? null;
}

const answers = async () =>
  Object.entries(await chrome.storage.local.get(null)).filter(([key]) => key.startsWith(PREFIX));

export async function saveAnswer(parts, kind, value) {
  try {
    const oldest = (await answers()).sort(([, a], [, b]) => a.at - b.at);
    const extra = oldest.length + 1 - MAX_ANSWERS;
    if (extra > 0) await chrome.storage.local.remove(oldest.slice(0, extra).map(([key]) => key));
    await chrome.storage.local.set({ [await keyFor(parts)]: { at: Date.now(), kind, value } });
  } catch (error) {
    console.warn('Glance could not save this answer.', error); // it is still shown
  }
}

export const countSongs = async () => (await answers()).filter(([, { kind }]) => kind === 'song').length;

export const clearAnswers = async () => chrome.storage.local.remove((await answers()).map(([key]) => key));

// ---------- slang collection ----------

export const readSlang = async () => (await chrome.storage.local.get('slang')).slang ?? [];

const sameAs = (phrase) => (item) => item.phrase.toLowerCase() === phrase.toLowerCase();

// One change at a time, so two quick clicks cannot overwrite each other.
let queue = Promise.resolve();
function change(edit) {
  const run = queue.then(async () => {
    const slang = edit(await readSlang());
    await chrome.storage.local.set({ slang });
    return slang;
  });
  queue = run.catch(() => {});
  return run;
}

export const addSlang = (item) =>
  change((list) => [{ ...item, at: Date.now() }, ...list.filter((other) => !sameAs(item.phrase)(other))]);

export const removeSlang = (phrase) => change((list) => list.filter((item) => !sameAs(phrase)(item)));
