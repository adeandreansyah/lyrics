// Three ways a saved expression travels to the My slang button. Runs before content.js.
globalThis.glanceSaveAnimation = (() => {
  const box = (el) => {
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
  };

  const run = (el, frames, options) => el.animate(frames, { fill: 'both', ...options }).finished;

  // Frames along a curve from one box to another, bending out to the left.
  function curve(from, to, bend, scale, extra = () => ({})) {
    const via = { x: (from.cx + to.cx) / 2 - bend, y: to.cy + (from.cy - to.cy) * 0.35 };
    return Array.from({ length: 25 }, (_, i) => {
      const t = i / 24;
      const u = 1 - t;
      const x = u * u * from.cx + 2 * u * t * via.x + t * t * to.cx;
      const y = u * u * from.cy + 2 * u * t * via.y + t * t * to.cy;
      return { transform: `translate(${x - from.cx}px, ${y - from.cy}px) scale(${scale(t)})`, ...extra(t) };
    });
  }

  const animations = {
    // The whole card lifts off, then curves up and shrinks into the button.
    async fly({ from, to, copy }) {
      await run(copy, [
        { transform: 'scale(1)' },
        { transform: 'scale(1.03)', boxShadow: '0 14px 30px rgb(0 0 0 / 0.18)' },
      ], { duration: 160, easing: 'ease-out' });
      await run(copy, curve(from, to, 90, (t) => 1.03 - 0.97 * t, (t) => ({
        opacity: t > 0.85 ? 1 - ((t - 0.85) / 0.15) * 0.8 : 1,
        borderRadius: `${4 + t * 60}px`,
        boxShadow: '0 14px 30px rgb(0 0 0 / 0.18)',
      })), { duration: 540, easing: 'cubic-bezier(0.5, 0, 0.75, 0.6)' });
    },

    // The card folds into its bookmark, and the bookmark hops into the button.
    async fold({ from, to, copy, button, add }) {
      const start = box(button);
      const mark = add('bookmark', start);
      copy.style.transformOrigin = `${start.cx - from.x}px ${start.cy - from.y}px`;
      run(copy, [
        { transform: 'scale(1, 1)', opacity: 1 },
        { transform: 'scale(1, 0.12)', opacity: 1, offset: 0.5 },
        { transform: 'scale(0.03, 0.12)', opacity: 0 },
      ], { duration: 380, easing: 'ease-in-out' }).catch(() => {});
      await run(mark, [{ transform: 'scale(1)' }, { transform: 'scale(1)', offset: 0.6 }, { transform: 'scale(1.7)' }],
        { duration: 400, easing: 'ease-out' });
      await run(mark, curve(start, to, 46, (t) => 1.7 - 0.7 * t), { duration: 430, easing: 'cubic-bezier(0.45, 0, 0.4, 1)' });
    },

    // The card melts into drops of light that glide to the button.
    async glow({ from, to, copy, add }) {
      const start = { x: from.cx - 17, y: from.cy - 17, w: 34, h: 34, cx: from.cx, cy: from.cy };
      const drops = [0, 1, 2, 3].map((i) => ({ el: add('drop', start), i, size: 1.25 - i * 0.2, opacity: 1 - i * 0.22 }));
      run(copy, [
        { transform: 'scale(1)', filter: 'blur(0)', opacity: 1 },
        { transform: 'scale(0.12, 0.3)', borderRadius: '60px', filter: 'blur(8px)', opacity: 0 },
      ], { duration: 360, easing: 'ease-in' }).catch(() => {});
      await Promise.all(drops.map(({ el, size, opacity }) =>
        run(el, [{ transform: 'scale(0)', opacity: 0 }, { transform: `scale(${size})`, opacity }], { duration: 340, easing: 'ease-out' })));
      const flights = drops.map(({ el, i, size, opacity }) =>
        run(el, curve(start, to, 110, (t) => size * (1 - 0.55 * t), () => ({ opacity })),
          { duration: 560, delay: i * 45, easing: 'cubic-bezier(0.5, 0, 0.3, 1)' }).then(() => el.remove()));
      await flights[0]; // the button reacts to the first drop
      return () => Promise.all(flights);
    },
  };

  // Plays `name` from `source` (the card) to `target` (the button), and calls `land` on arrival.
  return async function play(name, { layer, source, button, target, land }) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !source?.isConnected) return land();
    const extras = [];
    const add = (what, { x, y, w, h }) => {
      const el = typeof what === 'string' ? Object.assign(document.createElement('span'), { className: what }) : what;
      el.classList.add('flying');
      el.inert = true;
      el.setAttribute('aria-hidden', 'true');
      Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      layer.append(el);
      extras.push(el);
      return el;
    };
    const from = box(source);
    const copy = add(source.cloneNode(true), from);
    copy.classList.add('flying-card');
    const { fontFamily, fontSize, lineHeight, letterSpacing, color } = getComputedStyle(source);
    Object.assign(copy.style, { fontFamily, fontSize, lineHeight, letterSpacing, color });
    source.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 900, easing: 'ease-in' });
    let rest;
    try {
      rest = await animations[name]({ from, to: box(target.querySelector('.bookmark')), copy, button, add });
    } catch {
      // cancelled; the saved expression still has to show up
    }
    land();
    target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.35 }, { transform: 'scale(0.97)', offset: 0.7 }, { transform: 'scale(1)' }],
      { duration: 380, easing: 'ease-out' });
    if (name === 'glow') {
      target.classList.add('lit');
      target.addEventListener('animationend', () => target.classList.remove('lit'), { once: true });
    }
    await rest?.().catch(() => {});
    extras.forEach((el) => el.remove());
  };
})();
