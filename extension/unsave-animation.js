// What happens to a card when its expression is removed from My slang.
// Runs after save-animation.js and before content.js.
globalThis.glanceUnsaveAnimation = (() => {
  const { box, run, curve } = globalThis.glanceMotion;
  const MARGIN = 130; // room around the card for dust and crumbs
  const clamp = (n) => Math.min(1, Math.max(0, n));

  function newCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * devicePixelRatio);
    canvas.height = Math.ceil(h * devicePixelRatio);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.scale(devicePixelRatio, devicePixelRatio);
    return { canvas, context };
  }

  // Draws a copy of the card, so it can be taken apart pixel by pixel.
  function paint(source, from, accent) {
    const { canvas, context } = newCanvas(from.w, from.h);
    // The popup covers lyrics, so it needs solid paper; other cards let the highlight through.
    context.fillStyle = source.matches('.explainer') ? '#fcfcf9' : getComputedStyle(source).backgroundColor;
    context.strokeStyle = 'rgb(26 26 26 / 0.13)';
    context.beginPath();
    context.roundRect(0.5, 0.5, from.w - 1, from.h - 1, parseFloat(getComputedStyle(source).borderRadius) || 4);
    context.fill();
    context.stroke();
    const range = document.createRange();
    const texts = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode;
      const style = getComputedStyle(node.parentElement);
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
      context.fillStyle = style.color;
      const ascent = context.measureText('x').fontBoundingBoxAscent;
      for (const word of node.data.matchAll(/\S+/g)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const { left, top } = range.getBoundingClientRect();
        context.fillText(word[0], left - from.x, top - from.y + ascent);
      }
    }
    const save = source.querySelector('.save');
    if (save) {
      const mark = box(save);
      context.translate(mark.cx - from.x - 8, mark.cy - from.y - 8);
      context.fillStyle = accent;
      context.fill(new Path2D('M4 2.5H12V13L8 10.25L4 13Z'));
    }
    return canvas;
  }

  // Runs `draw(context, progress)` on a canvas over the card. A real animation keeps the time.
  async function onCanvas({ layer, from, duration }, draw) {
    const { canvas, context } = newCanvas(from.w + MARGIN * 2, from.h + MARGIN * 2);
    canvas.className = 'flying';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      left: `${from.x - MARGIN}px`, top: `${from.y - MARGIN}px`,
      width: `${from.w + MARGIN * 2}px`, height: `${from.h + MARGIN * 2}px`,
    });
    context.translate(MARGIN, MARGIN);
    layer.append(canvas);
    const clock = canvas.animate([{ opacity: 1 }, { opacity: 1 }], { duration, fill: 'both' });
    const frame = () => {
      if (!canvas.isConnected) return;
      context.clearRect(-MARGIN, -MARGIN, from.w + MARGIN * 2, from.h + MARGIN * 2);
      draw(context, clamp(clock.currentTime / duration));
      if (clock.playState !== 'finished') requestAnimationFrame(frame);
    };
    frame();
    await clock.finished.catch(() => {});
    canvas.remove();
  }

  // An eraser rubs from side to side, and leaves crumbs that fall off the card.
  async function eraser(stage) {
    const { from, accent } = stage;
    const card = paint(stage.source, from, accent);
    const wipe = card.getContext('2d');
    wipe.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    wipe.globalCompositeOperation = 'destination-out';
    wipe.lineCap = wipe.lineJoin = 'round';
    const strokes = Math.min(7, Math.max(4, Math.round(from.h / 22)));
    const thick = (from.h / strokes) * 1.9;
    wipe.lineWidth = thick;
    // Zigzag from the top to the bottom, a little slower at every turn.
    const spot = (t) => {
      const at = clamp(t) * strokes;
      const stroke = Math.min(strokes - 1, Math.floor(at));
      const part = at - stroke;
      const eased = part * part * (3 - 2 * part);
      return { x: from.w * (stroke % 2 ? 1 - eased : eased), y: ((stroke + part) / strokes) * from.h };
    };
    const crumbs = Array.from({ length: 46 }, () => {
      const born = Math.random() * 0.8;
      const { x, y } = spot(born / 0.85);
      return {
        x, y: y + (Math.random() - 0.5) * thick * 0.6, born, size: 1.5 + Math.random() * 2.5, turn: Math.random() * 6,
        dx: (Math.random() - 0.5) * 46, dy: 24 + Math.random() * 50, color: Math.random() < 0.45 ? accent : '#d9a7a2',
      };
    });
    let last = 0;
    await onCanvas({ ...stage, duration: 1150 }, (context, progress) => {
      const t = clamp(progress / 0.85);
      wipe.beginPath();
      const steps = Math.max(1, Math.ceil((t - last) * 160));
      for (let i = 0; i <= steps; i++) {
        const { x, y } = spot(last + ((t - last) * i) / steps);
        wipe.lineTo(x, y);
      }
      wipe.stroke();
      last = t;
      if (t < 1) context.drawImage(card, 0, 0, from.w, from.h);
      for (const { x, y, born, size, turn, dx, dy, color } of crumbs) {
        const age = (progress - born) / 0.28;
        if (age < 0 || age > 1) continue;
        context.save();
        context.globalAlpha = 1 - age * age;
        context.fillStyle = color;
        context.translate(x + dx * age, y + dy * age * age);
        context.rotate(turn + age * 4);
        context.fillRect(-size, -size / 2.5, size * 2, size / 1.25);
        context.restore();
      }
      const { x, y } = spot(t);
      context.save();
      context.globalAlpha = clamp((1 - progress) / 0.12);
      context.translate(x, y);
      context.rotate(-0.5 + Math.sin(t * 40) * 0.05);
      context.shadowColor = 'rgb(0 0 0 / 0.25)';
      context.shadowBlur = 10;
      context.shadowOffsetY = 4;
      context.fillStyle = '#f0b9b3';
      context.beginPath();
      context.roundRect(-13, -36, 26, 46, 7);
      context.fill();
      context.shadowColor = 'transparent';
      context.fillStyle = accent; // the paper sleeve
      context.fillRect(-13, -30, 26, 25);
      context.fillStyle = 'rgb(255 255 255 / 0.35)';
      context.fillRect(-13, -20, 26, 4);
      context.restore();
    });
  }

  // The card turns to dust from left to right and blows away.
  async function snap(stage) {
    const { from, accent } = stage;
    const card = paint(stage.source, from, accent);
    const context2 = card.getContext('2d');
    const { data, width } = context2.getImageData(0, 0, card.width, card.height);
    context2.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    const cell = from.w * from.h > 60000 ? 3 : 2;
    const dust = [];
    for (let y = 0; y < from.h; y += cell) {
      for (let x = 0; x < from.w; x += cell) {
        const at = (Math.floor((y + 1) * devicePixelRatio) * width + Math.floor((x + 1) * devicePixelRatio)) * 4;
        const ink = data[at + 3] > 110 && data[at] + data[at + 1] + data[at + 2] < 640;
        const wave = Math.sin(y / 13) * 0.04 + Math.sin(y / 5 + x / 21) * 0.03;
        dust.push({
          x, y, gone: false,
          color: ink ? `rgb(${data[at]} ${data[at + 1]} ${data[at + 2]})` : accent,
          alpha: ink ? 1 : 0.55,
          flies: ink || Math.random() < 0.3, // the plain paper leaves only some specks
          born: clamp((x / from.w) * 0.42 + 0.05 + wave + Math.random() * 0.09),
          dx: 8 + Math.random() * 78, dy: -18 - Math.random() * 100, sway: Math.random() * 6.3,
        });
      }
    }
    await onCanvas({ ...stage, duration: 1500 }, (context, progress) => {
      for (const grain of dust) {
        if (!grain.gone && progress >= grain.born) {
          grain.gone = true;
          context2.clearRect(grain.x, grain.y, cell, cell);
        }
      }
      context.drawImage(card, 0, 0, from.w, from.h);
      for (const { x, y, born, flies, color, alpha, dx, dy, sway } of dust) {
        const age = (progress - born) / 0.44;
        if (!flies || age < 0 || age > 1) continue;
        const size = cell * (1.15 - age * 0.5);
        context.globalAlpha = alpha * (1 - age * age);
        context.fillStyle = color;
        context.fillRect(x + dx * age * age + Math.sin(sway + age * 5) * 5 * age, y + dy * age * age + Math.cos(sway + age * 4) * 4 * age, size, size);
      }
      context.globalAlpha = 1;
    });
  }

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

  const animations = { eraser, snap, glow };

  // `gone`: the card leaves for good (My slang). Otherwise it fades back in, unsaved.
  return async function play(name, { layer, source, target, accent, gone }) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !source?.isConnected) return;
    target.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.9)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
    const stage = { layer, source, target, accent, gone, from: box(source) };
    const onCard = name !== 'glow';
    const playing = animations[name](stage);
    if (onCard) source.style.visibility = 'hidden';
    source.inert = true;
    await playing.catch(() => {});
    source.inert = false;
    if (gone) {
      // Close the space it leaves behind.
      source.style.visibility = 'hidden';
      source.style.overflow = 'hidden';
      await run(source, [
        { height: `${source.offsetHeight}px`, marginBottom: '0px' },
        { height: '0px', paddingBlock: '0px', marginBottom: '-12px' },
      ], { duration: 260, easing: 'ease-in-out' }).catch(() => {});
    } else if (onCard) {
      source.style.visibility = '';
      source.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
    }
  };
})();
