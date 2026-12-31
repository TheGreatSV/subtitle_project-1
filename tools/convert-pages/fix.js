/**
 * Fix a broken subtitle file page (/tools/fix-srt-file/).
 * doctor/SubtitleDoctor.js finds and repairs (the same file SRT Creator X uses on import);
 * this file shows what was wrong and what changed, then hands the repaired cues to core.js
 * for the preview and download.
 */
import { setupTool, NAMES, plural, track } from './core';
import { parseSubtitles } from '../../src/lib/formats';
import { makeCue } from '../../src/lib/cues';
import { diagnoseSubtitles, describeDiagnosis } from './doctor/SubtitleDoctor';

const EXAMPLE = `1
00:00:01,000 --> 00:00:03,500
The last ferry leaves at nine.

00:00:04,100 -> 00:00:06,000
Then we have eleven minutes.

3
00:00:06.800 --> 00:00:09,900
Is that our boat?
4
00:00:13,000 --> 00:00:10,400
No, that's the night ferry!

5
00:00:13,600 --> 00:00:16,000
<i>Two tickets, please.

6
01:00:16,700 --> 01:00:18,900
One way or return?

7
00:00:19,500 --> 00:00:22,800
Return. We'll be back on Sunday.

8
00:00:2l:4OO -> 00:00:2?:000
Then hurry, they're closing the gate.

9
00:00:26,000 --> 00:00:28,000
Made it. Just.
`;

// For .ass/.ssa the doctor checks the timing of what the editor's own reader finds.
const parseAss = (text) =>
  parseSubtitles(text, 'file.ass').cues.map((c) => ({ startTime: c.startMs, endTime: c.endMs, text: c.text }));

const LEVEL = { review: 'Needs a look', fixed: 'Fixed', quiet: 'Tidied' };
const MAX_ITEMS = 40;

const root = typeof document !== 'undefined' ? document.getElementById('converter') : null;
if (root) {
  const q = (s) => root.querySelector(`[data-s="${s}"]`);
  const panel = q('panel'), headline = q('headline'), sub = q('sub'), groups = q('groups'), example = q('example');
  let report = null, cues = [], format = 'srt';

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  function group(iss) {
    const d = el('details', 'fx-grp');
    if (iss.level === 'review') d.open = true;
    const sum = el('summary');
    sum.append(el('span', `fx-tag ${iss.level}`, LEVEL[iss.level]), el('span', 'fx-ttl', iss.title));
    if (iss.count > 1) sum.appendChild(el('span', 'fx-cnt', `× ${iss.count.toLocaleString()}`));
    d.appendChild(sum);
    const ul = el('ul', 'fx-items');
    const items = (iss.items || []).filter((it) => it.line != null || it.before || it.after);
    if (!items.length) {
      ul.appendChild(el('li', 'fx-none', iss.note || (iss.code === 'out-of-order' ? 'Every subtitle is now in time order.' : 'Done for the whole file.')));
    }
    items.slice(0, MAX_ITEMS).forEach((it) => {
      const li = el('li');
      const where = [it.cue && `Subtitle ${it.cue}`, it.line && `line ${it.line} of your file`].filter(Boolean).join(' · ');
      if (where) li.appendChild(el('span', 'fx-where', where));
      if (it.before) li.appendChild(el('code', it.after ? 'fx-was' : '', it.before));
      if (it.before && it.after) li.appendChild(el('span', 'fx-arrow', '→'));
      if (it.after) li.appendChild(el('code', 'fx-now', it.after));
      ul.appendChild(li);
    });
    if (items.length > MAX_ITEMS) ul.appendChild(el('li', 'fx-none', `and ${plural(items.length - MAX_ITEMS, 'more like these', 'more like these')}`));
    d.appendChild(ul);
    return d;
  }

  function draw() {
    const s = report.summary;
    const clean = !s.fixed && !s.review;
    panel.classList.toggle('clean', clean);
    headline.textContent = clean ? 'No problems found. This file is fine.' : `${describeDiagnosis(s)}.`;
    sub.textContent = clean
      ? (s.quiet ? 'A few small things were tidied (below). You can still save it in another format.' : 'You can still save it in another format below.')
      : s.review
        ? 'Everything is fixed. Lines marked “Needs a look” were repaired as well as possible: check them in the preview or the editor.'
        : 'Everything is fixed. Check the changes, then download the fixed file below.';
    groups.textContent = '';
    report.issues.filter((i) => i.level !== 'quiet').forEach((i) => groups.appendChild(group(i)));
    const quiet = report.issues.filter((i) => i.level === 'quiet');
    if (quiet.length) {
      groups.appendChild(group({
        code: 'quiet', level: 'quiet', count: 1, title: 'Small things, nothing you need to check', items: [],
        note: quiet.map((i) => i.title + (i.count > 1 ? ` (${i.count.toLocaleString()})` : '')).join(' · '),
      }));
    }
  }

  const tool = setupTool(root, {
    onLoad({ name, text, encoding }) {
      const r = diagnoseSubtitles(text, { fileName: name, parseAss });
      if (!r.subtitles.length) {
        tool.showError('No subtitles with readable times were found in that file. Check that it is a subtitle file (.srt, .vtt, .sbv, .ass), not a video or a document.');
        return false;
      }
      // core.js reads the bytes; a file that wasn't UTF-8 is saved as UTF-8, which is a fix too.
      if (encoding && !/^UTF-8$|^Pasted/.test(encoding)) {
        r.issues.unshift({ code: 'encoding', level: 'fixed', count: 1, items: [],
          title: `Converted from ${encoding.replace(/\s*\(detected\)$/, '')} to UTF-8, which works on more TVs, players and websites`,
          note: 'The letters stay the same; only the way they are stored changes.' });
        r.summary = { ...r.summary, fixed: r.summary.fixed + 1 };
      }
      report = r;
      format = r.format;
      cues = r.subtitles.map((c) => makeCue({ startMs: c.startTime, endMs: c.endTime, text: c.text }));
      tool.from = format;
      tool.setInfo([['File', name], ['Format', NAMES[format] || format], ['Subtitles', cues.length.toLocaleString()],
        ['Fixed', `${r.summary.fixed.toLocaleString()}${r.summary.review ? ` · ${r.summary.review} to check` : ''}`]]);
      draw();
      track('subtitle_fix_file', { page: root.dataset.page || '', format, fixed: r.summary.fixed, review: r.summary.review });
      return true;
    },
    getCues: () => cues,
    getNotes: () => (format === 'ass' ? ['ASS styling (fonts, colours, positions) isn’t kept: only the text, italic, bold and times.'] : []),
    // The doctor has already fixed what core.js would warn about; what's left is in the panel.
    problems: () => [],
    outputSuffix: '-fixed',
  });

  if (example) {
    example.addEventListener('click', () => {
      const box = root.querySelector('[data-c="paste-box"]');
      const toggle = root.querySelector('[data-c="paste-toggle"]');
      box.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      root.querySelector('[data-c="paste"]').value = EXAMPLE;
      root.querySelector('[data-c="paste-go"]').click();
      track('subtitle_fix_example', { page: root.dataset.page || '' });
    });
  }
}
