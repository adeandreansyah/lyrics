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

  // Every line of lyrics with the range it covers on the page.
  function readLines(containers) {
    const lines = [];
    let text = '';
    let first = null;
    let last = null;

    function endLine() {
      const clean = text.replace(/\s+/g, ' ').trim();
      if (clean) {
        const range = document.createRange();
        range.setStart(...first);
        range.setEnd(...last);
        lines.push({ text: clean, range });
      }
      text = '';
      first = last = null;
    }

    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.data;
        if (node.data.trim()) {
          first ??= [node, node.data.length - node.data.trimStart().length];
          last = [node, node.data.trimEnd().length];
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches(SKIP)) return;
      const breaks = node.tagName === 'BR' || BLOCK.has(node.tagName);
      if (breaks) endLine();
      node.childNodes.forEach(walk);
      if (breaks) endLine();
    }

    for (const container of containers) {
      walk(container);
      endLine();
    }
    return lines;
  }

  // "[Verse 1: Kendrick Lamar]" -> title "Verse 1", header "Verse 1: Kendrick Lamar"
  function parse(lines) {
    const sections = [];
    let current = null;
    for (const line of lines) {
      const header = line.text.match(/^\[(.+)\]$/);
      if (header) {
        current = { header: header[1].trim(), title: header[1].split(':')[0].trim(), lines: [] };
        sections.push(current);
      } else {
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

  return { findContainers, readLines, parse, textRanges };
})();
