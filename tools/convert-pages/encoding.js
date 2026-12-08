/**
 * Fix subtitle encoding page (/tools/fix-subtitle-encoding/).
 * Re-reads the original bytes with an encoding the user picks (or the best guess),
 * can repair double-encoded UTF-8 ("Ã©" → "é"), and always saves UTF-8.
 */
import { setupTool, parseText, NAMES, track } from './core';
import { ENCODINGS, LABEL, GROUP, decode, suggest, repairDoubleEncoding } from './detect';

const root = typeof document !== 'undefined' ? document.getElementById('converter') : null;
if (root) {
  const q = (s) => root.querySelector(`[data-e="${s}"]`);
  const sel = q('encoding'), chips = q('chips'), sample = q('sample'), repairBox = q('repair-box'), repair = q('repair'), encNote = q('enc-note');
  ENCODINGS.forEach(([group, list]) => {
    const og = document.createElement('optgroup'); og.label = group;
    list.forEach(([k, n]) => { const o = document.createElement('option'); o.value = k; o.textContent = n; og.appendChild(o); });
    sel.appendChild(og);
  });

  let bytes = null, name = '', text = '', cues = [], autoEnc = '', fixedText = null;

  function apply(enc, { userPicked = false } = {}) {
    text = bytes ? decode(bytes, enc) : text;
    fixedText = repairDoubleEncoding(text);
    repairBox.hidden = !fixedText;
    const use = fixedText && repair.checked ? fixedText : text;
    const parsed = parseText(use, name);
    cues = parsed ? parsed.cues : [];
    tool.from = parsed ? parsed.format : 'srt';
    sel.value = enc;
    // A readable sample of the dialogue (not timings), so the user can judge it.
    const lines = cues.slice(0, 60).map(c => c.text.replace(/<[^>]+>|\{\\[^}]*\}/g, '').replace(/\n/g, ' ')).filter(t => /[^\x00-\x7F]/.test(t));
    const shown = (lines.length ? lines : cues.slice(0, 6).map(c => c.text)).slice(0, 6);
    sample.replaceChildren(...(shown.length ? shown : ['(no text)']).map(t => { const d = document.createElement('div'); d.textContent = t; return d; }));
    tool.setInfo([['File', name], ['Format', NAMES[tool.from] || tool.from], ['Reading as', LABEL[enc] ? LABEL[enc].split(' · ')[0] : enc], ['Cues', cues.length.toLocaleString()]]);
    encNote.textContent = userPicked ? '' : (autoEnc && enc === autoEnc ? 'Best guess shown. If the text still looks wrong, pick your language below.' : '');
    if (tool.loaded) tool.render();
    return !!parsed;
  }

  const tool = setupTool(root, {
    defaultBom: true,
    outputSuffix: '-utf8',
    onLoad(p) {
      name = p.name; bytes = p.bytes; text = p.text;
      chips.innerHTML = '';
      if (!bytes) { // pasted text: no bytes to re-read, but double-encoding can still be repaired
        sel.disabled = true; autoEnc = 'utf-8';
        return apply('utf-8');
      }
      sel.disabled = false;
      const sugg = suggest(bytes);
      autoEnc = sugg.length ? sugg[0].enc : 'utf-8';
      sugg.slice(0, 4).forEach((s, i) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'chip-btn'; b.dataset.enc = s.enc;
        b.textContent = `${i === 0 ? '✓ ' : ''}${LABEL[s.enc].split(' · ')[0]} (${GROUP[s.enc].split(' (')[0]})`; b.title = LABEL[s.enc];
        b.addEventListener('click', () => { apply(s.enc, { userPicked: true }); track('encoding_pick', { page: root.dataset.page || '', encoding: s.enc, via: 'suggestion' }); });
        chips.appendChild(b);
      });
      return apply(autoEnc);
    },
    getCues: () => cues,
    getNotes: () => (repairBox.hidden || !repair.checked ? [] : ['Double-encoded characters were repaired (for example “Ã©” → “é”).']),
  });

  sel.addEventListener('change', () => { apply(sel.value, { userPicked: true }); track('encoding_pick', { page: root.dataset.page || '', encoding: sel.value, via: 'menu' }); });
  repair.addEventListener('change', () => apply(sel.value, { userPicked: true }));
}
