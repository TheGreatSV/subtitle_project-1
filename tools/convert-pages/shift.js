/**
 * Shift subtitles page (/tools/shift-subtitles/).
 * Same rules as the editor's Shift timing dialog, plus "set the first subtitle's
 * time" and "only from a point onward". Cues pushed entirely before 0:00 are removed;
 * a cue that straddles 0:00 is trimmed to start at 0.
 */
import { setupTool, parseText, NAMES, plural, track } from './core';
import { formatTime } from '../../src/lib/time';

/** "2.5", "-1,2", "+3", "1:02.5", "00:01:02,500" → ms (NaN if not a time). Sign allowed in front. */
export function parseDuration(str) {
  let s = String(str).trim().replace(/\s+/g, '');
  if (!s) return 0;
  let sign = 1;
  if (/^[+-]/.test(s)) { if (s[0] === '-') sign = -1; s = s.slice(1); }
  s = s.replace(/s$/i, '');
  if (/^\d+([.,]\d+)?$/.test(s)) return sign * Math.round(parseFloat(s.replace(',', '.')) * 1000);
  const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (!m) return NaN;
  const ms = (+(m[1] || 0)) * 3600000 + (+m[2]) * 60000 + (+m[3]) * 1000 + +(String(m[4] || '0').padEnd(3, '0'));
  return sign * ms;
}

export function shiftCues(cues, deltaMs, fromMs = 0) {
  let removed = 0, trimmed = 0, shifted = 0;
  const out = [];
  cues.forEach(c => {
    if (c.startMs < fromMs) { out.push(c); return; }
    let startMs = c.startMs + deltaMs, endMs = c.endMs + deltaMs;
    shifted += 1;
    if (endMs <= 0) { removed += 1; return; }
    if (startMs < 0) { startMs = 0; trimmed += 1; }
    out.push({ ...c, startMs: Math.round(startMs), endMs: Math.round(endMs) });
  });
  return { cues: out, removed, trimmed, shifted };
}

const fmtDelta = (ms) => `${ms < 0 ? '−' : '+'}${(Math.abs(ms) / 1000).toFixed(3).replace(/\.?0+$/, '') || '0'} s`;

const root = typeof document !== 'undefined' ? document.getElementById('converter') : null;
if (root) {
  const q = (s) => root.querySelector(s);
  const modeBtns = root.querySelectorAll('[data-mode]');
  const amount = q('[data-s="amount"]'), dirBtns = root.querySelectorAll('[data-dir]'),
    fromOn = q('[data-s="from-on"]'), fromAt = q('[data-s="from-at"]'), target = q('[data-s="target"]'),
    firstLine = q('[data-s="first-line"]'), summary = q('[data-s="summary"]'), amountErr = q('[data-s="amount-err"]');
  let cues = [], mode = 'amount', dir = 1, result = null;

  function compute() {
    let delta, fromMs = 0, bad = '';
    if (mode === 'amount') {
      const v = parseDuration(amount.value);
      if (Number.isNaN(v)) bad = 'Enter the amount as seconds (2.5) or a time (00:00:02,500).';
      delta = Number.isNaN(v) ? 0 : (amount.value.trim().startsWith('-') ? v : dir * v);
      if (fromOn.checked) {
        const f = parseDuration(fromAt.value);
        if (Number.isNaN(f) || f < 0) bad = bad || 'Enter the starting point as a time, like 00:10:00 or 600.';
        else fromMs = f;
      }
    } else {
      const t = parseDuration(target.value);
      if (Number.isNaN(t) || t < 0) { bad = 'Enter when the first subtitle should appear, like 00:00:12,500.'; delta = 0; }
      else delta = t - (cues[0] ? cues[0].startMs : 0);
    }
    amountErr.textContent = bad; amountErr.hidden = !bad;
    result = shiftCues(cues, delta, fromMs);
    result.delta = delta; result.fromMs = fromMs;
    const where = fromMs > 0 ? ` from ${formatTime(fromMs)} onward` : '';
    summary.textContent = delta === 0
      ? 'No change yet: enter how far to move the subtitles.'
      : `${plural(result.shifted, 'cue')} moved ${fmtDelta(delta)} (${delta > 0 ? 'later' : 'earlier'})${where}.`;
    tool.render();
  }

  const tool = setupTool(root, {
    onLoad({ name, text, encoding }) {
      const parsed = parseText(text, name);
      if (!parsed) return false;
      cues = parsed.cues; tool.from = parsed.format;
      tool.setInfo([['File', name], ['Format', NAMES[parsed.format] || parsed.format], ['Cues', cues.length.toLocaleString()], ['First cue', formatTime(cues[0].startMs)]]);
      firstLine.textContent = `First subtitle now starts at ${formatTime(cues[0].startMs)}: “${cues[0].text.replace(/<[^>]+>|\{\\[^}]*\}/g, '').replace(/\n/g, ' ').slice(0, 70)}”`;
      if (!target.value) target.value = formatTime(cues[0].startMs);
      setTimeout(compute);
      return true;
    },
    getCues: () => (result ? result.cues : cues),
    getNotes: () => {
      const n = [];
      if (result && result.removed) n.push(`${plural(result.removed, 'cue')} would end before 0:00, so ${result.removed === 1 ? 'it was' : 'they were'} removed.`);
      if (result && result.trimmed) n.push(`${plural(result.trimmed, 'cue')} now start${result.trimmed === 1 ? 's' : ''} at 0:00 (trimmed at the start of the video).`);
      return n;
    },
    outputSuffix: '',
  });

  modeBtns.forEach(b => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    modeBtns.forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    root.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== mode; });
    compute();
  }));
  dirBtns.forEach(b => b.addEventListener('click', () => {
    dir = +b.dataset.dir;
    dirBtns.forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    compute();
  }));
  fromOn.addEventListener('change', () => { fromAt.disabled = !fromOn.checked; compute(); });
  [amount, fromAt, target].forEach(el => el.addEventListener('input', compute));
  root.querySelectorAll('[data-quick]').forEach(b => b.addEventListener('click', () => {
    amount.value = b.dataset.quick; compute();
  }));
  root.querySelector('[data-c="download"]').addEventListener('click', () => {
    if (result) track('subtitle_shift', { page: root.dataset.page || '', mode, delta_ms: result.delta, cues: result.shifted });
  });
}
