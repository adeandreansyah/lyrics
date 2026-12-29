(() => {
  const { findContainers, readLines, parse, textRanges } = globalThis.GlanceLyrics;
  const HIGHLIGHT = 'glance-lyrics';
  const LINKED = 'glance-line';
  const DOCKED = 'data-glance-docked'; // page.css makes room for the drawer
  const KEEP_OPEN = 'glance-open';
  const asset = (name) => chrome.runtime.getURL(`assets/${name}.svg`);

  let song = null; // { path, title, sections, unique, rows, text } for the current page
  let settings = null;
  let result = null;
  let errorCode = null;
  let port = null; // open while a translation is on its way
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
  const slangCount = h('span', { className: 'count' });
  const slangChip = h('button', { className: 'chip slang', type: 'button', title: 'My slang', onclick: () => (library.hidden ? openLibrary() : closeLibrary()) },
    h('span', { className: 'bookmark' }), slangCount);
  const more = h('button', { className: 'more', type: 'button', 'aria-label': 'More options', 'aria-haspopup': 'menu', onclick: openMore },
    icon('menu', 16, 16));
  const closeButton = h('button', { className: 'more', type: 'button', 'aria-label': 'Close', onclick: close },
    icon('close', 16, 16));
  const card = h('div', { className: 'card', tabIndex: 0 });
  const library = h('div', { className: 'card library', tabIndex: 0, hidden: true });

  const glow = buildGlow();
  const drawer = h('aside', { className: 'drawer', 'aria-label': 'Glance lyric translation' },
    glow,
    h('div', { className: 'header' }, h('span', { className: 'logo' }), h('span', { className: 'wordmark', role: 'img', 'aria-label': 'Glance' }), more, closeButton),
    h('div', { className: 'controls' }, languageChip, modelChip, slangChip),
    card,
    library);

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
      ...UNSAVE_ANIMATIONS.map(({ id, label }) => ({ label, checked: id === unsaveAnimation, run: () => tryUnsave(id) })),
      { label: 'Settings', run: () => send('openOptions').catch(showError) },
    ]);
  }

  function copy() {
    const text = song.sections
      .map((s) => [s.title, ...s.rows.map((row) => result.lines[row.id]?.translation ?? row.text)].filter(Boolean).join('\n'))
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

  // Shows the song: with its translation, or with placeholders that fill() replaces.
  function renderSong(data = null) {
    setLoading(!data);
    linkRow(null);
    rowOf = new WeakMap();
    for (const row of song.rows) {
      row.filled = false;
      row.notes = 0;
      row.original = h('p', { className: 'original', textContent: row.text });
      row.bar = skeleton(`${Math.min(95, 30 + row.text.length)}%`);
      row.el = h('div', { className: 'line' }, h('div', { className: 'pair' }, row.original, row.bar));
      rowOf.set(row.el, row);
    }
    card.replaceChildren(
      h('section', { className: 'overview' },
        h('h2', { className: 'title', textContent: 'Overview' }),
        skeleton('100%'), skeleton('92%'), skeleton('60%')),
      h('div', { className: 'sections' },
        ...song.sections.map((section) =>
          h('section', { className: 'section' },
            section.title && h('h2', { className: 'title', textContent: section.title }),
            h('div', { className: 'lines' }, ...section.rows.map((row) => row.el))))));
    card.scrollTop = 0;
    if (data) fill(data, true);
  }

  // Puts in what has arrived. Finished lines are left alone, so a selection or an
  // open explanation is not disturbed while the rest is still coming.
  function fill(data, complete = false) {
    const fresh = complete ? '' : ' fresh';
    const overview = card.querySelector('.overview');
    if (data.overview && overview.querySelector('.skeleton')) {
      overview.querySelectorAll('.skeleton').forEach((bar) => bar.remove());
      overview.append(h('p', { className: fresh, textContent: data.overview }));
    }
    for (const row of song.rows) {
      const line = data.lines[row.id];
      if (line && !row.filled) {
        row.filled = true;
        row.bar.replaceWith(h('p', { className: `translation${fresh}`, textContent: line.translation }));
        // Lines Gemini left as they are (ad-libs, names) are shown once.
        if (line.translation.trim().toLowerCase() === row.text.toLowerCase()) row.original.remove();
      } else if (!line && complete) row.bar.remove();
      if (!line) continue;
      row.el.append(...line.notes.slice(row.notes).map((note) => renderNote(note, row, line, fresh)));
      row.notes = line.notes.length;
    }
  }

  function renderNote({ phrase, meaning }, row, line, fresh) {
    return h('div', { className: `note${fresh}` },
      h('div', { className: 'pair' },
        h('p', { className: 'original', textContent: phrase }),
        h('p', { className: 'translation', textContent: meaning })),
      saveButton({ phrase, meaning, line: row.text, translation: line.translation }));
  }

  function showError({ code, message }) {
    errorCode = code;
    const needsKey = code === 'no-key' || code === 'key';
    setLoading(false);
    linkRow(null);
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

  function stopTranslating() {
    port?.disconnect();
    port = null;
  }

  function translate({ fresh = false } = {}) {
    stopTranslating();
    closeExplainer();
    result = null;
    errorCode = null;

    let current;
    try {
      current = port = chrome.runtime.connect({ name: 'translate' });
    } catch {
      showError({ code: 'reload', message: 'Glance was updated. Reload this page to keep using it.' });
      return;
    }
    // Saved songs answer at once; only show placeholders when there is something to wait for.
    let shown = false;
    const showPlaceholders = () => {
      if (!shown && port === current) renderSong();
      shown = true;
    };
    const timer = setTimeout(showPlaceholders, 150);
    const finish = () => {
      clearTimeout(timer);
      stopTranslating();
    };

    current.onMessage.addListener(({ partial, done, error }) => {
      if (port !== current) return;
      if (partial) {
        showPlaceholders();
        fill(partial);
      } else if (done) {
        finish();
        result = done;
        if (shown) {
          fill(done, true);
          setLoading(false);
        } else renderSong(done);
      } else {
        finish();
        showError(error);
      }
    });
    current.onDisconnect.addListener(() => {
      if (port !== current) return;
      finish();
      showError({ code: 'unknown', message: 'The translation was interrupted. Try again.' });
    });
    const { model, language } = settings;
    current.postMessage({ model, language, fresh, song: song.title, sections: song.unique });
  }

  async function start() {
    const path = song.path;
    try {
      const [loaded, slang] = await Promise.all([send('settings'), send('slang')]);
      settings = loaded;
      showSlang(slang);
      if (song?.path !== path) return;
      showSettings();
      translate();
    } catch (error) {
      showError(error);
    }
  }

  const inUse = () => Boolean(result || port || card.childElementCount);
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
    if (!inUse()) start();
  }

  function close() {
    closePopover();
    closeExplainer();
    linkRow(null);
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
      if (/\p{L}{2}/u.test(passage)) return { range: range.cloneRange(), passage, inDrawer: selection === inDrawer };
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
        h('span', { className: 'slot' }),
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
      const annotations = await readAnnotations(current);
      const { indonesian, english, fromAnnotation } = await send('explain', {
        model: settings.model, song: song.title, sections: song.unique, passage: current.passage,
        annotations: annotations.map(({ fragment, text, verified }) => ({ fragment, text, verified })),
      });
      const source = annotations.find((a) => a.verified) ?? annotations[0];
      body.replaceChildren(
        part('Bahasa Indonesia', h('p', { lang: 'id', textContent: indonesian })),
        part('English', h('p', { lang: 'en', textContent: english })),
        fromAnnotation
          ? h('a', { className: 'source', href: source.url, target: '_blank', rel: 'noreferrer',
              textContent: source.verified ? 'Based on the artist’s note on Genius' : 'Based on a Genius annotation' })
          : h('p', { className: 'source', textContent: 'Explained by Gemini' }));
      current.box.querySelector('.slot').replaceChildren(
        saveButton({ phrase: current.passage.replace(/\n/g, ' / '), meaning: indonesian, line: '', translation: '' }));
    } catch (error) {
      body.replaceChildren(
        h('p', { textContent: error.message ?? 'Something went wrong. Try again.' }),
        error.code !== 'reload' && h('button', {
          className: 'action', type: 'button', textContent: 'Try again', onclick: () => loadExplanation(current, body),
        }) || '');
    }
    if (current === explainer) placeExplainer();
  }

  // ---------- Genius annotations ----------

  const annotationCache = new Map(); // referent id -> promise

  // Genius links every annotated passage to /<id>/<artist and song>/<passage>.
  function annotationLinks({ range, inDrawer }) {
    const ranges = inDrawer
      ? song.rows.filter((row) => row.el && range.intersectsNode(row.el)).map(pageRange).filter(Boolean)
      : [range];
    const links = new Map();
    for (const link of findContainers().flatMap((c) => [...c.querySelectorAll('a[href]')])) {
      const id = link.origin === location.origin && link.pathname.match(/^\/(\d+)(\/|$)/)?.[1];
      if (id && ranges.some((r) => r.intersectsNode(link))) {
        links.set(id, { id, url: link.href, fragment: link.textContent.replace(/\s+/g, ' ').trim() });
      }
    }
    return [...links.values()].slice(0, 3);
  }

  function annotatedLink(target) {
    const link = target.closest?.('a[href]');
    return link && findContainers().some((container) => container.contains(link)) ? link : null;
  }

  async function fetchAnnotation(id) {
    const reply = await fetch(`/api/referents/${id}?text_format=plain`, { signal: AbortSignal.timeout(6000) });
    if (!reply.ok) throw new Error(`Genius answered ${reply.status}`);
    const { response } = await reply.json();
    const [annotation] = response?.referent?.annotations ?? [];
    const text = annotation?.body?.plain?.trim() ?? '';
    // Some passages are only marked as a question, without an answer yet.
    return text.length < 20 ? null : { text: text.slice(0, 4000), verified: Boolean(annotation.verified) };
  }

  // Without an annotation, or when Genius does not answer, Gemini explains on its own.
  async function readAnnotations(selection) {
    const found = await Promise.all(annotationLinks(selection).map(async (link) => {
      if (!annotationCache.has(link.id)) annotationCache.set(link.id, fetchAnnotation(link.id));
      try {
        const annotation = await annotationCache.get(link.id);
        return annotation && { ...link, ...annotation };
      } catch {
        annotationCache.delete(link.id);
        return null;
      }
    }));
    return found.filter(Boolean);
  }

  // ---------- matching lines ----------

  let rowOf = new WeakMap(); // line element in the drawer -> row
  let linked = null;
  let revealTimer = 0;
  const lineStyle = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, lineStyle];

  // Genius may redraw the lyrics, which leaves the old ranges empty.
  function pageRange(row) {
    if (row.range.collapsed || !row.range.startContainer.isConnected) refreshRanges();
    return row.range.collapsed ? null : row.range;
  }

  function refreshRanges() {
    const lines = parse(readLines(findContainers())).flatMap((section) => section.lines);
    if (lines.length !== song.rows.length || lines.some(({ text }, i) => text !== song.rows[i].text)) return;
    lines.forEach(({ range }, i) => { song.rows[i].range = range; });
  }

  // Marks the same line on Genius and in the drawer, and brings the other one into view.
  function linkRow(row, from) {
    if (row === linked) return;
    clearTimeout(revealTimer);
    linked?.el?.classList.remove('linked');
    CSS.highlights?.delete(LINKED);
    linked = row;
    if (!row) return;
    row.el.classList.add('linked');
    const range = pageRange(row);
    if (range && CSS.highlights) CSS.highlights.set(LINKED, new Highlight(range));
    // A short stop, so passing over lines does not set things moving.
    revealTimer = setTimeout(() => (from === 'page' ? revealInDrawer(row) : range && revealOnPage(range)), 180);
  }

  const behavior = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

  function revealInDrawer(row) {
    const line = row.el.getBoundingClientRect();
    const view = card.getBoundingClientRect();
    if (line.top >= view.top + 24 && line.bottom <= view.bottom - 24) return;
    card.scrollBy({ top: line.top + line.height / 2 - (view.top + view.height / 2), behavior: behavior() });
  }

  function revealOnPage(range) {
    const line = range.getBoundingClientRect();
    // Genius keeps its bar at the top and its player at the bottom.
    if (line.top >= 80 && line.bottom <= innerHeight - 100) return;
    window.scrollBy({ top: line.top + line.height / 2 - innerHeight / 2, behavior: behavior() });
  }

  function rowAt(x, y) {
    const spot = document.caretRangeFromPoint(x, y);
    if (!spot) return null;
    return song.rows.find((row) => {
      const range = pageRange(row);
      return range?.isPointInRange(spot.startContainer, spot.startOffset);
    }) ?? null;
  }

  // Not while text is being selected or explained: things should stay where they are.
  const canLink = (event) => isOpen() && song && library.hidden && !event.buttons && !explainer && card.querySelector('.line');

  card.addEventListener('pointermove', (event) => {
    if (canLink(event)) linkRow(rowOf.get(event.target.closest('.line')) ?? linked, 'drawer');
  });
  card.addEventListener('pointerleave', () => linkRow(null));

  let moveFrame = 0;
  document.addEventListener('pointermove', (event) => {
    if (event.composedPath().includes(host) || !canLink(event)) return;
    cancelAnimationFrame(moveFrame);
    moveFrame = requestAnimationFrame(() => {
      if (!song || !card.querySelector('.line')) return;
      const onLyrics = findContainers().some((container) => container.contains(event.target));
      linkRow(onLyrics ? rowAt(event.clientX, event.clientY) : null, 'page');
    });
  }, { capture: true, passive: true });

  // ---------- slang collection ----------

  let slang = [];
  const isSaved = (phrase) => slang.some((item) => item.phrase.toLowerCase() === phrase.toLowerCase());

  function markSaved(button) {
    const saved = isSaved(button.dataset.phrase);
    button.classList.toggle('saved', saved);
    button.setAttribute('aria-pressed', String(saved));
    button.title = saved ? 'Remove from My slang' : 'Save to My slang';
    button.setAttribute('aria-label', button.title);
  }

  const flyToSlang = (button) => glanceSaveAnimation({
    layer: root, source: button.closest('.note, .explainer'), target: slangChip, land: showCount,
  });

  // Temporary: all three can be tried from the ••• menu until one is chosen.
  const UNSAVE_ANIMATIONS = [
    { id: 'eraser', label: 'Unsave animation A: Eraser' },
    { id: 'snap', label: 'Unsave animation B: Thanos' },
    { id: 'glow', label: 'Unsave animation C: Glow back' },
  ];
  let unsaveAnimation = UNSAVE_ANIMATIONS.find(({ id }) => id === localStorage.getItem('glance-unsave-animation'))?.id ?? 'eraser';

  async function leaveSlang(button) {
    const source = button.closest('.note, .explainer');
    const gone = library.contains(button);
    await glanceUnsaveAnimation(unsaveAnimation, {
      layer: root, source, target: slangChip, gone, accent: getComputedStyle(slangChip.firstChild).backgroundColor,
    });
    if (gone && !library.hidden) renderLibrary();
  }

  // Plays it on the first card in view, without removing anything.
  function tryUnsave(id) {
    unsaveAnimation = id;
    localStorage.setItem('glance-unsave-animation', id);
    const list = library.hidden ? card : library;
    const buttons = [...list.querySelectorAll('.note .save')];
    const view = list.getBoundingClientRect();
    const visible = buttons.find((button) => {
      const note = button.parentElement.getBoundingClientRect();
      return note.top >= view.top && note.bottom <= view.bottom;
    });
    if (!visible) buttons[0]?.scrollIntoView({ block: 'center' });
    if (buttons.length) leaveSlang(visible ?? buttons[0]);
  }

  function showCount() {
    slangCount.textContent = slang.length || '';
  }

  function showSlang(list, { count = true, render = true } = {}) {
    slang = list;
    root.querySelectorAll('.save').forEach(markSaved);
    if (count) showCount();
    slangChip.setAttribute('aria-label', `My slang, ${slang.length} saved`);
    if (render && !library.hidden) renderLibrary();
  }

  function saveButton(item) {
    const button = h('button', { className: 'save', type: 'button', onclick: async () => {
      try {
        if (isSaved(item.phrase)) {
          showSlang(await send('removeSlang', { phrase: item.phrase }), { render: false });
          leaveSlang(button);
          return;
        }
        const list = await send('addSlang', { item: { ...item, song: song.title, url: location.origin + location.pathname } });
        showSlang(list, { count: false }); // the number goes up when the card lands
        flyToSlang(button);
      } catch (error) {
        button.title = error.message;
      }
    } });
    button.dataset.phrase = item.phrase;
    markSaved(button);
    return button;
  }

  function renderLibrary() {
    library.replaceChildren(
      h('section', { className: 'overview' },
        h('div', { className: 'library-top' },
          h('button', { className: 'more', type: 'button', 'aria-label': 'Back to the lyrics', onclick: closeLibrary },
            icon('back', 16, 16)),
          h('h2', { className: 'title', textContent: 'My slang' }),
          slang.length > 0 && h('p', { className: 'total', textContent: `${slang.length} saved ${slang.length === 1 ? 'expression' : 'expressions'}` })),
        !slang.length && h('p', { textContent: 'Nothing here yet. Save an expression with the bookmark next to its explanation.' })),
      h('div', { className: 'sections entries' }, ...slang.map((item) =>
        h('div', { className: 'note' },
          h('div', { className: 'pair' },
            h('p', { className: 'original', textContent: item.phrase }),
            h('p', { className: 'translation', textContent: item.meaning }),
            h('a', { className: 'source', href: item.url, textContent: item.song })),
          saveButton(item)))));
  }

  function openLibrary() {
    closeExplainer();
    linkRow(null);
    library.hidden = false;
    slangChip.classList.add('on');
    card.hidden = true;
    renderLibrary();
    library.scrollTop = 0;
    library.focus({ preventScroll: true });
    send('slang').then(showSlang).catch(() => {}); // another tab may have saved something
  }

  function closeLibrary() {
    library.hidden = true;
    slangChip.classList.remove('on');
    card.hidden = false;
    card.focus({ preventScroll: true });
  }

  // ---------- cover color ----------

  const THEME = ['--glow-left', '--glow-right', '--glow-center', '--glow-opacity', '--accent', '--paper'];
  let themeSource = null;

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
      lineStyle.replaceSync(`::highlight(${LINKED}) { background-color: #d5f3b8; color: #172b04; }`);
      return;
    }
    const main = colors[0];
    const last = colors.at(-1);
    const distance = Math.hypot(...main.map((v, i) => v - last[i]));
    const second = distance > 40 ? last : mix(main, WHITE, 0.2);
    lineStyle.replaceSync(`::highlight(${LINKED}) { background-color: rgb(${mix(main, WHITE, 0.72).join(' ')}); color: #1a1a1a; }`);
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
    const all = sections.map(({ header, title, lines }) => {
      const key = lines.map((line) => line.text).join('\n');
      if (!seen.has(key)) seen.set(key, { header, lines: lines.map(({ text }) => ({ id: next++, text })) });
      const known = seen.get(key).lines;
      return { title, rows: lines.map(({ text, range }, i) => ({ id: known[i].id, text, range })) };
    });
    return {
      path: location.pathname,
      title: document.title.replace(/\s*(Lyrics)?\s*\|\s*Genius.*$/i, ''),
      sections: all,
      rows: all.flatMap((section) => section.rows),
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
    const lines = readLines(containers);
    const text = lines.map((line) => line.text).join('\n');
    if (moved && text && text === song.text) {
      // The address changed first; look again once the new lyrics are in.
      pageSignature = '';
      return;
    }
    const sections = parse(lines);
    if (moved || !sections.length) {
      stopTranslating();
      linkRow(null);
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
    if (song && inUse()) {
      refreshRanges();
      return;
    }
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
    pauseLink(event);
    clearSelection();
    closePopover();
    closeExplainer();
  }, true);

  // Annotated lyrics are links, and Chrome never starts a selection on a link. So it
  // is not a link while the button is down, and one again before the click arrives.
  let resumeLink = () => {};
  function pauseLink(event) {
    resumeLink();
    const plain = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    const link = isOpen() && plain && annotatedLink(event.target);
    if (!link) return;
    const href = link.getAttribute('href');
    link.removeAttribute('href');
    resumeLink = () => {
      link.setAttribute('href', href);
      resumeLink = () => {};
    };
  }
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => resumeLink(), true);
  addEventListener('blur', () => resumeLink());

  // Letting go of a selection inside a link would also open that link.
  document.addEventListener('click', (event) => {
    if (!isOpen() || !annotatedLink(event.target) || document.getSelection().isCollapsed) return;
    event.preventDefault();
    event.stopPropagation();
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
    } else if (!library.hidden) closeLibrary();
    else close();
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
