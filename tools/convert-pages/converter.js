/**
 * Converter pages (/convert/...). Format conversion only; everything else is in core.js.
 */
import { setupTool, parseText, NAMES } from './core';

const root = typeof document !== 'undefined' ? document.getElementById('converter') : null;
if (root) {
  let cues = [];
  let isTxt = false;
  const tool = setupTool(root, {
    onLoad({ name, text, encoding }) {
      const parsed = parseText(text, name);
      if (!parsed) return false;
      cues = parsed.cues; isTxt = parsed.format === 'txt';
      tool.from = parsed.format;
      tool.setInfo([['File', name], ['Detected', NAMES[parsed.format] || parsed.format], ['Encoding', encoding], ['Cues', cues.length.toLocaleString()]]);
      return true;
    },
    getCues: () => cues,
    getNotes: () => (isTxt ? ['This looks like plain text, so each paragraph became a cue with estimated timing. Open it in the editor to time it against your video.'] : []),
  });
}
