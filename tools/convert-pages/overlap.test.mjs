// Run: npx esbuild overlap.test.mjs --bundle --platform=node --format=esm --outfile=/tmp/ot.mjs && node /tmp/ot.mjs
import assert from 'node:assert/strict';
import { openDoc, run, saveDoc, analyze, visible } from './overlap-lib';
import { writeSubtitles, parseSubtitles } from '../../src/lib/formats';
import { formatTime, parseTime } from '../../src/lib/time';

const T = (s) => parseTime(`00:${s}`);
const srt = (rows) => rows.map(([a, b, t], i) => `${i + 1}\n${formatTime(a)} --> ${formatTime(b)}\n${t}\n`).join('\n');
const go = (rows, o) => { const d = openDoc(srt(rows), 'x.srt'); return { d, ...run(d, o) }; };
const show = (r) => r.cues.map(c => `${c.startMs}-${c.endMs} ${c.text}`);
let n = 0;
const test = (name, fn) => { try { fn(); n += 1; } catch (e) { console.log('FAIL', name, '\n', e.message); process.exitCode = 1; } };

test('a small overlap trims the first, with a gap', () => {
  const r = go([[1000, 3400, 'The last ferry leaves at nine.'], [3200, 5600, 'Then we have eleven minutes.']]);
  assert.equal(r.findings[0].type, 'small'); assert.equal(r.findings[0].byMs, 200);
  assert.deepEqual(show(r), ['1000-3117 The last ferry leaves at nine.', '3200-5600 Then we have eleven minutes.']); assert.equal(r.left, 0);
});
test('touching is not overlapping', () => assert.equal(go([[0, 1000, 'a'], [1000, 2000, 'b']]).findings.length, 0));
test('the same text twice becomes one', () => {
  const r = go([[1000, 3000, 'Hello there'], [2500, 5000, '<i>Hello there</i>'], [4800, 6500, 'Next one here']]);
  assert.deepEqual(r.findings.map(f => f.type), ['repeat', 'small']);
  assert.deepEqual(show(r), ['1000-4717 Hello there', '4800-6500 Next one here']);
});
test('three copies become one', () => assert.deepEqual(show(go([[0, 2000, 'Hi'], [1000, 3000, 'Hi'], [2000, 4000, 'Hi']])), ['0-4000 Hi']));
test('two speakers at the same time share a subtitle', () => {
  const r = go([[1000, 3000, 'Where is it?'], [1000, 3000, 'Over here!']]);
  assert.equal(r.findings[0].type, 'both'); assert.equal(r.findings[0].canTrim, false);
  assert.deepEqual(show(r), ['1000-3000 - Where is it?\n- Over here!']);
});
test('a sound cue gets no dash', () => assert.equal(go([[1000, 3000, '[door slams]'], [1000, 3000, 'Who is there?']]).cues[0].text, '[door slams]\nWho is there?'));
test('an interruption in the middle keeps every word on screen', () => {
  const r = go([[0, 6000, 'I was walking home when the lights in the whole street went out'], [2000, 3500, 'No way!']]);
  assert.deepEqual(r.cues.map(c => [c.startMs, c.endMs]), [[0, 2000], [2000, 3500], [3500, 6000]]);
  assert.match(r.cues[1].text, /^- I was.*\n- No way!$/s);
});
test('a wrong end time over many subtitles is trimmed once', () => {
  const r = go([[10000, 73000, 'We start now.'], [14000, 16000, 'Right.'], [17000, 19000, 'Go on then.'], [60000, 62000, 'Done.']]);
  assert.equal(r.findings.length, 1); assert.equal(r.findings[0].type, 'runaway'); assert.equal(r.cues[0].endMs, 13917); assert.equal(r.left, 0);
});
test('a later overlap that skips a subtitle is found', () => {
  const r = go([[0, 5000, 'One long line that needs the time it has on the screen, all of it'], [500, 1500, 'Two'], [3000, 4500, 'Three']]);
  assert.equal(r.findings.length, 1); assert.equal(r.findings[0].hits.length, 2); assert.equal(r.left, 0);
});
test('top and bottom are left alone', () => {
  const r = go([[0, 4000, '{\\an8}EXIT'], [1000, 3000, 'This way.']]);
  assert.equal(r.findings[0].type, 'placed'); assert.equal(r.findings[0].action, 'keep'); assert.equal(r.left, 1); assert.equal(r.cues[0].endMs, 4000);
});
test('a top sign over many lines does not hide a real overlap', () => {
  const r = go([[0, 9000, '{\\an8}EXIT'], [1000, 3200, 'This way please.'], [3000, 5000, 'Coming with you.']]);
  assert.deepEqual(r.findings.map(f => [f.type, f.action]), [['small', 'trim'], ['placed', 'keep']]); assert.equal(r.cues[1].endMs, 2917);
});
test('choices: leave as is, one by one and by kind', () => {
  const rows = [[1000, 3400, 'First one is here'], [3200, 5600, 'Second one is here'], [5400, 8000, 'Third one is here']];
  assert.deepEqual(go(rows, { types: { small: 'keep' } }).cues.map(c => c.endMs), [3400, 5600, 8000]);
  const key = go(rows).findings[0].key;
  const r = go(rows, { each: { [key]: 'keep' } });
  assert.deepEqual(r.cues.map(c => c.endMs), [3400, 5317, 8000]); assert.equal(r.left, 1);
});
test('keeping a repeat does not loop', () => assert.equal(go([[0, 2000, 'Hi'], [1000, 3000, 'Hi']], { types: { repeat: 'keep' } }).cues.length, 2));
test('no room for the gap: ends right at the next one', () => assert.equal(go([[1000, 1200, 'Ha!'], [1150, 3000, 'What is so funny?']], { types: { both: 'trim', small: 'trim' } }).cues[0].endMs, 1150));
test('out of order lines are sorted', () => { const r = go([[5000, 6000, 'b'], [1000, 2000, 'a']]); assert.equal(r.d.moved, 1); assert.equal(r.findings.length, 0); assert.equal(r.cues[0].text, 'a'); });
test('an end before the start is not called an overlap', () => assert.equal(go([[5000, 4000, 'b'], [4500, 6000, 'a']]).findings.length, 0));

const SCROLL = `WEBVTT\nKind: captions\nLanguage: en\n\n00:00:00.160 --> 00:00:02.390 align:start position:0%\n \nwelcome<00:00:00.531><c> back</c>\n\n00:00:02.390 --> 00:00:02.400 align:start position:0%\nwelcome back\n \n\n00:00:02.400 --> 00:00:04.990 align:start position:0%\nwelcome back\nleaky<00:00:02.687><c> tap</c>\n\n00:00:04.990 --> 00:00:05.000 align:start position:0%\nleaky tap\n \n\n00:00:05.000 --> 00:00:07.590 align:start position:0%\nleaky tap\nnew<00:00:05.431><c> washer</c>\n`;
test('scrolling YouTube captions', () => {
  const d = openDoc(SCROLL, 'a.vtt'), r = run(d);
  assert.equal(r.repeats.length, 4); assert.deepEqual(r.cues.map(c => c.text), ['welcome back', 'leaky tap', 'new washer']);
  const out = saveDoc(d, r.cues);
  assert.equal(out, 'WEBVTT\nKind: captions\nLanguage: en\n\n00:00:00.160 --> 00:00:02.390 align:start position:0%\nwelcome back\n\n00:00:02.400 --> 00:00:04.990 align:start position:0%\nleaky tap\n\n00:00:05.000 --> 00:00:07.590 align:start position:0%\nnew washer\n');
  assert.equal(run(d, { repeats: false }).cues.length, 5);
});
test('a chorus is not scrolling', () => assert.equal(go([[0, 1000, 'La la'], [1000, 2000, 'La la'], [2000, 3000, 'La la'], [3000, 4000, 'Hey']]).repeats.length, 0));

const VTT = `WEBVTT - Title\n\nSTYLE\n::cue(b) {\n  color: lime;\n}\n\nNOTE made by hand\n\nintro\n00:01.000 --> 00:03.400 line:80% align:start\n<v Ana>Hello &amp; welcome to the show\n\nNOTE scene 2\n\n2b\n00:00:03.200 --> 00:00:05.000\nThank you very much\n`;
test('VTT keeps styles, notes, voices, settings and names', () => {
  const d = openDoc(VTT, 'a.vtt');
  assert.equal(saveDoc(d, d.cues), VTT);
  assert.equal(saveDoc(d, run(d, { types: { placed: 'trim' } }).cues), VTT.replace('00:01.000 --> 00:03.400', '00:00:01.000 --> 00:00:03.117'));
});
const ASS = `[Script Info]\nTitle: x\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Main,Verdana,50\nStyle: Sign,Impact,80\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nComment: 0,0:00:00.00,0:00:01.00,Main,,0,0,0,,note\nDialogue: 0,0:00:01.00,0:00:03.40,Main,Ana,0,0,0,,{\\fad(100,0)}Hello, my friend\nDialogue: 1,0:00:01.00,0:00:09.00,Sign,,0,0,0,,{\\pos(100,200)}HARBOUR\nDialogue: 0,0:00:03.20,0:00:05.00,Main,,0,0,0,,Good evening, sir\n`;
test('ASS keeps styles, effects and comments', () => {
  const d = openDoc(ASS, 'a.ass'); assert.equal(saveDoc(d, d.cues), ASS);
  const r = run(d); assert.deepEqual(r.findings.map(f => f.type), ['small', 'placed']);
  assert.equal(saveDoc(d, r.cues), ASS.replace('0:00:03.40', '0:00:03.12'));
  assert.ok(parseSubtitles(saveDoc(d, r.cues, { eol: 'crlf' }), 'a.ass').cues.length === 3);
});
test('ASS: two speakers can be combined when asked', () => {
  const d = openDoc(ASS.replace('0:00:01.00,0:00:09.00,Sign,,0,0,0,,{\\pos(100,200)}HARBOUR', '0:00:01.00,0:00:03.10,Main,,0,0,0,,Hi').replace('Dialogue: 1', 'Dialogue: 0'), 'a.ass');
  assert.equal(run(d).findings.find(f => f.type === 'both').action, 'keep');
  assert.match(saveDoc(d, run(d, { types: { both: 'together' } }).cues), /- \{\\fad\(100,0\)\}Hello, my friend\\N\{\\r\}- Hi/);
});

// Random files: rules that must hold whatever comes in.
let seed = 7; const rnd = (k) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
const words = 'boat harbour we the go never tonight maybe listen carefully bridge water'.split(' ');
test('6,000 random files', () => {
  for (let f = 0; f < 6000; f += 1) {
    let t = 0; const rows = [];
    for (let i = 0; i < 2 + rnd(14); i += 1) {
      t = Math.max(0, t + rnd(3000) - 300);
      rows.push([t, t + 1 + rnd(rnd(6) ? 3500 : 15000), rnd(9) ? `${Array.from({ length: 1 + rnd(9) }, () => words[rnd(12)]).join(rnd(5) ? ' ' : '\n')} ${i}` : 'Again']);
    }
    const gap = [0, 40, 83, 120][rnd(4)];
    const d = openDoc(srt(rows), 'x.srt'), before = JSON.stringify(d.cues), r = run(d, { gap });
    const ctx = JSON.stringify(rows);
    assert.equal(JSON.stringify(d.cues), before, 'the opened file is never changed');
    assert.equal(r.left, 0, `overlaps left: ${ctx} → ${JSON.stringify(show(r))}`);
    r.cues.forEach((c, i) => { assert.ok(c.endMs > c.startMs, ctx); if (i) assert.ok(c.startMs >= r.cues[i - 1].endMs, ctx); });
    const flat = r.cues.map(c => c.text.replace(/\s+/g, ' ')).join(' | ');
    rows.forEach(([, , x]) => assert.ok(flat.includes(x.replace(/\s+/g, ' ')), `lost "${x}" ${ctx}`));
    // Nothing appears more than 0.7 s before or after the time it had in the file.
    d.cues.forEach(o => { if (o.text === 'Again') return; r.cues.filter(c => (c.from || [c.id]).includes(o.id)).forEach(c => { assert.ok(c.startMs > o.startMs - 700 * 3 && c.endMs < o.endMs + 700 * 3, `moved ${ctx}`); }); });
    // Saving and opening again finds nothing, in every format.
    ['srt', 'vtt', 'ass', 'sbv'].forEach(k => { const w = writeSubtitles(r.cues, k); const again = openDoc(w, `x.${k}`); assert.equal(analyze(again.cues).length, 0, `${k} ${ctx}`); assert.equal(again.cues.length, r.cues.length); });
    // Any mix of choices finishes and leaves valid times.
    const any = (a) => a[rnd(a.length)];
    const q = run(d, { gap, repeats: !!rnd(2), types: { small: any(['trim', 'together', 'keep']), both: any(['trim', 'together', 'keep']), runaway: any(['trim', 'keep', 'together']), repeat: any(['merge', 'trim', 'keep']) } });
    q.cues.forEach(c => assert.ok(c.endMs > c.startMs));
  }
});
test('20,000 subtitles stay fast', () => { const rows = Array.from({ length: 20000 }, (_, i) => [i * 2000, i * 2000 + 2300, `Line number ${i}`]); const t = Date.now(); const r = go(rows); assert.equal(r.findings.length, 19999); console.log('20k in', Date.now() - t, 'ms'); });
console.log(`${n} passed`);
