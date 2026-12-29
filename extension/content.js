(() => {
  const { findContainers, extract, parse, textRanges } = globalThis.GlanceLyrics;
  const HIGHLIGHT = 'glance-lyrics';
  const DOCKED = 'data-glance-docked'; // page.css makes room for the drawer
  const KEEP_OPEN = 'glance-open';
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

  // The Figma layer "green-glow-4-soft-mist", inline so its colors can follow the cover.
  function buildGlow() {
    const s = (tag, attributes, ...children) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      node.append(...children);
      return node;
    };
    return s('svg', { class: 'glow', viewBox: '0 0 486 1418', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
      s('g', { class: 'swatches' },
        s('path', { class: 'center', d: 'M671.496 1148.38H-185.496V1814.11H671.496V1148.38Z' }),
        s('path', { class: 'left', d: 'M234.962 1281.53H-185.496V1780.82H234.962V1281.53Z' }),
        s('path', { class: 'right', d: 'M680.153 1281.53H296.794V1780.82H680.153V1281.53Z' })));
  }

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
    h('span', { className: 'logo small' }), h('span', { textContent: 'Translate' }));

  const languageLabel = h('span', { textContent: 'Indonesia' });
  const modelLabel = h('span', { textContent: 'Gemini 3.5 Flash Lite' });
  const languageChip = h('button', { className: 'chip', type: 'button', 'aria-label': 'Language', 'aria-haspopup': 'menu', onclick: () => pick('language') },
    languageLabel, icon('down', 16, 16));
  const modelChip = h('button', { className: 'chip', type: 'button', 'aria-label': 'Gemini model', 'aria-haspopup': 'menu', onclick: () => pick('model') },
    modelLabel, icon('down', 16, 16));
  const more = h('button', { className: 'more', type: 'button', 'aria-label': 'More options', 'aria-haspopup': 'menu', onclick: openMore },
    icon('menu', 16, 16));
  const closeButton = h('button', { className: 'more', type: 'button', 'aria-label': 'Close', onclick: close },
    icon('close', 16, 16));
  const card = h('div', { className: 'card', tabIndex: 0, 'aria-live': 'polite' });

  const glow = buildGlow();
  const drawer = h('aside', { className: 'drawer', 'aria-label': 'Glance lyric translation' },
    glow,
    h('div', { className: 'header' }, h('span', { className: 'logo' }), h('span', { className: 'wordmark', role: 'img', 'aria-label': 'Glance' }), more, closeButton),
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
    if (anchor === more) popover.style.right = `${d.right - a.right}px`;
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

  let breath = null;

  // While Gemini works, the glow at the bottom rises and sinks like slow breathing.
  function setLoading(loading) {
    card.setAttribute('aria-busy', String(loading));
    if (loading === Boolean(breath) || (loading && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    if (loading) {
      breath = glow.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(2)' }], {
        duration: 2400, easing: 'ease-in-out', direction: 'alternate', iterations: Infinity,
      });
      return;
    }
    // Settle from wherever the breath is instead of jumping back.
    const from = getComputedStyle(glow).transform;
    breath.cancel();
    breath = null;
    glow.animate([{ transform: from }, { transform: 'scaleY(1)' }], { duration: 1200, easing: 'ease-out' });
  }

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
      ...(translated?.notes ?? []).map((note) =>
        h('div', { className: 'note' },
          h('div', { className: 'pair' },
            h('p', { className: 'original', textContent: note.phrase }),
            h('p', { className: 'translation', textContent: note.meaning })))));
  }

  function renderSong({ loading = false } = {}) {
    setLoading(loading);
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
    setLoading(false);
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
    closeExplainer();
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

  const isOpen = () => drawer.classList.contains('open');

  // The drawer is docked: it stays open, also on the next song, until it is closed.
  function dock(on) {
    drawer.classList.toggle('open', on);
    document.documentElement.toggleAttribute(DOCKED, on);
  }

  function remember(on) {
    try {
      if (on) sessionStorage.setItem(KEEP_OPEN, '1');
      else sessionStorage.removeItem(KEEP_OPEN);
    } catch {} // storage can be blocked; the drawer then just starts closed
  }

  function wasOpen() {
    try {
      return sessionStorage.getItem(KEEP_OPEN) === '1';
    } catch {
      return false;
    }
  }

  function open() {
    show();
    remember(true);
    card.focus({ preventScroll: true });
  }

  function show() {
    clearSelection();
    dock(true);
    launcher.hidden = true;
    if (!result && !card.childElementCount) {
      renderSong({ loading: true });
      start();
    }
  }

  function close() {
    closePopover();
    closeExplainer();
    dock(false);
    remember(false);
    launcher.hidden = !song;
    launcher.focus({ preventScroll: true });
  }

  // ---------- explaining a selected passage ----------

  const MAX_PASSAGE = 600;
  let explainer = null; // { box, range, passage }
  let selecting = false; // the pointer went down on lyrics, not on a control

  function closeExplainer() {
    explainer?.box.remove();
    explainer = null;
  }

  // The selected lyrics, in the drawer or on the Genius page.
  function selectedPassage() {
    const inDrawer = root.getSelection?.();
    const onPage = document.getSelection();
    for (const [selection, areas] of [[inDrawer, [card]], [onPage, findContainers()]]) {
      if (!selection?.rangeCount || selection.isCollapsed) continue;
      const range = selection.getRangeAt(0);
      if (!areas.some((area) => range.intersectsNode(area))) continue;
      const passage = selection.toString().replace(/\s*\n\s*/g, '\n').trim();
      if (/\p{L}{2}/u.test(passage)) return { range: range.cloneRange(), passage };
    }
    return null;
  }

  // Next to the selection, below it when there is room, and always inside the window.
  function placeExplainer() {
    if (!explainer) return;
    const { box, range } = explainer;
    const anchor = range.getBoundingClientRect();
    const { width, height } = box.getBoundingClientRect();
    const fit = (value, size, limit) => Math.max(16, Math.min(value, limit - size - 16));
    const below = anchor.bottom + 8;
    const top = below + height + 16 <= innerHeight || anchor.top < height + 24 ? below : anchor.top - height - 8;
    box.style.left = `${fit(anchor.left, width, innerWidth)}px`;
    box.style.top = `${fit(top, height, innerHeight)}px`;
  }

  function explainSelection() {
    if (!isOpen() || !song || !settings) return;
    const found = selectedPassage();
    if (!found || found.passage === explainer?.passage) return;
    closeExplainer();
    const body = h('div', { className: 'explanation', 'aria-live': 'polite' });
    const box = h('div', { className: 'explainer', role: 'dialog', 'aria-label': 'Explanation' },
      h('div', { className: 'explainer-top' },
        h('p', { className: 'original', textContent: found.passage }),
        h('button', { className: 'more', type: 'button', 'aria-label': 'Close explanation', onclick: closeExplainer },
          icon('close', 16, 16))),
      body);
    explainer = { box, ...found };
    root.append(box);
    if (found.passage.length > MAX_PASSAGE) {
      body.append(h('p', { textContent: 'That is a lot at once. Select a few lines to get an explanation.' }));
      placeExplainer();
    } else loadExplanation(explainer, body);
  }

  async function loadExplanation(current, body) {
    const part = (title, ...content) =>
      h('section', {}, h('h2', { className: 'title', textContent: title }), ...content);
    const bars = () => [skeleton('100%'), skeleton('94%'), skeleton('55%')];
    body.replaceChildren(part('Bahasa Indonesia', ...bars()), part('English', ...bars()));
    placeExplainer();
    try {
      const { indonesian, english } = await send('explain', {
        model: settings.model, song: song.title, sections: song.unique, passage: current.passage,
      });
      body.replaceChildren(
        part('Bahasa Indonesia', h('p', { lang: 'id', textContent: indonesian })),
        part('English', h('p', { lang: 'en', textContent: english })));
    } catch (error) {
      body.replaceChildren(
        h('p', { textContent: error.message ?? 'Something went wrong. Try again.' }),
        error.code !== 'reload' && h('button', {
          className: 'action', type: 'button', textContent: 'Try again', onclick: () => loadExplanation(current, body),
        }) || '');
    }
    if (current === explainer) placeExplainer();
  }

  // ---------- cover color ----------

  const THEME = ['--glow-left', '--glow-right', '--glow-center', '--glow-opacity', '--accent', '--paper'];
  let themeSource = '';

  const mix = (a, b, amount) => a.map((v, i) => Math.round(v + (b[i] - v) * amount));
  const WHITE = [255, 255, 255];

  function luminance(color) {
    const [r, g, b] = color.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a, b) {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  }

  // Keeps the hue of the cover and darkens it until it reads on every given background.
  function readable(color, backgrounds) {
    for (let shade = 1; shade > 0; shade -= 0.02) {
      const candidate = color.map((v) => Math.floor(v * shade));
      if (backgrounds.every((background) => contrast(candidate, background) >= 4.6)) return candidate;
    }
    return [0, 0, 0];
  }

  function hue([r, g, b]) {
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    if (range < 30) return null; // black, white and grey have no hue worth following
    const sector = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
    return Math.round(sector * 60);
  }

  // The design pairs its green (hue 90) with a very light, warmer #f6f5ec (hue 54).
  // Every cover gets a background made the same way, except that red to yellow covers
  // stop at light orange: a further step would turn the background pink.
  function paperFor(color) {
    const base = hue(color);
    if (base === null) return [244, 244, 244];
    const h = (base < 70 || base > 335 ? 34 : base - 36) / 60;
    const [low, high] = [236, 246];
    const middle = Math.round(low + (high - low) * (1 - Math.abs((h % 2) - 1)));
    return [[high, middle, low], [middle, high, low], [low, high, middle], [low, middle, high], [middle, low, high], [high, low, middle]][Math.floor(h)];
  }

  function solidColors(css) {
    return [...css.matchAll(/rgba?\(([^)]+)\)/g)]
      .map(([, values]) => values.split(/[\s,/]+/).filter(Boolean).map(Number))
      .filter(([, , , alpha = 1]) => alpha > 0.5)
      .map((color) => color.slice(0, 3));
  }

  // Genius paints the song header with the main colors of the cover.
  function coverColors() {
    for (let el = document.querySelector('h1'); el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      const gradient = style.backgroundImage.includes('gradient') ? solidColors(style.backgroundImage) : [];
      const colors = gradient.length ? gradient : solidColors(style.backgroundColor);
      if (colors.some((color) => Math.min(...color) < 245)) return colors;
    }
    return [];
  }

  function matchCover() {
    const colors = coverColors();
    const source = colors.join('|');
    if (source === themeSource) return;
    themeSource = source;
    if (!colors.length) {
      THEME.forEach((name) => host.style.removeProperty(name)); // back to Glance green
      return;
    }
    const main = colors[0];
    const last = colors.at(-1);
    const distance = Math.hypot(...main.map((v, i) => v - last[i]));
    const second = distance > 40 ? last : mix(main, WHITE, 0.2);
    const darkness = 1 - (0.299 * main[0] + 0.587 * main[1] + 0.114 * main[2]) / 255;
    const values = [main, second, mix(main, WHITE, 0.55)].map((c) => `rgb(${c.join(' ')})`);
    // Dark covers need a little more strength to read as black instead of grey.
    const paper = paperFor(main);
    const strength = 0.45 + 0.15 * darkness;
    values.push(strength.toFixed(2));
    // Section titles sit on the white card, which is darkest where the glow is behind it.
    const cards = [main, second].map((c) => mix(mix(paper, c, strength), WHITE, 0.76));
    values.push(`rgb(${readable(main, [paper, ...cards]).join(' ')})`, `rgb(${paper.join(' ')})`);
    THEME.forEach((name, i) => host.style.setProperty(name, values[i]));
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
    matchCover();
    const containers = findContainers();
    const signature = `${location.pathname}|${containers.map((c) => c.textContent.length)}`;
    if (signature === pageSignature) return;
    pageSignature = signature;

    const moved = song && song.path !== location.pathname;
    const text = extract(containers);
    if (moved && text && text === song.text) {
      // The address changed first; look again once the new lyrics are in.
      pageSignature = '';
      return;
    }
    const sections = parse(text);
    if (moved || !sections.length) {
      requestId++;
      song = result = null;
      closeExplainer();
      setLoading(false);
      card.replaceChildren();
      if (!sections.length) dock(false);
      closePopover();
      clearSelection();
    }
    if (!sections.length) {
      launcher.hidden = true;
      return;
    }
    // Keep line ids stable under a translation that is loading or on screen.
    if (song && card.childElementCount) return;
    song = { ...buildSong(sections), text };
    if (wasOpen()) {
      show();
      return;
    }
    selectLyrics(containers);
    launcher.hidden = false;
  }

  document.addEventListener('pointerdown', (event) => {
    if (event.composedPath().includes(host)) return; // handled inside the root below
    selecting = true;
    clearSelection();
    closePopover();
    closeExplainer();
  }, true);

  root.addEventListener('pointerdown', (event) => {
    selecting = card.contains(event.target) && !event.target.closest('button');
    if (!explainer?.box.contains(event.target)) closeExplainer();
  });

  // Wait a moment: a plain click only drops the old selection after pointerup,
  // and a double click may still grow into a triple one.
  let selectionTimer = 0;
  document.addEventListener('pointerup', () => {
    clearTimeout(selectionTimer);
    if (selecting) selectionTimer = setTimeout(explainSelection, 350);
    selecting = false;
  }, true);

  addEventListener('scroll', placeExplainer, { capture: true, passive: true });
  card.addEventListener('scroll', placeExplainer, { passive: true });
  addEventListener('resize', placeExplainer);

  drawer.addEventListener('pointerdown', (event) => {
    if (popover && !popover.contains(event.target) && !popoverAnchor.contains(event.target)) closePopover();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && explainer) {
      closeExplainer();
      return;
    }
    // Escape pressed on the page itself belongs to Genius.
    if (event.key !== 'Escape' || !isOpen() || !event.composedPath().includes(host)) return;
    if (popover) {
      const anchor = popoverAnchor;
      closePopover();
      anchor.focus();
    } else close();
  });

  // Coming back from the settings tab with a key should just work.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !song || !isOpen()) return;
    if (errorCode === 'no-key' || errorCode === 'key') start();
  });

  readPage();
  // Genius swaps pages and lyrics in without a full load.
  setInterval(readPage, 1000);
})();
