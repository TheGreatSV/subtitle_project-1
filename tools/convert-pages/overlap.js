/**
 * Fix overlapping subtitles page (/tools/fix-overlapping-subtitles/).
 * overlap-lib.js finds and fixes; this file shows every overlap before and after,
 * and lets people change what happens to a whole kind or to a single one.
 */
import { setupTool, NAMES, plural, track } from './core';
import { openDoc, run, saveDoc, actionsFor, defaultAction, visible } from './overlap-lib';
import { formatTime } from '../../src/lib/time';

const KINDS = {
  small: ['Runs into the next one', 'The first subtitle ends a little too late.'],
  runaway: ['End time looks wrong', 'It stays on screen long after the next one has started, often because of a typing mistake.'],
  repeat: ['Same text twice', 'Two overlapping subtitles say the same thing.'],
  both: ['Both needed at once', 'Often two people talking. Ending the first one early would leave too little time to read it.'],
  placed: ['In different places', 'For example a sign at the top and dialogue at the bottom. They don’t cover each other.'],
};
const ACTIONS = { trim: 'End the first one earlier', together: 'Show both in one subtitle', merge: 'Merge into one', keep: 'Leave as it is' };
const STEP = 20;
const EXAMPLE = `1
00:00:01,000 --> 00:00:03,400
The last ferry leaves at nine.

2
00:00:03,200 --> 00:00:05,600
Then we have eleven minutes.

3
00:00:06,000 --> 00:00:08,000
Is that our boat?

4
00:00:06,000 --> 00:00:08,000
No, that's the night ferry!

5
00:00:09,000 --> 00:00:11,000
Two tickets, please.

6
00:00:10,800 --> 00:00:12,500
Two tickets, please.

7
00:00:13,000 --> 00:01:15,000
One way or return?

8
00:00:16,000 --> 00:00:18,000
Return. We'll be back on Sunday.

9
00:00:19,000 --> 00:00:21,500
Then hurry, they're closing the gate.
`;

const root = typeof document !== 'undefined' ? document.getElementById('converter') : null;
if (root) {
  const q = (s) => root.querySelector(`[data-s="${s}"]`);
  const panel = q('panel'), headline = q('headline'), kindsBox = q('kinds'), gapSel = q('gap'), listBox = q('list'),
    listWrap = q('list-wrap'), more = q('more'), summary = q('summary'), jump = q('jump'), gapRow = q('gap-row'), output = q('output');
  let doc = null, result = null, before = 0, types = {}, each = {}, repeats = true, shown = STEP;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const words = (t) => visible(t).replace(/\s*\n\s*/g, '\n').trim() || '(no text)';
  const sec = (ms) => `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)} s`;

  function choice(options, value, label, onChange) {
    const s = el('select'); s.setAttribute('aria-label', label);
    options.forEach(([v, t]) => { const o = el('option', '', t); o.value = v; s.appendChild(o); });
    s.value = value; s.addEventListener('change', () => onChange(s.value));
    return s;
  }

  function compute() { result = run(doc, { gap: +gapSel.value, repeats, types, each }); }

  /** A row per kind of overlap found, with one choice for all of them. */
  function drawKinds() {
    kindsBox.textContent = '';
    const row = (n, [name, why], select) => {
      const r = el('div', 'ov-kind');
      const t = el('div'); t.append(el('b', '', `${n.toLocaleString()} × ${name}`), el('span', '', why));
      r.append(t, select); kindsBox.appendChild(r);
    };
    if (result.repeats.length) {
      row(result.repeats.length, ['Repeated lines', 'Scrolling captions show each line again in the next subtitle.'],
        choice([['yes', 'Remove the repeats'], ['no', ACTIONS.keep]], repeats ? 'yes' : 'no', 'Repeated lines', (v) => { repeats = v === 'yes'; each = {}; update(true); }));
    }
    Object.keys(KINDS).forEach(k => {
      const some = result.findings.filter(f => f.type === k);
      if (!some.length) return;
      const allowed = [...new Set(some.flatMap(actionsFor))];
      const now = types[k] || defaultAction(k, doc.format);
      row(some.length, KINDS[k], choice(allowed.map(a => [a, ACTIONS[a]]), now, KINDS[k][0], (v) => {
        types[k] = v;
        some.forEach(f => delete each[f.key]); // one choice for the whole kind replaces single ones
        update(true);
      }));
    });
  }

  /** Two bars on one time scale: where the subtitles were, or where they are now. */
  function bars(items, from, to) {
    const box = el('div', 'ov-bars'); box.setAttribute('aria-hidden', 'true');
    const pc = (ms) => (Math.min(to, Math.max(from, ms)) - from) / (to - from) * 100;
    items.forEach(([s, e, cls]) => { const b = el('i', cls); b.style.left = `${pc(s)}%`; b.style.width = `${Math.max(1, pc(e) - pc(s))}%`; box.appendChild(b); });
    return box;
  }

  function line(time, text, cls = '') {
    const p = el('p', `ov-line ${cls}`.trim());
    const t = el('span', 'ov-time', `${formatTime(time[0])} → `); t.append(el('span', time[2] ? 'ov-new' : '', formatTime(time[1])));
    p.append(t, el('span', 'ov-text', text));
    return p;
  }

  function card(f) {
    const c = el('li', 'ov-item');
    const head = el('div', 'ov-head');
    const t = el('div'); t.append(el('b', '', `#${f.a.n} and #${f.next.n}${f.hits.length > 1 ? ` (+${f.hits.length - 1} more)` : ''}`), el('span', `ov-tag ${f.type}`, KINDS[f.type][0]), el('span', 'ov-by', f.type === 'runaway' ? `${sec(f.a.endMs - f.next.startMs)} too long` : `overlap ${sec(f.byMs)}`));
    head.append(t, choice(actionsFor(f).map(a => [a, ACTIONS[a]]), f.action, `What to do with subtitles ${f.a.n} and ${f.next.n}`, (v) => { each[f.key] = v; update(false); }));
    c.appendChild(head);

    const now = result.cues.filter(x => (x.from || [x.id]).some(id => id === f.a.id || id === f.next.id)).slice(0, 4);
    const from = f.a.startMs, to = Math.max(Math.min(f.a.endMs, f.next.endMs + 4000), f.next.endMs);
    const cols = el('div', 'ov-cols');
    const was = el('div'), is = el('div');
    was.append(el('span', 'mono-label', 'Before'), bars([[f.a.startMs, f.a.endMs, 'a'], [f.next.startMs, f.next.endMs, 'b']], from, to),
      line([f.a.startMs, f.a.endMs], words(f.a.text)), line([f.next.startMs, f.next.endMs], words(f.next.text)));
    is.append(el('span', 'mono-label', f.action === 'keep' ? 'After (not changed)' : 'After'),
      bars(now.map(x => [x.startMs, x.endMs, x.joined ? 'ab' : x.id === f.next.id ? 'b' : 'a']), from, to));
    now.forEach(x => {
      const old = x.id === f.a.id ? f.a : f.next;
      is.appendChild(line([x.startMs, x.endMs, x.endMs !== old.endMs || x.startMs !== old.startMs], words(x.text)));
    });
    cols.append(was, is); c.appendChild(cols);
    return c;
  }

  function drawList() {
    listBox.textContent = '';
    result.findings.slice(0, shown).forEach(f => listBox.appendChild(card(f)));
    listWrap.hidden = !result.findings.length;
    const rest = result.findings.length - shown;
    more.hidden = rest <= 0;
    more.textContent = `Show ${Math.min(STEP, rest)} more (${rest.toLocaleString()} left)`;
  }

  function drawSummary() {
    const fixed = result.findings.filter(f => f.action !== 'keep').length;
    const bits = [];
    if (repeats && result.repeats.length) bits.push(`${plural(result.repeats.length, 'repeated line')} removed`);
    if (fixed) bits.push(`${plural(fixed, 'overlap')} fixed`);
    if (result.left) bits.push(`${plural(result.left, 'overlap')} left as ${result.left === 1 ? 'it is' : 'they are'}`);
    summary.textContent = `${bits.join(', ') || 'Nothing changed'}. The file now has ${plural(result.cues.length, 'subtitle')}${result.cues.length !== before ? ` (it had ${before.toLocaleString()})` : ''}.`;
  }

  function update(all) {
    // Redrawing replaces the menu that was just used, so put the focus back for keyboard users.
    const name = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
    compute(); if (all) drawKinds(); drawList(); drawSummary(); tool.render();
    if (name) { const again = [...root.querySelectorAll('select')].find(s => s.getAttribute('aria-label') === name); if (again) again.focus({ preventScroll: true }); }
  }

  const tool = setupTool(root, {
    onLoad({ name, text }) {
      const opened = openDoc(text, name);
      if (!opened.cues.length) return false;
      if (opened.format === 'txt') {
        tool.showError('That is plain text without times, so there are no overlaps to fix. Choose the subtitle file instead: .srt, .vtt, .ass, .ssa or .sbv.');
        return false;
      }
      doc = opened; tool.from = doc.format; before = doc.cues.length;
      types = {}; each = {}; repeats = true; shown = STEP;
      compute();
      const found = result.findings.length, again = result.repeats.length, clean = !found && !again;
      tool.setInfo([['File', name], ['Format', NAMES[doc.format]], ['Subtitles', before.toLocaleString()], ['Overlaps', found.toLocaleString()]]);
      panel.classList.toggle('clean', clean);
      headline.textContent = clean ? 'No overlaps found. Every subtitle ends before the next one starts.'
        : [found && `${plural(found, 'overlap')} found`, again && `${plural(again, 'repeated line')} found`].filter(Boolean).join(', ');
      [kindsBox, gapRow, summary, jump].forEach(x => { x.hidden = clean; });
      // Nothing to fix and nothing sorted: there is no new file to offer.
      output.hidden = clean && !doc.moved;
      if (!clean) { drawKinds(); drawSummary(); }
      drawList();
      return true;
    },
    getCues: () => (result ? result.cues : []),
    getNotes: () => {
      const n = [];
      if (doc && doc.moved) n.push(`${plural(doc.moved, 'subtitle')} ${doc.moved === 1 ? 'was' : 'were'} out of order, so the file has been sorted by time.`);
      const tall = result ? result.cues.filter(c => c.joined && c.text.split('\n').length > 2).length : 0;
      if (tall) n.push(`${plural(tall, 'combined subtitle')} ${tall === 1 ? 'has' : 'have'} more than two lines. Check ${tall === 1 ? 'that it fits' : 'that they fit'} your video.`);
      return n;
    },
    problems: (cues) => {
      const bad = cues.filter(c => c.endMs <= c.startMs).length;
      return bad ? [`${plural(bad, 'subtitle')} end${bad === 1 ? 's' : ''} before ${bad === 1 ? 'it starts' : 'they start'}. This tool can't guess the right time, so correct ${bad === 1 ? 'it' : 'them'} in the full editor.`] : [];
    },
    write: (fmt, cues, options) => (doc && fmt === doc.format ? saveDoc(doc, cues, options) : null),
    outputSuffix: '-fixed',
  });

  gapSel.addEventListener('change', () => { if (doc) update(true); });
  q('example').addEventListener('click', () => {
    root.querySelector('[data-c="paste"]').value = EXAMPLE;
    root.querySelector('[data-c="paste-go"]').click();
  });
  more.addEventListener('click', () => { shown += STEP; drawList(); });
  root.querySelector('[data-c="download"]').addEventListener('click', () => {
    if (result) track('subtitle_fix_overlaps', { page: root.dataset.page || '', found: result.findings.length, repeats: result.repeats.length, left: result.left });
  });
}
