// What happens to a card when its expression is removed from My slang.
// Runs after save-animation.js and before content.js.
globalThis.glanceUnsaveAnimation = (() => {
  const { box, run, curve } = globalThis.glanceMotion;

  // The save animation in reverse: the light leaves the button and lands back on the card.
  // In My slang there is no card to go back to, so it melts and floats away.
  async function glow({ layer, source, from, target, gone }) {
    const drop = (at, size) => {
      const el = Object.assign(document.createElement('span'), { className: 'drop flying' });
      el.setAttribute('aria-hidden', 'true');
      Object.assign(el.style, { left: `${at.cx - size / 2}px`, top: `${at.cy - size / 2}px`, width: `${size}px`, height: `${size}px` });
      layer.append(el);
      return el;
    };
    if (gone) {
      const melt = run(source, [
        { transform: 'scale(1)', filter: 'blur(0)', opacity: 1 },
        { transform: 'scale(0.3, 0.5)', filter: 'blur(8px)', opacity: 0 },
      ], { duration: 380, easing: 'ease-in' });
      const drops = Array.from({ length: 7 }, (_, i) => {
        const el = drop(from, 30 - i * 3);
        const x = (i - 3) * 30 + (Math.random() - 0.5) * 20;
        return run(el, [
          { transform: 'scale(0)', opacity: 0 },
          { transform: `translate(${x * 0.4}px, 0) scale(1.1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${x}px, ${-50 - Math.random() * 60}px) scale(0.2)`, opacity: 0 },
        ], { duration: 720 + i * 30, easing: 'ease-out' }).then(() => el.remove());
      });
      await Promise.all([melt, ...drops]);
      return;
    }
    const start = box(target.querySelector('.bookmark'));
    const end = box(source.querySelector('.save') ?? source);
    await Promise.all([0, 1, 2, 3].map(async (i) => {
      const el = drop(start, 34);
      const size = 1.1 - i * 0.2;
      el.style.opacity = 0;
      await run(el, curve(start, end, 90, (t) => size * (0.45 + 0.55 * t)).map((frame) => ({ ...frame, opacity: 1 - i * 0.22 })),
        { duration: 620, delay: i * 45, easing: 'cubic-bezier(0.5, 0, 0.3, 1)', fill: 'forwards' });
      await run(el, [{ opacity: 1 - i * 0.22 }, { opacity: 0 }], { duration: 160 });
      el.remove();
    }));
    source.classList.add('lit');
    source.addEventListener('animationend', () => source.classList.remove('lit'), { once: true });
  }

  // `gone`: the card leaves for good (My slang). Otherwise it stays, unsaved.
  return async function play({ layer, source, target, gone }) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !source?.isConnected) return;
    target.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.9)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
    source.inert = true;
    await glow({ layer, source, target, gone, from: box(source) }).catch(() => {});
    source.inert = false;
    if (gone) {
      // Close the space it leaves behind.
      source.style.visibility = 'hidden';
      source.style.overflow = 'hidden';
      await run(source, [
        { height: `${source.offsetHeight}px`, marginBottom: '0px' },
        { height: '0px', paddingBlock: '0px', marginBottom: '-12px' },
      ], { duration: 260, easing: 'ease-in-out' }).catch(() => {});
    }
  };
})();
