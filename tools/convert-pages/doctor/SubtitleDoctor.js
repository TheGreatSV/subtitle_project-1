// src/Utils/SubtitleDoctor.js
//
// Checks and repairs damaged subtitle files (SRT, WebVTT, SBV; ASS is checked after parsing).
// Plain JavaScript with no React Native imports, so the website uses the same file.
//
//   diagnoseSubtitles(text, { fileName, durationMs }) →
//     { format, subtitles, issues, summary }
//
// Rules:
//  - No text is ever thrown away. Text whose time can't be read becomes a line placed between
//    its neighbours and reported as "needs a look"; nothing is merged into another line.
//  - Every change is reported. `level` says how loudly:
//      'fixed'  repaired, worth telling the person (a bad time line, lines out of order)
//      'review' repaired as well as possible, the person should check it
//      'quiet'  housekeeping nobody needs to see (line endings, renumbering)
//  - Output times are whole milliseconds, start < end, in time order, numbered 1..n.

import { msToTime } from './SrtParser';

/* ─────────────────────────────── Times ─────────────────────────────── */

const H_M_S = /^(\d{1,3})\s*[:;.]\s*(\d{1,2})\s*[:;.]\s*(\d{1,2})(?:\s*[,.;:]\s*(\d{1,3}))?/;
const M_S_MS = /^(\d{1,3})\s*:\s*(\d{1,2})\s*[,.]\s*(\d{1,3})/;
const STRICT_SRT_TIME = /^\d{2}:\d{2}:\d{2},\d{3}$/;
const STRICT_VTT_TIME = /^(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}$/;
const STRICT_SBV_TIME = /^\d{1,2}:\d{2}:\d{2}\.\d{3}$/;
// Two time-like groups with an arrow between them: a time line even in the middle of a block.
// A full time followed by an arrow, its end missing or broken ("00:00:56,000 -->").
const TIME_THEN_ARROW = /^\s*\d{1,2}\s*[:;.]\s*\d{2}\s*[:;.]\s*\d{2}\s*[,.;:]\s*\d{1,3}\s*(?:-{1,3}\s?>|[–—]\s?>|=>|→)/;
const STRONG_TIME = /\d{1,2}\s*[:;.lO]\s*[\dlO?]{1,2}\s*[:;.,lO]\s*[\dlO?]{1,3}.{0,6}?(?:-{1,3}\s?>|[–—]\s?>|=>|→)\s*[\dlO?]{1,3}\s*[:;.lO]/;
const LOOKS_LIKE_TIME = /\d{1,2}\s*[:;.]\s*\d{2}\s*[:;.,]\s*\d{1,3}|-{1,3}\s?>|→/;
const INDEX_LINE = /^\s*\d{1,6}\s*$/;
const SPACES = /[\t\u00A0\u2000-\u200A\u202F\u3000]/g;

/**
 * Reads one time from the start of `s`. Returns { ms, len, overflow } or null.
 * Accepts H:M:S(,ms) with ":" ";" "." as separators and M:S.ms (WebVTT style, no hours).
 */
const readTime = (s) => {
  const str = s.replace(SPACES, ' ');
  const hms = H_M_S.exec(str);
  const msm = M_S_MS.exec(str);
  // "00:00:01,500" and "00:00:01" are H:M:S; "00:01.500" and "1:02.5" are M:S.ms.
  let m;
  let h;
  let min;
  let sec;
  let frac;
  if (hms && (hms[4] != null || !msm || hms[0].length > msm[0].length)) {
    m = hms;
    [h, min, sec, frac] = [m[1], m[2], m[3], m[4]];
  } else if (msm) {
    m = msm;
    [h, min, sec, frac] = ['0', m[1], m[2], m[3]];
  } else return null;
  const H = Number(h);
  const M = Number(min);
  const S = Number(sec);
  const F = frac ? Number(frac.padEnd(3, '0')) : 0;
  return { ms: ((H * 60 + M) * 60 + S) * 1000 + F, len: m[0].length, overflow: M > 59 || S > 59 };
};

// Between the two times: "-->" and the ways people get it wrong.
const ARROW = /^\s*(?:-{1,3}\s*>|[–—]+\s*>|=+>|→|➔|⟶|>|-{2,3}|-\s|\s)\s*/;

/**
 * A time line → { start, end, standard, overflow } or null. `format` decides which spelling
 * counts as standard and allows SBV's "start,end".
 */
const readTimingLine = (line, format) => {
  let s = line.replace(SPACES, ' ').trim();
  // A number glued to the front: "12 00:00:01,000 --> …"
  const glued = /^(\d{1,6})\s+(?=\d{1,3}\s*[:;.]\s*\d)/.exec(s);
  if (glued) s = s.slice(glued[0].length);
  const a = readTime(s);
  if (!a) return null;
  let rest = s.slice(a.len);
  if (format === 'sbv' && /^\s*,\s*\d/.test(rest)) rest = rest.replace(/^\s*,\s*/, '');
  else {
    const arrow = ARROW.exec(rest);
    if (!arrow) return null;
    rest = rest.slice(arrow[0].length);
  }
  const b = readTime(rest);
  if (!b) return null;
  const after = rest.slice(b.len);
  if (after && !/^\s/.test(after)) return null; // "00:00:01,000 --> 00:00:02,000abc"
  const startText = s.slice(0, a.len).trim();
  const endText = rest.slice(0, b.len).trim();
  const strict = format === 'vtt' ? STRICT_VTT_TIME : format === 'sbv' ? STRICT_SBV_TIME : STRICT_SRT_TIME;
  const sep = format === 'sbv' ? /^,$/ : /^ --> $/;
  const between = s.slice(a.len, s.length - rest.length); // rest is the end of s
  const standard = !glued && strict.test(startText) && strict.test(endText) && sep.test(between);
  return { start: a.ms, end: b.ms, standard, overflow: a.overflow || b.overflow, glued: !!glued };
};

/* ─────────────────────────────── Text ─────────────────────────────── */

const CP1252_HIGH = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};
const MOJIBAKE = /Ã[\u0080-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013-\u203A\u20AC\u2122]|â€[\u0080-\u00BF\u2018-\u201E\u2122\u0153\u02DC]|Â[\u00A0-\u00BF]|à[´µ¤¥]/g;

/** UTF-8 that was read as Windows-1252 ("Ã©" for "é") → the real text. Null if it isn't that. */
const undoMojibake = (text) => {
  const hits = text.match(MOJIBAKE);
  if (!hits || hits.length < 2) return null;
  const bytes = [];
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c < 0x100) bytes.push(c);
    else if (CP1252_HIGH[c] != null) bytes.push(CP1252_HIGH[c]);
    else return null; // a character Windows-1252 can't hold: the text isn't simply mis-decoded
  }
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    const n = b < 0x80 ? 1 : b >= 0xf0 && b < 0xf8 ? 4 : b >= 0xe0 ? 3 : b >= 0xc2 && b < 0xe0 ? 2 : 0;
    if (!n) return null;
    let cp = n === 1 ? b : b & (0xff >> (n + 1));
    for (let k = 1; k < n; k++) {
      const cb = bytes[i + k];
      if (cb == null || (cb & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (cb & 0x3f);
    }
    out += String.fromCodePoint(cp);
    i += n;
  }
  return (out.match(MOJIBAKE) || []).length < hits.length ? out : null;
};

const KNOWN_TAGS = new Set(['i', 'b', 'u', 's', 'font']);

/**
 * Repairs formatting tags in one subtitle: closes unclosed <i>/<b>/<u>/<s>/<font>, drops closing
 * tags with no opening, fixes the order, turns <br> into a new line and removes other HTML.
 * Returns { text, changed }.
 */
export const repairTags = (input) => {
  let text = String(input ?? '');
  const original = text;
  text = text.replace(/<\s*(\/?)\s*([a-zA-Z]+)\s*(\s[^<>]*)?>/g, (m, slash, name, attrs) => {
    const n = name.toLowerCase();
    if (n === 'br') return '\n';
    if (!KNOWN_TAGS.has(n)) return '';
    return `<${slash}${n}${n === 'font' && !slash && attrs ? ` ${attrs.trim()}` : ''}>`;
  });
  const out = [];
  const stack = [];
  const re = /<(\/?)(i|b|u|s|font)(\s[^<>]*)?>/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    out.push(text.slice(last, m.index));
    last = re.lastIndex;
    const [tag, slash, name] = m;
    if (!slash) {
      stack.push({ name, tag });
      out.push(tag);
      continue;
    }
    const at = stack.map((x) => x.name).lastIndexOf(name);
    if (at < 0) continue; // closing tag with nothing to close
    const reopen = stack.splice(at + 1);
    for (let k = reopen.length - 1; k >= 0; k--) out.push(`</${reopen[k].name}>`);
    out.push(`</${name}>`);
    stack.pop();
    for (const x of reopen) {
      out.push(x.tag);
      stack.push(x);
    }
  }
  out.push(text.slice(last));
  for (let k = stack.length - 1; k >= 0; k--) out.push(`</${stack[k].name}>`);
  // Tags wrapping nothing ("<i></i>") are noise.
  let fixed = out.join('');
  let prev;
  do {
    prev = fixed;
    fixed = fixed.replace(/<(i|b|u|s|font)(\s[^<>]*)?>(\s*)<\/\1>/g, '$3');
  } while (fixed !== prev);
  return { text: fixed, changed: fixed !== original };
};

const VTT_TEXT = (t) =>
  t
    .replace(/<v(?:\.[^\s>]+)?\s+[^>]*>/g, '')
    .replace(/<\/v>/g, '')
    .replace(/<\/?(?:c|ruby|rt|lang)(?:\.[^>]*)?[^>]*>/g, '')
    .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');

const visible = (t) => String(t).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * A single word in the number's place that clearly isn't dialogue ("NOT_A_NUMBER", "5a", "#5").
 * Plain words ("Yes", "STOP") stay text: they could be a line of the subtitle before.
 */
const isBrokenIndex = (line) => {
  const t = line.trim();
  return t.length > 0 && t.length <= 24 && !/\s/.test(t) && /[\d_#]/.test(t) && !/[.!?,…]$/.test(t);
};

/** Reading time for a line with no usable end: about 17 characters a second, 1–6 s. */
const estimateMs = (text) => {
  const chars = String(text).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().length;
  return Math.max(1000, Math.min(6000, 400 + chars * 60));
};

/* ─────────────────────────────── Report ─────────────────────────────── */

const ISSUES = {
  'encoding-utf16': ['fixed', 'Fixed the text encoding (the file was saved as UTF-16)'],
  mojibake: ['fixed', 'Fixed garbled letters (like “Ã©” instead of “é”)'],
  'time-format': ['fixed', 'Fixed time lines written the wrong way'],
  'time-overflow': ['fixed', 'Fixed times with more than 59 minutes or seconds'],
  'unreadable-time': ['review', 'A time couldn’t be read, so the line was placed between its neighbours'],
  'no-time': ['review', 'Text without a time was placed between its neighbours'],
  'end-before-start': ['fixed', 'Fixed lines that ended before they started'],
  'zero-length': ['fixed', 'Gave a length to lines that had none'],
  'time-typo': ['review', 'A time looked like a typo, so the line was moved between its neighbours'],
  'out-of-order': ['fixed', 'Put lines back in time order'],
  overlap: ['fixed', 'Shortened lines that ran into the next one'],
  'overlap-kept': ['review', 'Lines that start at almost the same moment (kept as they are)'],
  duplicate: ['fixed', 'Removed repeated lines'],
  tags: ['fixed', 'Fixed broken formatting (like an <i> that was never closed)'],
  long: ['review', 'On screen for an unusually long time'],
  'after-video': ['review', 'Starts after the video ends'],
  'control-chars': ['quiet', 'Removed hidden control characters'],
  bom: ['quiet', 'Removed a byte-order mark'],
  'line-endings': ['quiet', 'Made line endings consistent'],
  invisible: ['quiet', 'Removed invisible characters'],
  numbers: ['quiet', 'Fixed missing or wrong subtitle numbers'],
  'blank-lines': ['quiet', 'Fixed missing or extra blank lines'],
  'stray-number': ['quiet', 'Removed a stray copy of the next line’s number'],
  empty: ['quiet', 'Removed lines with no text'],
  'vtt-header': ['quiet', 'Added the missing WEBVTT header'],
  'bad-number': ['fixed', 'Removed a subtitle number that wasn’t a number'],
  'no-subtitles': ['review', 'No subtitles with readable times were found in this file'],
};

const makeReport = () => {
  const map = new Map();
  const add = (code, item = {}) => {
    if (!map.has(code)) map.set(code, []);
    map.get(code).push(item);
    return item;
  };
  const list = () =>
    [...map.entries()]
      .filter(([, items]) => items.length)
      .map(([code, items]) => {
        const [level, title] = ISSUES[code] || ['fixed', code];
        return { code, level, title, count: items.length, items: items.filter((x) => Object.keys(x).length) };
      });
  const entries = () => [...map.entries()].flatMap(([code, items]) => items.map((item) => [code, item]));
  const remove = (code, item) => {
    const items = map.get(code);
    const at = items ? items.indexOf(item) : -1;
    if (at >= 0) items.splice(at, 1);
  };
  return { add, list, entries, remove };
};

const LEVEL_ORDER = { review: 0, fixed: 1, quiet: 2 };

/* ─────────────────────────────── Detect ─────────────────────────────── */

export const detectFormat = (fileName, text) => {
  const name = String(fileName || '').toLowerCase();
  if (/\.(ass|ssa)$/.test(name) || /^\uFEFF?\s*\[Script Info\]/i.test(text)) return 'ass';
  if (name.endsWith('.vtt') || /^\uFEFF?\s*WEBVTT/.test(text)) return 'vtt';
  if (name.endsWith('.sbv')) return 'sbv';
  if (name.endsWith('.srt')) return 'srt';
  const head = text.slice(0, 4000);
  if (/^\s*\d{1,2}:\d{2}:\d{2}\.\d{1,3}\s*,\s*\d{1,2}:\d{2}:\d{2}\.\d{1,3}\s*$/m.test(head) && !/-->/.test(head)) return 'sbv';
  if (/^\s*(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}\s+-->/m.test(head) && !/^\s*\d{2}:\d{2}:\d{2},\d{3}\s+-->/m.test(head)) return 'vtt';
  return 'srt';
};

/* ─────────────────────────────── Clean the raw text ─────────────────────────────── */

const cleanRaw = (input, report) => {
  let text = String(input ?? '');
  if (/^\uFEFF/.test(text)) {
    report.add('bom');
    text = text.replace(/^\uFEFF+/, '');
  }
  // UTF-16 read as single bytes: a NUL after nearly every character.
  const nuls = (text.match(/\u0000/g) || []).length;
  if (nuls) {
    if (nuls > text.length / 4) report.add('encoding-utf16');
    else report.add('control-chars');
    text = text.replace(/\u0000/g, '').replace(/^\uFEFF+|^\u00FF\u00FE|^\u00FE\u00FF/, '');
  }
  if (/\r/.test(text)) {
    const crlf = (text.match(/\r\n/g) || []).length;
    const lf = (text.match(/(^|[^\r])\n/g) || []).length;
    const cr = (text.match(/\r(?!\n)/g) || []).length;
    if ((crlf && lf) || cr) report.add('line-endings');
    text = text.replace(/\r\n?/g, '\n');
  }
  const fixedMojibake = undoMojibake(text);
  if (fixedMojibake != null) {
    report.add('mojibake');
    text = fixedMojibake;
  }
  if (/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
    report.add('control-chars');
    text = text.replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  }
  if (/[\u200B\u2060\uFEFF]/.test(text)) {
    report.add('invisible');
    text = text.replace(/[\u200B\u2060\uFEFF]/g, '');
  }
  return text;
};

/* ─────────────────────────────── Blocks → cues ─────────────────────────────── */

/**
 * Line-by-line reading for SRT, WebVTT and SBV. Every non-blank line ends up in a cue,
 * as its time, its number, or its text.
 */
const readCues = (text, format, report) => {
  const lines = text.split('\n');
  const cues = [];
  let cur = null;
  let blankSince = true; // at the start of a block
  let skipBlock = false; // inside a VTT header / NOTE / STYLE / REGION block
  let pendingIndex = null; // number line seen just before a time line
  let lead = []; // text before the first cue

  const newCue = (props) => {
    cur = { textLines: [], ...props };
    cues.push(cur);
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      blankSince = true;
      skipBlock = false;
      continue;
    }
    const atBlockStart = blankSince;
    blankSince = false;

    if (format === 'vtt' && atBlockStart && /^(WEBVTT|NOTE|STYLE|REGION)\b/.test(line.trim())) {
      skipBlock = true;
      continue;
    }
    if (skipBlock) continue;

    const timing = readTimingLine(line, format);
    if (timing) {
      // No blank line before this cue (and no number line starting a block): note it.
      if (cur && !atBlockStart && !(pendingIndex && pendingIndex.atBlockStart)) report.add('blank-lines', { line: i + 1 });
      if (!timing.standard) report.add('time-format', { line: i + 1, before: line.trim(), after: `${msToTime(timing.start)} --> ${msToTime(timing.end)}` });
      if (timing.overflow) report.add('time-overflow', { line: i + 1, before: line.trim() });
      // A number line right before the time belongs to this cue, not to the previous one.
      if (cur && pendingIndex != null && cur.textLines.length && cur.textLines[cur.textLines.length - 1] === pendingIndex.text) {
        cur.textLines.pop();
      }
      if (cur && pendingIndex != null) {
        // "…text\n2\n\n2\n00:00…": a stray copy of the next number at the end of the text.
        const tl = cur.textLines;
        while (tl.length > 1 && (tl[tl.length - 1] === '' || tl[tl.length - 1].trim() === pendingIndex.text.trim())) {
          if (tl[tl.length - 1] !== '') report.add('stray-number', { line: pendingIndex.line });
          tl.pop();
        }
      }
      newCue({ start: timing.start, end: timing.end, line: i + 1, rawTime: line.trim(), index: pendingIndex && !pendingIndex.broken ? Number(pendingIndex.text) : null });
      pendingIndex = null;
      continue;
    }

    const nextLine = lines[i + 1] != null ? lines[i + 1] : '';
    if (!INDEX_LINE.test(line) && isBrokenIndex(line) && readTimingLine(nextLine, format)) {
      report.add('bad-number', { line: i + 1, before: line.trim() });
      pendingIndex = { text: line.trim(), line: i + 1, atBlockStart, broken: true };
      continue;
    }
    if (INDEX_LINE.test(line)) {
      const nextIsTiming = !!readTimingLine(nextLine, format);
      if (nextIsTiming) {
        pendingIndex = { text: line.trim(), line: i + 1, atBlockStart };
        if (cur && !atBlockStart) cur.textLines.push(line.trim()); // removed again when the time comes
        continue;
      }
      // A number followed by a broken time line, even with no blank line before it.
      if (!atBlockStart && cur && (STRONG_TIME.test(nextLine) || TIME_THEN_ARROW.test(nextLine))) {
        newCue({ start: null, end: null, line: i + 1, index: Number(line.trim()), broken: nextLine.trim() });
        report.add('unreadable-time', { line: i + 1, before: nextLine.trim() });
        i++;
        continue;
      }
      // With no blank line before it, a number is only a new subtitle (with its time line
      // missing) when it is exactly the next number after the current one's.
      if (!atBlockStart && cur && cur.index != null && Number(line.trim()) === cur.index + 1 && nextLine.trim() && !INDEX_LINE.test(nextLine)) {
        newCue({ start: null, end: null, line: i + 1, index: Number(line.trim()), broken: null });
        report.add('no-time', { line: i + 1 });
        continue;
      }
      // A number at the start of a block followed by text but no readable time: a cue whose
      // time line is missing or broken.
      if (atBlockStart && nextLine.trim() && cur) {
        const broken = LOOKS_LIKE_TIME.test(nextLine) ? nextLine.trim() : null;
        newCue({ start: null, end: null, line: i + 1, index: Number(line.trim()), broken });
        report.add(broken ? 'unreadable-time' : 'no-time', { line: i + 1, before: broken || undefined });
        if (broken) i++; // the broken time line is not text
        continue;
      }
    }

    // A time-like line we can't read: at the start of a block, or clearly a time line anywhere.
    if (cur && !INDEX_LINE.test(line) && ((atBlockStart && LOOKS_LIKE_TIME.test(line)) || STRONG_TIME.test(line) || TIME_THEN_ARROW.test(line))) {
      newCue({ start: null, end: null, line: i + 1, index: null, broken: line.trim() });
      report.add('unreadable-time', { line: i + 1, before: line.trim() });
      continue;
    }

    if (!cur) {
      lead.push({ text: line.trim(), line: i + 1 });
      continue;
    }
    if (atBlockStart && cur.textLines.length) {
      report.add('blank-lines', { line: i + 1 });
    }
    cur.textLines.push(line.trim());
  }

  // Text before the first cue: number lines and a lone "WEBVTT" are expected; anything else
  // is a subtitle whose time is missing.
  const leadText = lead.filter((l) => !INDEX_LINE.test(l.text) && !/^WEBVTT\b/.test(l.text));
  if (leadText.length) {
    const broken = leadText.find((l) => LOOKS_LIKE_TIME.test(l.text));
    const words = leadText.filter((l) => l !== broken);
    if (words.length) {
      report.add(broken ? 'unreadable-time' : 'no-time', { line: leadText[0].line, before: broken ? broken.text : undefined });
      cues.unshift({ start: null, end: null, line: leadText[0].line, index: null, broken: broken ? broken.text : null, textLines: words.map((l) => l.text) });
    }
  }
  return cues;
};

/* ─────────────────────────────── Timing repair ─────────────────────────────── */

const repairTiming = (list, report, durationMs) => {
  // 1. End before start, or no length (before anything measures gaps between lines).
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c.start == null) continue;
    if (c.end < c.start) {
      const before = `${msToTime(c.start)} --> ${msToTime(c.end)}`;
      // Almost always the two times written the wrong way round.
      if (c.start - c.end <= 15000) [c.start, c.end] = [c.end, c.start];
      else c.end = c.start + estimateMs(c.text);
      report.add('end-before-start', { line: c.line, before, after: `${msToTime(c.start)} --> ${msToTime(c.end)}` });
    } else if (c.end === c.start) {
      c.end = c.start + estimateMs(c.text);
      report.add('zero-length', { line: c.line, after: `${msToTime(c.start)} --> ${msToTime(c.end)}` });
    }
  }

  // 2. One line far out of place among neighbours that are in order: a typo in its time
  //    (01:00:05 for 00:00:05). It loses its time and is placed in step 3, with any other lines
  //    that need one, so they share the gap. Two lines that are merely swapped are left for the
  //    sort below. Neighbours are the nearest lines that have a time.
  const timed = list.filter((x) => x.start != null);
  const typos = [];
  for (let i = 1; i < timed.length - 1; i++) {
    const p = timed[i - 1];
    const c = timed[i];
    const n = timed[i + 1];
    const pp = timed[i - 2];
    const nn = timed[i + 2];
    const neighboursInOrder = p.start <= n.start && (!pp || pp.start <= p.start) && (!nn || n.start <= nn.start);
    const tooLate = c.start > n.start && (!nn || c.start > nn.start) && c.start - n.start > 30000;
    const tooEarly = c.start < p.start && (!pp || c.start < pp.start) && p.start - c.start > 30000;
    if (neighboursInOrder && (tooLate || tooEarly)) typos.push(c);
  }
  for (const c of typos) {
    c.typo = `${msToTime(c.start)} --> ${msToTime(c.end)}`;
    c.keepLen = Math.max(c.end - c.start, 0);
    c.start = null;
    c.end = null;
  }

  // 3. Lines with no time: each run of them shares the gap between the timed lines around it.
  //    A broken time line's readable half is used when it fits; a mistyped line keeps its length.
  const halves = (c) => {
    if (!c.broken) return {};
    const parts = c.broken.split(/\s*(?:-+\s*>|[–—]+\s*>|=+>|→|>|\s-\s)\s*/);
    const a = parts[0] ? readTime(parts[0].trim()) : null;
    const b = parts[1] ? readTime(parts[1].trim()) : null;
    return {
      start: a && a.len === parts[0].trim().length ? a.ms : null,
      end: b && b.len === parts[1].trim().length ? b.ms : null,
    };
  };
  for (let i = 0; i < list.length; i++) {
    if (list[i].start != null) continue;
    let j = i;
    while (j + 1 < list.length && list[j + 1].start == null) j++;
    const run = list.slice(i, j + 1);
    const prev = i > 0 ? list[i - 1] : null;
    const next = j + 1 < list.length ? list[j + 1] : null;
    const lo = prev ? prev.end : 0;
    const want = run.map((c) => c.keepLen || estimateMs(c.text));
    const hi = next ? next.start : lo + want.reduce((x, y) => x + y + 40, 40);
    if (run.length === 1) {
      const c = run[0];
      const h = halves(c);
      let start = h.start;
      let end = h.end;
      const est = want[0];
      if (start == null || start < lo - 1 || start >= hi) start = end != null && end - est >= lo && end <= hi ? end - est : lo + (prev ? 40 : 0);
      if (end == null || end <= start || end > hi) end = Math.min(start + est, Math.max(start + 1, hi - (next ? 40 : 0)));
      c.start = Math.max(0, Math.round(start));
      c.end = Math.max(c.start + 1, Math.round(end));
    } else {
      // Several in a row: one after another, shrunk to fit the gap if they must.
      const gap = 40;
      const room = Math.max(run.length, hi - lo - gap * (run.length + 1));
      const total = want.reduce((x, y) => x + y, 0);
      const k = total > room ? room / total : 1;
      let t = lo + (prev ? gap : 0);
      run.forEach((c, n) => {
        c.start = Math.round(t);
        c.end = Math.max(c.start + 1, Math.round(t + want[n] * k));
        t = c.end + gap * (k < 1 ? k : 1);
      });
    }
    for (const c of run) {
      c.placed = true;
      if (c.typo) report.add('time-typo', { line: c.line, before: c.typo });
    }
    i = j;
  }

  // 4. Time order (stable: lines that start together keep their order).
  const sorted = list.map((c, k) => ({ c, k })).sort((x, y) => x.c.start - y.c.start || x.k - y.k);
  const moved = sorted.filter((x, k) => x.k !== k).length;
  if (moved) report.add('out-of-order', {});
  if (moved) for (let k = 0; k < list.length; k++) list[k] = sorted[k].c;

  // 5. Repeated lines (same text, touching or overlapping): keep one, covering both.
  for (let i = list.length - 1; i > 0; i--) {
    const p = list[i - 1];
    const c = list[i];
    if (visible(c.text) === visible(p.text) && c.start <= p.end + 100) {
      p.end = Math.max(p.end, c.end);
      if (c.text.length > p.text.length) p.text = c.text; // keep the copy with formatting
      report.add('duplicate', { line: c.line });
      list.splice(i, 1);
    }
  }

  // 6. Overlaps: shorten a line that runs into the next, unless both start together (two
  //    speakers on purpose).
  for (let i = 0; i < list.length - 1; i++) {
    const c = list[i];
    const n = list[i + 1];
    if (c.end > n.start) {
      if (n.placed && !c.placed) {
        // A line we placed ourselves never overlaps: move it after this one.
        const len = Math.max(n.end - n.start, 500);
        n.start = c.end;
        n.end = n.start + len;
      } else if (n.start - c.start >= 500 || c.placed) {
        const before = `${msToTime(c.start)} --> ${msToTime(c.end)}`;
        c.end = n.start;
        report.add('overlap', { line: c.line, before, after: `${msToTime(c.start)} --> ${msToTime(c.end)}` });
      } else {
        report.add('overlap-kept', { line: c.line });
      }
    }
  }

  // 7. Things to look at, left as they are.
  for (const c of list) {
    const len = c.end - c.start;
    if (len > 12000 && len > estimateMs(c.text) * 3) report.add('long', { line: c.line, after: `${Math.round(len / 1000)} s` });
    if (durationMs && c.start > durationMs + 1000) report.add('after-video', { line: c.line, after: msToTime(c.start) });
  }
};

/**
 * A subtitle can be repaired in several steps (a time over 59 minutes, then ending before it
 * starts, then moved as a typo). Report it once, under the most important heading, from the
 * time line in the file to the time it ended up with.
 */
const TIMING_RANK = { 'unreadable-time': 0, 'no-time': 0, 'time-typo': 0, 'end-before-start': 1, 'zero-length': 1, 'time-overflow': 2, 'time-format': 3 };
const mergeTimingReports = (list, report) => {
  const byLine = new Map();
  for (const [code, item] of report.entries()) {
    if (!(code in TIMING_RANK) || item.line == null) continue;
    if (!byLine.has(item.line)) byLine.set(item.line, []);
    byLine.get(item.line).push({ code, item });
  }
  const cueAt = new Map();
  for (const c of list) if (c.line != null && !cueAt.has(c.line)) cueAt.set(c.line, c);
  for (const [line, group] of byLine) {
    group.sort((a, b) => TIMING_RANK[a.code] - TIMING_RANK[b.code]);
    group.slice(1).forEach(({ code, item }) => report.remove(code, item));
    const keep = group[0].item;
    const c = cueAt.get(line);
    if (!c) continue;
    if (c.rawTime) keep.before = c.rawTime;
    keep.after = `${msToTime(c.start)} --> ${msToTime(c.end)}`;
  }
};

/* ─────────────────────────────── Main ─────────────────────────────── */

/**
 * Checks and repairs subtitle text.
 *   fileName    used to tell the format (falls back to looking at the content)
 *   durationMs  the video's length, when known, to flag lines after its end
 *   parseAss    the app's ASS parser, for .ass/.ssa (the timing checks run on its result)
 */
export const diagnoseSubtitles = (input, { fileName = '', durationMs = null, parseAss = null } = {}) => {
  const report = makeReport();
  const text = cleanRaw(input, report);
  const format = detectFormat(fileName, text);

  let list;
  if (format === 'ass') {
    list = (parseAss ? parseAss(text) : []).map((s, k) => ({ start: s.startTime, end: s.endTime, text: s.text, line: null, k }));
  } else {
    if (format === 'vtt' && !/^\s*WEBVTT/.test(text) && String(fileName).toLowerCase().endsWith('.vtt')) report.add('vtt-header');
    const cues = readCues(text, format, report);
    const numbered = cues.filter((c) => c.index != null);
    const renumbered = cues.some((c, k) => c.index !== k + 1);
    if (format === 'srt' && cues.length && (numbered.length < cues.length || renumbered)) report.add('numbers', {});
    list = [];
    for (const c of cues) {
      let body = c.textLines.filter((l) => l !== '').join('\n').trim();
      if (format === 'vtt') body = VTT_TEXT(body).trim();
      const tags = repairTags(body);
      if (tags.changed) report.add('tags', { line: c.line, before: body.split('\n')[0], after: tags.text.split('\n')[0] });
      body = tags.text.replace(/\n{2,}/g, '\n').trim();
      if (!body) {
        if (c.start != null) report.add('empty', { line: c.line });
        continue;
      }
      list.push({ start: c.start, end: c.end, text: body, line: c.line, broken: c.broken || null, rawTime: c.rawTime || c.broken || null });
    }
  }

  if (list.length && list.some((c) => c.start != null)) {
    repairTiming(list, report, durationMs);
    mergeTimingReports(list, report);
  } else if (format !== 'ass') list = []; // no readable time anywhere: not a subtitle file

  const subtitles = list.map((c, k) => ({
    index: k + 1,
    startTime: Math.max(0, Math.round(c.start)),
    endTime: Math.max(Math.round(c.start) + 1, Math.round(c.end)),
    text: c.text,
  }));
  // Report lines by their place in the result too, so the app can jump to them.
  const cueAtLine = new Map();
  list.forEach((c, k) => c.line != null && !cueAtLine.has(c.line) && cueAtLine.set(c.line, k + 1));
  const issues = report
    .list()
    .map((iss) => ({
      ...iss,
      items: iss.items.map((it) => (cueAtLine.has(it.line) ? { ...it, cue: cueAtLine.get(it.line) } : it)),
    }))
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  if (!subtitles.length) {
    issues.length = 0;
    issues.push({ code: 'no-subtitles', level: 'review', title: 'No subtitles with readable times were found in this file', count: 1, items: [] });
  }
  const count = (lvl) => issues.filter((x) => x.level === lvl).reduce((n, x) => n + x.count, 0);
  return {
    format,
    subtitles,
    issues,
    summary: { lines: subtitles.length, review: count('review'), fixed: count('fixed'), quiet: count('quiet') },
  };
};

/** One short sentence for a summary, e.g. "Fixed 7 problems · 1 needs a look". Empty when nothing to say. */
export const describeDiagnosis = (summary) => {
  if (!summary) return '';
  const parts = [];
  if (summary.fixed) parts.push(`Fixed ${summary.fixed} problem${summary.fixed === 1 ? '' : 's'}`);
  if (summary.review) parts.push(`${summary.review} need${summary.review === 1 ? 's' : ''} a look`);
  return parts.join(' · ');
};
