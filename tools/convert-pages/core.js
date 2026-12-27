/**
 * Shared UI for the srtcreator.com tool pages (converters, shift, encoding).
 * Handles: file drop / pick / paste, validation, file info, warnings, output
 * options, preview, download, copy, "convert another", GA4 events.
 * Uses the editor's own parsers and writers, so results match the editor.
 */
import { decodeBytes, detectFormat, parseSubtitles, writeSubtitles, FORMATS, IMPORT_ACCEPT } from '../../src/lib/formats';
import { bestEncoding, decode, LABEL } from './detect';

export const NAMES = { srt: 'SRT', vtt: 'WebVTT', ass: 'ASS/SSA', sbv: 'SBV', txt: 'Plain text', csv: 'CSV' };
const MAX_BYTES = 25 * 1024 * 1024;

export function track(name, params) {
  try { if (typeof window.gtag === 'function') window.gtag('event', name, params); } catch { /* never break the tool */ }
}

export const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function baseName(name) {
  const n = (name || 'subtitles').replace(/\.[^.]+$/, '').trim();
  return n || 'subtitles';
}

/** Timing problems worth telling the user about. */
export function checkCues(cues) {
  let overlaps = 0, badDur = 0, empty = 0;
  cues.forEach((c, i) => {
    if (c.endMs <= c.startMs) badDur += 1;
    if (!c.text.replace(/<[^>]+>|\{\\[^}]*\}/g, '').trim()) empty += 1;
    if (i > 0 && c.startMs < cues[i - 1].endMs) overlaps += 1;
  });
  return { overlaps, badDur, empty };
}

export function problemNotes(cues) {
  const p = checkCues(cues);
  const notes = [];
  if (p.overlaps) notes.push(`${plural(p.overlaps, 'cue')} overlap${p.overlaps === 1 ? 's' : ''} the one before.`);
  if (p.badDur) notes.push(`${plural(p.badDur, 'cue')} end${p.badDur === 1 ? 's' : ''} before ${p.badDur === 1 ? 'it starts' : 'they start'}.`);
  if (p.empty) notes.push(`${plural(p.empty, 'cue')} ${p.empty === 1 ? 'has' : 'have'} no text.`);
  if (notes.length) notes.push('These are kept as they are. The full editor can fix them in one click.');
  return notes;
}

/** Parse decoded text into { format, cues } or null when there are no cues. */
export function parseText(text, name) {
  let parsed;
  try { parsed = parseSubtitles(text, name); } catch { return null; }
  if (!parsed.cues || !parsed.cues.length || !text.trim()) return null;
  return parsed;
}

/**
 * Wire up a tool page.
 *   root     – the #converter element
 *   onLoad   – ({ name, text, bytes, encoding }) => boolean (true = loaded, show result)
 *   getCues  – () => cues to write (after the tool's own changes)
 *   getNotes – optional () => extra notes shown above the preview
 *   problems – optional (cues) => notes about timing problems (default: problemNotes)
 *   write    – optional (format, cues, options) => file text, or null for the normal writer
 */
export function setupTool(root, { onLoad, getCues, getNotes = () => [], problems = problemNotes, write = () => null, defaultBom = false, outputSuffix = '' }) {
  const $ = (k) => root.querySelector(`[data-c="${k}"]`);
  const drop = $('drop'), input = $('file'), paste = $('paste'), pasteBox = $('paste-box'),
    pasteBtn = $('paste-go'), pasteToggle = $('paste-toggle'), result = $('result'), info = $('info'),
    warn = $('warn'), err = $('error'), to = $('to'), eol = $('eol'), bom = $('bom'), preview = $('preview'),
    dl = $('download'), copy = $('copy'), again = $('again'), editor = $('editor');
  const page = root.dataset.page || '';

  input.accept = IMPORT_ACCEPT;
  Object.entries(FORMATS).forEach(([k, f]) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = f.label;
    to.appendChild(o);
  });
  const fixedTo = root.dataset.to && FORMATS[root.dataset.to] ? root.dataset.to : null;
  to.value = fixedTo || 'srt';
  eol.value = /Win/i.test(navigator.platform || navigator.userAgent) ? 'crlf' : 'lf';
  bom.checked = defaultBom;

  const api = { loaded: false, name: '', from: 'srt', out: '' };

  function showError(msg) {
    err.textContent = msg; err.hidden = !msg;
    if (msg) result.hidden = true;
  }

  function setInfo(rows) {
    info.innerHTML = '';
    rows.forEach(([k, v]) => {
      const d = document.createElement('div');
      const a = document.createElement('span'); a.textContent = k;
      const b = document.createElement('b'); b.textContent = v; b.title = v;
      d.append(a, b); info.appendChild(d);
    });
  }

  function render() {
    if (!api.loaded) return;
    const cues = getCues();
    const fmt = to.value;
    const options = { eol: eol.value, bom: bom.checked, title: api.name };
    const out = write(fmt, cues, options) ?? writeSubtitles(cues, fmt, options);
    const lines = out.replace(/^﻿/, '').split(/\r?\n/);
    preview.value = lines.slice(0, 40).join('\n') + (lines.length > 40 ? `\n…  (${plural(lines.length - 40, 'more line')})` : '');
    const fileName = `${baseName(api.name)}${outputSuffix}.${FORMATS[fmt].ext}`;
    if (dl._url) URL.revokeObjectURL(dl._url);
    dl._url = URL.createObjectURL(new Blob([out], { type: `${FORMATS[fmt].mime};charset=utf-8` }));
    dl.href = dl._url;
    dl.download = fileName;
    dl.querySelector('span').textContent = `Download ${fileName}`;
    $('note').textContent = FORMATS[fmt].note;
    const notes = [...getNotes(), ...problems(cues)];
    warn.innerHTML = '';
    notes.forEach(n => { const li = document.createElement('li'); li.textContent = n; warn.appendChild(li); });
    warn.hidden = !notes.length;
    api.out = out;
  }

  function accept(payload) {
    showError('');
    let ok = false;
    try { ok = onLoad(payload); } catch { ok = false; }
    if (!ok) {
      if (err.hidden) showError('No subtitles found in that file. Check that it is an SRT, VTT, ASS, SSA, SBV or plain-text subtitle file.');
      track('subtitle_tool_failed', { page, reason: 'no_cues' });
      return;
    }
    api.loaded = true;
    api.name = payload.name;
    if (!fixedTo) to.value = ['srt', 'vtt', 'ass', 'sbv'].includes(api.from) ? api.from : 'srt';
    result.hidden = false;
    drop.classList.add('done');
    render();
    track(root.dataset.event || 'subtitle_convert', { page, from: api.from, to: to.value, cues: getCues().length });
    result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function readFile(file) {
    if (!file) return;
    if (file.size > MAX_BYTES) { showError('That file is too large to be a subtitle file (over 25 MB). Choose the .srt, .vtt, .ass or .sbv file instead of the video.'); return; }
    if (/^(video|audio|image)\//.test(file.type)) { showError('That looks like a video, audio or image file. Choose the subtitle file (.srt, .vtt, .ass, .sbv) instead.'); return; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let { text, encoding } = decodeBytes(bytes);
      // The editor's reader falls back to Windows-1252 for anything that isn't UTF-8/16.
      // Pick the most readable legacy encoding instead (Cyrillic, Arabic, Chinese…).
      if (encoding === 'Windows-1252') {
        const best = bestEncoding(bytes);
        if (best && best !== 'windows-1252' && !best.startsWith('utf')) {
          text = decode(bytes, best);
          encoding = `${LABEL[best].split(' · ')[0]} (detected)`;
        }
      }
      accept({ name: file.name, text, bytes, encoding });
    } catch {
      showError('That file could not be read. Try saving it again as plain text, then retry.');
    }
  }

  input.addEventListener('change', () => { readFile(input.files[0]); input.value = ''; });
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'dragend'].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (e) => {
    e.preventDefault(); drop.classList.remove('over');
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) readFile(f);
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    if (drop.contains(e.target)) return;
    e.preventDefault();
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) readFile(f);
  });

  pasteToggle.addEventListener('click', () => {
    pasteBox.hidden = !pasteBox.hidden;
    pasteToggle.setAttribute('aria-expanded', String(!pasteBox.hidden));
    if (!pasteBox.hidden) paste.focus();
  });
  pasteBtn.addEventListener('click', () => {
    const t = paste.value;
    if (!t.trim()) { showError('Paste some subtitle text first.'); return; }
    accept({ name: `subtitles.${detectFormat(t)}`, text: t, bytes: null, encoding: 'Pasted text' });
  });

  [to, eol, bom].forEach(el => el.addEventListener('change', () => {
    if (el === to && to.value === 'csv') bom.checked = true;
    render();
  }));

  dl.addEventListener('click', () => track('subtitle_download', { page, from: api.from, to: to.value }));
  copy.addEventListener('click', async () => {
    if (!api.loaded) return;
    try {
      await navigator.clipboard.writeText(api.out.replace(/^﻿/, ''));
      copy.textContent = 'Copied ✓';
    } catch { copy.textContent = 'Copy failed'; }
    setTimeout(() => { copy.textContent = 'Copy text'; }, 1800);
  });
  again.addEventListener('click', () => {
    api.loaded = false; result.hidden = true; drop.classList.remove('done'); paste.value = ''; showError('');
    drop.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input.click();
  });
  editor.addEventListener('click', () => track('open_editor_click', { page }));

  Object.assign(api, { render, setInfo, showError, $ });
  return api;
}
