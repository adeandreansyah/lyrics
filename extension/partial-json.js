// Reads as much as possible from JSON that is still arriving: everything up to the
// last finished value, with the open brackets closed. Returns null when that is nothing.
export function parsePartial(text) {
  const open = [];
  let inString = false;
  let safe = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') open.push('}');
    else if (c === '[') open.push(']');
    else if (c === '}' || c === ']') {
      open.pop();
      safe = { end: i + 1, closers: open.toReversed().join('') };
    } else if (c === ',') safe = { end: i, closers: open.toReversed().join('') };
  }
  if (!safe) return null;
  try {
    return JSON.parse(text.slice(0, safe.end) + safe.closers);
  } catch {
    return null;
  }
}
