(() => {
  const { findContainers, extract, parse, textRanges } = globalThis.GlanceLyrics;
  const HIGHLIGHT = 'glance-lyrics';
  const asset = (name) => chrome.runtime.getURL(`assets/${name}.svg`);

  let song = null; // { path, title, sections } for the current page
  let settings = null;
  let result = null;
  let errorCode = null;
  let requestId = 0;
  let pageSignature = '';

  // ---------- helpers ----------

  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else if (name in node && name !== 'role') node[name] = value;
      else node.setAttribute(name, value);
    }
    node.append(...children.filter(Boolean));
    return node;
  }

  const icon = (name, width, height, className = '') => h('img', { src: asset(name), width, height, alt: '', className });

  async function send(type, payload = {}) {
    let reply;
    try {
      reply = await chrome.runtime.sendMessage({ type, ...payload });
    } catch {
      throw { code: 'reload', message: 'Glance was updated. Reload this page to keep using it.' };
    }
    if (!reply) throw { code: 'unknown', message: 'Something went wrong. Try again.' };
    if (reply.error) throw reply.error;
    return reply.data;
  }

  // ---------- interface ----------

  const host = document.createElement('glance-root');
  const root = host.attachShadow({ mode: 'closed' });

  const launcher = h('button', { className: 'launcher', type: 'button', hidden: true, onclick: open },
    icon('logo', 24, 24), h('span', { textContent: 'Translate' }));

  const languageLabel = h('span', { textContent: 'Indonesia' });
  const modelLabel = h('span', { textContent: 'Gemini 3.5 Flash Lite' });
  const languageChip = h('button', { className: 'chip', type: 'button', 'aria-label': 'Language', 'aria-haspopup': 'menu', onclick: () => pick('language') },
    languageLabel, icon('down', 16, 16));
  const modelChip = h('button', { className: 'chip', type: 'button', 'aria-label': 'Gemini model', 'aria-haspopup': 'menu', onclick: () => pick('model') },
    modelLabel, icon('down', 16, 16));
  const more = h('button', { className: 'more', type: 'button', 'aria-label': 'More options', 'aria-haspopup': 'menu', onclick: openMore },
    icon('menu', 16, 16));
  const card = h('div', { className: 'card', tabIndex: 0, 'aria-live': 'polite' });

  const drawer = h('aside', { className: 'drawer', role: 'dialog', 'aria-label': 'Glance lyric translation' },
    icon('glow', 486, 1418, 'glow'),
    h('div', { className: 'header' }, icon('logo', 28, 28), h('img', { src: asset('wordmark'), width: 103, height: 18, alt: 'Glance', className: 'wordmark' }), more),
    h('div', { className: 'controls' }, languageChip, modelChip),
    card);

  root.append(h('link', { rel: 'stylesheet', href: chrome.runtime.getURL('drawer.css'), onload: () => host.style.removeProperty('display') }), launcher, drawer);
  host.style.display = 'none'; // until the stylesheet is in
  document.documentElement.append(host);

  // ---------- menus ----------

  let popover = null;
  let popoverAnchor = null;

  function closePopover() {
    popover?.remove();
    popover = popoverAnchor = null;
  }

  function showPopover(anchor, items) {
    const wasOpen = popoverAnchor === anchor;
    closePopover();
    if (wasOpen) return;
    popoverAnchor = anchor;
    popover = h('div', { className: 'popover', role: 'menu' },
      ...items.map(({ label, checked, run }) =>
        h('button', {
          type: 'button',
          textContent: label,
          role: checked === undefined ? 'menuitem' : 'menuitemradio',
          ...(checked !== undefined && { 'aria-checked': String(checked) }),
          onclick: () => { closePopover(); anchor.focus(); run(); },
        })));
    const a = anchor.getBoundingClientRect();
    const d = drawer.getBoundingClientRect();
    popover.style.top = `${a.bottom - d.top + 8}px`;
    if (anchor === more) popover.style.right = '24px';
    else popover.style.left = `${a.left - d.left}px`;
    drawer.append(popover);
    // Keep a wide menu inside the drawer.
    const overflow = popover.getBoundingClientRect().right - (d.right - 24);
    if (overflow > 0 && anchor !== more) popover.style.left = `${Math.max(24, a.left - d.left - overflow)}px`;
    (popover.querySelector('[aria-checked="true"]') ?? popover.firstChild)?.focus();
  }

  async function pick(kind) {
    if (!settings) return;
    const options = kind === 'language' ? settings.languages : settings.models;
    const anchor = kind === 'language' ? languageChip : modelChip;
    showPopover(anchor, options.map(({ id, label }) => ({
      label,
      checked: id === settings[kind],
      run: () => {
        if (settings[kind] === id) return;
        settings[kind] = id;
        showSettings();
        send('savePreference', { [kind]: id }).catch(() => {});
        translate();
      },
    })));
  }

  function openMore() {
    showPopover(more, [
      ...(result
        ? [
            { label: 'Translate again', run: () => translate({ fresh: true }) },
            { label: 'Copy translation', run: copy },
          ]
        : []),
      { label: 'Settings', run: () => send('openOptions').catch(showError) },
      { label: 'Close', run: close },
    ]);
  }

  function copy() {
    const text = song.sections
      .map((s) => [s.title, ...s.lines.map((l) => result.lines[l.id]?.translation ?? l.text)].filter(Boolean).join('\n'))
      .join('\n\n');
    navigator.clipboard.writeText(text).catch(() => {});
  }

  function showSettings() {
    const label = (list, id) => list.find((item) => item.id === id)?.label ?? id;
    languageLabel.textContent = label(settings.languages, settings.language);
    modelLabel.textContent = label(settings.models, settings.model);
  }

  // ---------- card content ----------

  const skeleton = (width) => {
    const bar = h('div', { className: 'skeleton' });
    bar.style.width = width;
    return bar;
  };

  function renderLine(line, loading) {
    const translated = result?.lines[line.id];
    // Lines Gemini left as they are (ad-libs, names) are shown once.
    const same = translated && translated.translation.trim().toLowerCase() === line.text.toLowerCase();
    return h('div', { className: 'line' },
      h('div', { className: 'pair' },
        !same && h('p', { className: 'original', textContent: line.text }),
        loading && skeleton(`${Math.min(95, 30 + line.text.length)}%`),
        translated && h('p', { className: 'translation', textContent: translated.translation })),
      translated?.note && h('div', { className: 'note' },
        h('div', { className: 'pair' },
          h('p', { className: 'original', textContent: translated.note.phrase }),
          h('p', { className: 'translation', textContent: translated.note.meaning }))));
  }

  function renderSong({ loading = false } = {}) {
    card.setAttribute('aria-busy', String(loading));
    card.replaceChildren(
      h('section', { className: 'overview' },
        h('h2', { className: 'title', textContent: 'Overview' }),
        ...(loading ? [skeleton('100%'), skeleton('92%'), skeleton('60%')] : [h('p', { textContent: result.overview })])),
      h('div', { className: 'sections' },
        ...song.sections.map((section) =>
          h('section', { className: 'section' },
            section.title && h('h2', { className: 'title', textContent: section.title }),
            h('div', { className: 'lines' }, ...section.lines.map((line) => renderLine(line, loading)))))));
  }

  function showError({ code, message }) {
    errorCode = code;
    const needsKey = code === 'no-key' || code === 'key';
    card.setAttribute('aria-busy', 'false');
    card.replaceChildren(
      h('section', { className: 'overview' },
        h('h2', { className: 'title', textContent: code === 'no-key' ? 'Connect Gemini' : 'Translation failed' }),
        h('p', { textContent: message ?? 'Something went wrong. Try again.' }),
        code !== 'reload' && h('button', {
          className: 'action',
          type: 'button',
          textContent: needsKey ? 'Open settings' : 'Try again',
          onclick: () => (needsKey ? send('openOptions').catch(showError) : start()),
        })));
  }

  // ---------- translating ----------

  async function translate({ fresh = false } = {}) {
    const id = ++requestId;
    result = null;
    errorCode = null;
    renderSong({ loading: true });
    card.scrollTop = 0;
    try {
      const { model, language } = settings;
      const reply = await send('translate', {
        model, language, fresh, song: song.title, sections: song.unique,
      });
      if (id !== requestId) return;
      result = reply;
      renderSong();
    } catch (error) {
      if (id === requestId) showError(error);
    }
  }

  async function start() {
    const path = song.path;
    try {
      settings = await send('settings');
      if (song?.path !== path) return;
      showSettings();
      await translate();
    } catch (error) {
      showError(error);
    }
  }

  function open() {
    clearSelection();
    drawer.classList.add('open');
    launcher.hidden = true;
    card.focus({ preventScroll: true });
    if (!result && !card.childElementCount) {
      renderSong({ loading: true });
      start();
    }
  }

  function close() {
    closePopover();
    drawer.classList.remove('open');
    launcher.hidden = !song;
    launcher.focus({ preventScroll: true });
  }

  // ---------- page ----------

  const clearSelection = () => CSS.highlights?.delete(HIGHLIGHT);

  function selectLyrics(containers) {
    if (!CSS.highlights) return;
    CSS.highlights.set(HIGHLIGHT, new Highlight(...textRanges(containers)));
  }

  // A chorus repeated word for word is translated once and shown every time.
  function buildSong(sections) {
    const seen = new Map();
    let next = 1;
    const all = sections.map((section) => {
      const key = section.lines.join('\n');
      if (!seen.has(key)) {
        seen.set(key, { header: section.header, lines: section.lines.map((text) => ({ id: next++, text })) });
      }
      return { title: section.title, lines: seen.get(key).lines };
    });
    return {
      path: location.pathname,
      title: document.title.replace(/\s*(Lyrics)?\s*\|\s*Genius.*$/i, ''),
      sections: all,
      unique: [...seen.values()],
    };
  }

  function readPage() {
    if (!host.isConnected) document.documentElement.append(host);
    const containers = findContainers();
    const signature = `${location.pathname}|${containers.map((c) => c.textContent.length)}`;
    if (signature === pageSignature) return;
    pageSignature = signature;

    const moved = song && song.path !== location.pathname;
    const sections = parse(extract(containers));
    if (moved || !sections.length) {
      requestId++;
      song = result = null;
      card.replaceChildren();
      drawer.classList.remove('open');
      closePopover();
      clearSelection();
    }
    if (!sections.length) {
      launcher.hidden = true;
      return;
    }
    // Keep line ids stable under a translation that is loading or on screen.
    if (song && card.childElementCount) return;
    song = buildSong(sections);
    selectLyrics(containers);
    launcher.hidden = false;
  }

  document.addEventListener('pointerdown', (event) => {
    if (event.composedPath().includes(host)) return;
    clearSelection();
    if (drawer.classList.contains('open')) close();
  }, true);

  drawer.addEventListener('pointerdown', (event) => {
    if (popover && !popover.contains(event.target) && !popoverAnchor.contains(event.target)) closePopover();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !drawer.classList.contains('open')) return;
    if (popover) {
      const anchor = popoverAnchor;
      closePopover();
      anchor.focus();
    } else close();
  });

  // Coming back from the settings tab with a key should just work.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !song || !drawer.classList.contains('open')) return;
    if (errorCode === 'no-key' || errorCode === 'key') start();
  });

  readPage();
  // Genius swaps pages and lyrics in without a full load.
  setInterval(readPage, 1000);
})();
