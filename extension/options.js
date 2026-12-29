import { listModels } from './gemini.js';
import { clearAnswers, countSongs } from './store.js';

const form = document.querySelector('form');
const input = document.querySelector('#key');
const save = form.querySelector('[type=submit]');
const remove = document.querySelector('#remove');
const status = document.querySelector('#status');

function say(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('error', isError);
}

function showSaved(saved) {
  remove.hidden = !saved;
  input.placeholder = saved ? 'A key is saved. Paste a new one to replace it.' : 'Paste your key';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  save.disabled = true;
  say('Checking the key…');
  try {
    const apiKey = input.value.trim();
    const list = await listModels(apiKey);
    await chrome.storage.local.set({ apiKey, models: { at: Date.now(), list } });
    input.value = '';
    showSaved(true);
    say('Key saved. Go back to your song on Genius to see the translation.');
  } catch (error) {
    say(error.code === 'key' ? 'Gemini rejected this key. Check that you copied all of it.' : error.message, true);
  } finally {
    save.disabled = false;
  }
});

remove.addEventListener('click', async () => {
  await chrome.storage.local.remove(['apiKey', 'models']);
  showSaved(false);
  say('Key removed.');
});

showSaved(Boolean((await chrome.storage.local.get('apiKey')).apiKey));

const clear = document.querySelector('#clear');

async function showSongs() {
  const count = await countSongs();
  document.querySelector('#songs').textContent = count === 1 ? '1 song saved.' : `${count} songs saved.`;
  clear.disabled = count === 0;
}

clear.addEventListener('click', async () => {
  await clearAnswers();
  await showSongs();
});

await showSongs();
