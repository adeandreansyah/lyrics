// Finds the lyrics on a Genius page and turns them into sections and lines.
// Runs before content.js in the same isolated world.
globalThis.GlanceLyrics = (() => {
  const SKIP = '[data-exclude-from-selection], script, style, noscript, button, svg';
  const BLOCK = new Set(['DIV', 'P', 'SECTION', 'H1', 'H2', 'H3', 'LI', 'UL']);

  function findContainers(root = document) {
    const marked = [...root.querySelectorAll('[data-lyrics-container="true"]')];
    const found = marked.length
      ? marked
      : [...root.querySelectorAll('[class*="Lyrics__Container"], [class*="Lyrics-sc"][class*="Container"]')];
    // Never read a nested container twice.
    return found.filter((el) => !found.some((other) => other !== el && other.contains(el)));
  }

  function toText(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.data.replace(/\s+/g, ' ');
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(SKIP)) return '';
    if (node.tagName === 'BR') return '\n';
    const inner = [...node.childNodes].map(toText).join('');
    return BLOCK.has(node.tagName) ? `\n${inner}\n` : inner;
  }

  function extract(containers) {
    return containers
      .map(toText)
      .join('\n')
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // "[Verse 1: Kendrick Lamar]" -> title "Verse 1", header "Verse 1: Kendrick Lamar"
  function parse(text) {
    const sections = [];
    let current = null;
    for (const line of text.split('\n')) {
      const header = line.match(/^\[(.+)\]$/);
      if (header) {
        current = { header: header[1].trim(), title: header[1].split(':')[0].trim(), lines: [] };
        sections.push(current);
      } else if (line) {
        if (!current) {
          current = { header: '', title: '', lines: [] };
          sections.push(current);
        }
        current.lines.push(line);
      }
    }
    return sections.filter((section) => section.lines.length);
  }

  function textRanges(containers) {
    const ranges = [];
    for (const container of containers) {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.data.trim() || node.parentElement.closest(SKIP)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        ranges.push(range);
      }
    }
    return ranges;
  }

  return { findContainers, extract, parse, textRanges };
})();
