/**
 * Finding and fixing overlapping subtitles. No page code here, so it can be tested on its own.
 *
 *   openDoc(text, name)        → { format, cues, … } (keeps what's needed to save the file unchanged)
 *   findRepeats(cues)          → repeated lines from scrolling captions
 *   analyze(cues)              → one finding per subtitle that runs into a later one
 *   run(doc, choices)          → { cues, findings, repeats, left }
 *   saveDoc(doc, cues, opts)   → file text in the original format (ASS styles and VTT settings survive)
 */
import { parseSubtitles } from '../../src/lib/formats';
import { formatTime } from '../../src/lib/time';

export const MIN_KEEP_MS = 100;     // never trim a subtitle shorter than this
const READABLE_MS = 500;
const READABLE_CPS = 25;
const SHORT_PIECE_MS = 700;         // pieces shorter than this would only flash
const TOUCHING_MS = 100;            // scrolling captions follow each other within this gap

export const visible = (t) => String(t).replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '');
const norm = (t) => visible(t).replace(/\s+/g, ' ').trim();
const newlines = (s) => String(s).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

// ---------------------------------------------------------------------------
// Opening a file
// ---------------------------------------------------------------------------

const VTT_ARROW = /^(\s*(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})(.*)$/;

/** Every cue's id line, settings and untouched text, plus the blocks between cues (header, NOTE, STYLE). */
function scanVtt(text) {
  const lines = newlines(text).split('\n');
  const items = [];
  let between = [], i = 0;
  while (i < lines.length) {
    if (/^(NOTE|STYLE|REGION)\b/.test(lines[i])) {
      while (i < lines.length && lines[i].trim() !== '') { between.push(lines[i]); i += 1; }
      continue;
    }
    const m = lines[i].match(VTT_ARROW);
    if (!m) { between.push(lines[i]); i += 1; continue; }
    // The line right above the times is this cue's identifier.
    let label = '';
    if (between.length && between[between.length - 1].trim() !== '' && (between.length > 1 || items.length)
      && !/^(WEBVTT|Kind:|Language:)/.test(between[between.length - 1])) label = between.pop();
    const item = { before: between, label, timeLine: lines[i], settings: m[2] };
    between = []; i += 1;
    const body = [];
    const spacer = (k) => lines[k] !== '' && (lines[k + 1] || '').trim() !== '' && !VTT_ARROW.test(lines[k + 1]) && !VTT_ARROW.test(lines[k + 2] || '');
    while (i < lines.length && (lines[i].trim() !== '' || (!body.length && spacer(i))) && !VTT_ARROW.test(lines[i])) { body.push(lines[i]); i += 1; }
    item.raw = body.join('\n');
    items.push(item);
  }
  return { items, after: between };
}

const ASS_TIME = /^(\d+):(\d{2}):(\d{2})[.:](\d{1,3})$/;
const assMs = (t) => {
  const m = String(t).trim().match(ASS_TIME);
  return m ? +m[1] * 3600000 + +m[2] * 60000 + +m[3] * 1000 + (m[4].length === 2 ? +m[4] * 10 : +m[4].padEnd(3, '0')) : NaN;
};
const assTime = (ms) => {
  const c = Math.round(ms / 10);
  const p = (n) => String(n).padStart(2, '0');
  return `${Math.floor(c / 360000)}:${p(Math.floor(c / 6000) % 60)}:${p(Math.floor(c / 100) % 60)}.${p(c % 100)}`;
};

/** Dialogue lines with their fields, in the same order as the editor's parser returns them. */
function scanAss(text) {
  const lines = newlines(text).split('\n');
  let inEvents = false;
  let fields = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
  const items = [];
  lines.forEach((line, n) => {
    const sec = line.match(/^\s*\[(.+)\]\s*$/);
    if (sec) { inEvents = sec[1].toLowerCase() === 'events'; return; }
    if (!inEvents) return;
    if (/^\s*Format\s*:/i.test(line)) { fields = line.replace(/^\s*Format\s*:/i, '').split(',').map(f => f.trim().toLowerCase()); return; }
    const d = line.match(/^(\s*Dialogue\s*:\s?)(.*)$/i);
    if (!d) return;
    const at = fields.indexOf('text'), parts = d[2].split(','), head = parts.slice(0, at), raw = parts.slice(at).join(',');
    const s = fields.indexOf('start'), e = fields.indexOf('end');
    const startMs = assMs(head[s]);
    if (Number.isNaN(startMs) || Number.isNaN(assMs(head[e])) || /\\p[1-9]/.test(raw)) return;
    const get = (f) => (fields.indexOf(f) >= 0 ? String(head[fields.indexOf(f)]).trim() : '');
    items.push({ line: n, lead: d[1], head, s, e, raw, startMs, layer: get('layer'), style: get('style') });
  });
  return { lines, items: items.map((x, i) => [x, i]).sort((a, b) => a[0].startMs - b[0].startMs || a[1] - b[1]).map(([x]) => x) };
}

/** Subtitles in different places don't cover each other, so they aren't treated as a mistake. */
function placeOf(format, cue, item) {
  if (format === 'ass' && item) {
    const spot = (item.raw.match(/\\(?:pos|move|org)\([^)]*\)|\\an?\d+/g) || []).join('');
    return `${item.layer}|${item.style}|${spot}`;
  }
  if (format === 'vtt' && item) return (item.settings.match(/\b(?:line|position|region):\S+/g) || []).sort().join(' ');
  const an = cue.text.match(/^\{\\an([1-9])\}/);
  return an ? `an${an[1]}` : 'an2';
}

export function openDoc(text, name = '') {
  const { format, cues: parsed } = parseSubtitles(text, name);
  const doc = { format, exact: false };
  let items = [];
  if (format === 'vtt') {
    const s = scanVtt(text);
    if (s.items.length === parsed.length) { items = s.items; doc.after = s.after; doc.exact = true; }
  } else if (format === 'ass') {
    const s = scanAss(text);
    if (s.items.length === parsed.length) { items = s.items; doc.lines = s.lines; doc.exact = true; }
  }
  const all = parsed.map((c, i) => ({
    id: i, n: i + 1, startMs: c.startMs, endMs: c.endMs, text: c.text,
    raw: items[i] ? items[i].raw : c.text, item: items[i] || null, place: placeOf(format, c, items[i]),
  }));
  const sorted = [...all].sort((a, b) => a.startMs - b.startMs || a.id - b.id);
  doc.moved = sorted.filter((c, i) => i && c.id < sorted[i - 1].id).length;
  doc.cues = sorted.map((c, i) => ({ ...c, n: i + 1 }));
  return doc;
}

// ---------------------------------------------------------------------------
// Scrolling captions: each subtitle repeats the last line of the one before
// ---------------------------------------------------------------------------

const cleanLines = (c) => c.text.split('\n').map(norm).filter(Boolean);

/** Lines of `cur` that were already on screen in `prev` (0 when nothing scrolled). */
function carriedOver(prev, cur) {
  if (!prev || cur.startMs - prev.endMs >= TOUCHING_MS || prev.place !== cur.place) return 0;
  const p = cleanLines(prev), c = cleanLines(cur);
  for (let k = Math.min(p.length, c.length); k > 0; k -= 1) {
    if (p.slice(-k).join('\n') !== c.slice(0, k).join('\n')) continue;
    const flash = Math.min(prev.endMs - prev.startMs, cur.endMs - cur.startMs) <= TOUCHING_MS;
    return k < c.length || k < p.length || flash ? k : 0; // the same text twice at normal length isn't scrolling
  }
  return 0;
}

/** Only a file that does this again and again is treated as scrolling; a one-off repeat is left alone. */
export function findRepeats(cues) {
  const hits = [];
  cues.forEach((c, i) => { const k = carriedOver(cues[i - 1], c); if (k) hits.push({ id: c.id, k }); });
  return hits.length >= 2 && hits.length >= (cues.length - 1) * 0.25 ? hits : [];
}

const stripWordTimes = (raw) => raw.replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}>/g, '').replace(/<\/?c(?:[.\s][^>]*)?>/g, '');

function dropLines(text, k, clean) {
  let left = k;
  return text.split('\n').filter(l => {
    if (!norm(clean(l))) return false;
    if (left > 0) { left -= 1; return false; }
    return true;
  }).map(l => clean(l).trim()).join('\n');
}

export function removeRepeats(cues, hits) {
  const by = new Map(hits.map(h => [h.id, h.k]));
  const out = [];
  cues.forEach(c => {
    const k = by.get(c.id) || 0;
    if (k && k >= cleanLines(c).length) {
      const last = out[out.length - 1]; // the line simply stayed on screen a little longer
      if (last && c.endMs - c.startMs > TOUCHING_MS) last.endMs = Math.max(last.endMs, c.endMs);
      return;
    }
    out.push({ ...c, text: dropLines(c.text, k, (l) => l), raw: dropLines(c.raw, k, stripWordTimes), edited: true });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Overlaps
// ---------------------------------------------------------------------------

const usable = (c) => c.endMs > c.startMs;

/** Where `a` would end if trimmed: `gap` before the next one, or right at it when there's no room. */
export function trimEnd(a, next, gap) {
  const withGap = next.startMs - gap;
  return withGap - a.startMs >= MIN_KEEP_MS ? withGap : next.startMs;
}

function classify(a, hits, gap) {
  const next = hits[0];
  if (norm(a.text) && hits.some(h => norm(h.text) === norm(a.text))) return 'repeat';
  const dur = a.endMs - a.startMs;
  const left = trimEnd(a, next, gap) - a.startMs;
  const chars = norm(a.text).length;
  const readable = left >= MIN_KEEP_MS && (left >= dur * 0.8 || (left >= READABLE_MS && chars / (left / 1000) <= READABLE_CPS));
  if (!readable) return 'both';
  const inside = next.endMs <= a.endMs;
  if (inside && dur > 7000 && (hits.length > 1 || dur > 10000)) return 'runaway';
  if (inside && a.endMs - next.endMs >= SHORT_PIECE_MS) return 'both';
  return 'small';
}

/** One finding per subtitle that is still on screen when a later one starts. `cues` must be in time order. */
export function analyze(cues, gap = 0) {
  const out = [];
  for (let i = 0; i < cues.length; i += 1) {
    const a = cues[i];
    if (!usable(a)) continue;
    const later = [];
    for (let j = i + 1; j < cues.length && cues[j].startMs < a.endMs; j += 1) if (usable(cues[j])) later.push(cues[j]);
    if (!later.length) continue;
    const same = later.filter(c => c.place === a.place);
    const hits = same.length ? same : later;
    const type = same.length ? classify(a, hits, gap) : 'placed';
    const twin = type === 'repeat' ? hits.find(h => norm(h.text) === norm(a.text)) : null;
    out.push({
      id: a.id, type, a, next: twin || hits[0], hits,
      byMs: Math.min(a.endMs, hits[0].endMs) - hits[0].startMs,
      canTrim: hits[0].startMs - a.startMs >= MIN_KEEP_MS,
    });
  }
  return out;
}

export const defaultAction = (type, format) => {
  if (type === 'repeat') return 'merge';
  if (type === 'placed') return 'keep';
  if (type === 'both') return format === 'ass' ? 'keep' : 'together'; // ASS players stack them by design
  return 'trim';
};

export function actionsFor(f) {
  const trim = f.canTrim ? ['trim'] : [];
  if (f.type === 'repeat') return ['merge', ...trim, 'keep'];
  if (f.type === 'placed') return ['keep', ...trim];
  return [...trim, 'together', 'keep'];
}

const isSound = (t) => /^[[(♪].*[\])♪]$/s.test(norm(t));
const hasDash = (t) => /^[-–—‐]/.test(norm(t));

/** Text for several subtitles shown at once, with a dash per speaker. */
function joinCues(list, format) {
  if (list.length === 1) return { text: list[0].text, raw: list[0].raw };
  const dash = !list.some(c => isSound(c.text) || hasDash(c.text));
  const pos = (list[0].text.match(/^\{\\an[1-9]\}/) || [''])[0];
  const one = (t, br) => { // two short lines from one speaker fit on one
    const flat = t.split(br).map(s => s.trim()).filter(Boolean).join(' ');
    return visible(flat).length <= 40 ? flat : t;
  };
  const mark = (t) => (dash ? `- ${t}` : t);
  const text = pos + list.map(c => mark(one(c.text.replace(/^\{\\an[1-9]\}/, ''), '\n'))).join('\n');
  const raw = format === 'ass'
    ? list.map((c, i) => `${i ? '{\\r}' : ''}${mark(one(c.raw, '\\N'))}`).join('\\N')
    : format === 'vtt' ? list.map(c => mark(one(c.raw, '\n'))).join('\n') : text;
  return { text, raw };
}

/** Subtitles that overlap on purpose → a run of subtitles that never overlap but show the same words. */
function flatten(group, format) {
  const points = [...new Set(group.flatMap(c => [c.startMs, c.endMs]))].sort((x, y) => x - y);
  let parts = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const set = group.filter(c => c.startMs <= points[i] && c.endMs >= points[i + 1]);
    if (set.length) parts.push({ s: points[i], e: points[i + 1], set });
  }
  const has = (p, q) => q.set.every(c => p.set.includes(c));
  const tidy = () => {
    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      const prev = parts[i - 1] && parts[i - 1].e === p.s ? parts[i - 1] : null;
      const next = parts[i + 1] && parts[i + 1].s === p.e ? parts[i + 1] : null;
      if (next && has(p, next) && has(next, p)) { next.s = p.s; parts.splice(i, 1); return true; }
      if (p.e - p.s >= SHORT_PIECE_MS) continue;
      if (next && has(next, p)) { next.s = p.s; parts.splice(i, 1); return true; }
      if (prev && has(prev, p)) { prev.e = p.e; parts.splice(i, 1); return true; }
      if (prev && next && p.set.every(c => prev.set.includes(c) || next.set.includes(c))) { next.s = p.s; parts.splice(i, 1); return true; }
    }
    return false;
  };
  while (tidy());
  const used = new Set();
  return parts.map(p => {
    const base = p.set[0];
    const first = !used.has(base.id); used.add(base.id);
    return { ...base, ...joinCues(p.set, format), startMs: p.s, endMs: p.e, from: p.set.map(c => c.id), extra: !first, edited: true, joined: p.set.length > 1 };
  });
}

const byStart = (a, b) => a.startMs - b.startMs || a.id - b.id;

/**
 * Apply the choices. choices = {
 *   gap, repeats: boolean, types: { small: 'trim', … }, each: { [finding key]: action } }
 */
export function run(doc, { gap = 83, repeats = true, types = {}, each = {} } = {}) {
  const pick = (f) => {
    const allowed = actionsFor(f);
    const want = each[f.key] || types[f.type] || defaultAction(f.type, doc.format);
    if (allowed.includes(want)) return want;
    return f.type === 'repeat' ? 'merge' : allowed.includes('together') ? 'together' : 'keep';
  };
  const hits = doc.format === 'ass' ? [] : findRepeats(doc.cues);
  let list = (repeats && hits.length ? removeRepeats(doc.cues, hits) : doc.cues).map(c => ({ ...c }));
  const findings = [];
  const seen = new Set();

  // 1. The same text twice. Merging can create a new neighbour, so look again until nothing changes.
  for (let again = true; again;) {
    again = false;
    const twins = analyze(list, gap).filter(f => f.type === 'repeat' && !seen.has(`${f.id}:repeat:${f.next.id}`));
    const gone = new Set();
    twins.forEach(f => {
      if (gone.has(f.a.id) || gone.has(f.next.id)) return;
      f.key = `${f.id}:repeat:${f.next.id}`;
      f.action = pick(f);
      seen.add(f.key);
      const from = { ...f.a };
      if (f.action === 'merge') {
        f.a.endMs = Math.max(f.a.endMs, f.next.endMs);
        gone.add(f.next.id); again = true;
      } else if (f.action === 'trim') { f.a.endMs = trimEnd(f.a, f.hits[0], gap); again = true; }
      findings.push({ ...f, a: from });
    });
    if (gone.size) list = list.filter(c => !gone.has(c.id));
  }

  // 2. Everything else: decide first, then trim, then combine what should stay together.
  const rest = analyze(list, gap).filter(f => f.type !== 'repeat');
  rest.forEach(f => { f.key = `${f.id}:overlap`; f.action = pick(f); findings.push({ ...f, a: { ...f.a }, hits: f.hits.map(h => ({ ...h })), next: { ...f.next } }); });
  rest.filter(f => f.action === 'trim').forEach(f => { f.a.endMs = trimEnd(f.a, f.hits[0], gap); });

  const root = new Map();
  const find = (x) => { let r = x; while (root.has(r) && root.get(r) !== r) r = root.get(r); return r; };
  rest.filter(f => f.action === 'together').forEach(f => f.hits.forEach(h => {
    if (h.startMs >= f.a.endMs) return;
    [f.a.id, h.id].forEach(x => { if (!root.has(x)) root.set(x, x); });
    root.set(find(h.id), find(f.a.id));
  }));
  if (root.size) {
    const groups = new Map();
    list.forEach(c => { if (root.has(c.id)) { const r = find(c.id); groups.set(r, [...(groups.get(r) || []), c]); } });
    list = [...list.filter(c => !root.has(c.id)), ...[...groups.values()].flatMap(g => flatten(g, doc.format))].sort(byStart);
  }

  findings.sort((x, y) => (x.type === 'placed') - (y.type === 'placed') || x.a.startMs - y.a.startMs || x.id - y.id);
  return { cues: list, findings, repeats: hits, left: analyze(list, gap).length };
}

// ---------------------------------------------------------------------------
// Saving in the original format
// ---------------------------------------------------------------------------

function saveVtt(doc, cues) {
  const items = doc.cues.map(c => c.item);
  const labels = items.map(x => x.label).filter(Boolean);
  const numbered = labels.length > 0 && labels.every(l => /^\s*\d+\s*$/.test(l));
  const original = new Map(doc.cues.map(c => [c.id, c]));
  const out = [];
  const blocks = (lines) => lines.join('\n').split(/\n\s*\n/).map(b => b.replace(/^\n+|\s+$/g, '')).filter(Boolean);
  // Blocks between cues stay in front of the first saved cue that came at or after them.
  const pending = [...doc.cues].sort((a, b) => a.id - b.id).filter(c => c.item.before.some(l => l.trim())).map(c => [c.id, c.item.before]);
  if (!pending.length || !/^\s*WEBVTT/.test(pending[0][1].join('\n'))) out.push('WEBVTT');
  let n = 0;
  cues.forEach(c => {
    while (pending.length && pending[0][0] <= c.id) out.push(...blocks(pending.shift()[1]));
    const was = original.get(c.id);
    const same = was && was.startMs === c.startMs && was.endMs === c.endMs;
    const time = same ? c.item.timeLine : `${formatTime(c.startMs, '.')} --> ${formatTime(c.endMs, '.')}${c.item.settings}`;
    n += 1;
    const label = numbered ? String(n) : c.extra ? '' : c.item.label;
    out.push([label, time, c.raw].filter(x => x !== '').join('\n'));
  });
  pending.forEach(([, b]) => out.push(...blocks(b)));
  out.push(...blocks(doc.after || []));
  return `${out.join('\n\n')}\n`;
}

function saveAss(doc, cues) {
  const lines = doc.lines.map(l => [l]);
  doc.cues.forEach(c => { lines[c.item.line] = []; });
  cues.forEach(c => {
    const x = c.item, head = [...x.head];
    head[x.s] = assTime(c.startMs); head[x.e] = assTime(c.endMs);
    lines[x.line].push(`${x.lead}${[...head, c.raw].join(',')}`);
  });
  return lines.flat().join('\n');
}

/** File text in the original format, or null when the normal writer should be used. */
export function saveDoc(doc, cues, { eol = 'lf', bom = false } = {}) {
  if (!doc.exact) return null;
  let out = doc.format === 'ass' ? saveAss(doc, cues) : saveVtt(doc, cues);
  if (eol === 'crlf') out = out.replace(/\n/g, '\r\n');
  return (bom ? '\uFEFF' : '') + out;
}

