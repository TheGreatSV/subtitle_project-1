/**
 * detect.js: text-encoding detection for subtitle files.
 * suggest(bytes) ranks every supported encoding by how readable the result is;
 * repairDoubleEncoding() undoes UTF-8 that was read as Windows-1252 ("Ã©" → "é").
 */

export const ENCODINGS = [
  ['Unicode', [['utf-8', 'UTF-8'], ['utf-16le', 'UTF-16 LE'], ['utf-16be', 'UTF-16 BE']]],
  ['Western European', [['windows-1252', 'Windows-1252'], ['iso-8859-15', 'ISO-8859-15 (Latin-9)']]],
  ['Central European', [['windows-1250', 'Windows-1250'], ['iso-8859-2', 'ISO-8859-2']]],
  ['Cyrillic (Russian, Ukrainian, Bulgarian, Serbian)', [['windows-1251', 'Windows-1251'], ['koi8-r', 'KOI8-R'], ['koi8-u', 'KOI8-U'], ['ibm866', 'DOS 866']]],
  ['Greek', [['windows-1253', 'Windows-1253'], ['iso-8859-7', 'ISO-8859-7']]],
  ['Turkish', [['windows-1254', 'Windows-1254'], ['iso-8859-9', 'ISO-8859-9']]],
  ['Hebrew', [['windows-1255', 'Windows-1255']]],
  ['Arabic and Persian', [['windows-1256', 'Windows-1256'], ['iso-8859-6', 'ISO-8859-6']]],
  ['Baltic', [['windows-1257', 'Windows-1257']]],
  ['Vietnamese', [['windows-1258', 'Windows-1258']]],
  ['Thai', [['windows-874', 'Windows-874 (TIS-620)']]],
  ['Chinese (Simplified)', [['gb18030', 'GB18030 / GBK']]],
  ['Chinese (Traditional)', [['big5', 'Big5']]],
  ['Japanese', [['shift_jis', 'Shift_JIS'], ['euc-jp', 'EUC-JP']]],
  ['Korean', [['euc-kr', 'EUC-KR']]],
];
export const LABEL = Object.fromEntries(ENCODINGS.flatMap(([g, l]) => l.map(([k, n]) => [k, `${n} · ${g}`])));
export const GROUP = Object.fromEntries(ENCODINGS.flatMap(([g, l]) => l.map(([k]) => [k, g])));

export function decode(bytes, enc) {
  let b = bytes;
  if (enc === 'utf-8' && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) b = b.subarray(3);
  if ((enc === 'utf-16le' && b[0] === 0xFF && b[1] === 0xFE) || (enc === 'utf-16be' && b[0] === 0xFE && b[1] === 0xFF)) b = b.subarray(2);
  return new TextDecoder(enc).decode(b).normalize('NFC'); // Windows-1258 (Vietnamese) uses combining accents
}

/** Which script a character belongs to (for the plausibility score). */
function script(ch) {
  const c = ch.codePointAt(0);
  if (c < 0x80) return /[A-Za-z]/.test(ch) ? 'ascii' : null;
  // Latin-1 punctuation and signs (¿ ¡ « » ° · ª º × ÷ …) are punctuation, not a script.
  if ((c >= 0xA0 && c <= 0xBF) || c === 0xD7 || c === 0xF7) return null;
  if ((c >= 0x300 && c <= 0x36F) || c === 0x200C || c === 0x200D) return null; // combining marks, joiners
  if ((c >= 0x3000 && c <= 0x303F) || (c >= 0xFF00 && c <= 0xFF20) || (c >= 0xFF3B && c <= 0xFF40) || (c >= 0xFF5B && c <= 0xFF65)) return null; // CJK punctuation
  if (c >= 0xC0 && c <= 0x24F && c !== 0xD7 && c !== 0xF7) return 'latin';
  if (c >= 0x1E00 && c <= 0x1EFF) return 'latin';
  if (c >= 0x370 && c <= 0x3FF) return 'greek';
  if (c >= 0x400 && c <= 0x52F) return 'cyrillic';
  if (c >= 0x590 && c <= 0x5FF) return 'hebrew';
  if ((c >= 0x600 && c <= 0x6FF) || (c >= 0xFB50 && c <= 0xFEFF)) return 'arabic';
  if (c >= 0xE00 && c <= 0xE7F) return 'thai';
  if (c >= 0x3040 && c <= 0x30FF) return 'kana';
  if ((c >= 0x4E00 && c <= 0x9FFF) || (c >= 0x3400 && c <= 0x4DBF)) return 'cjk';
  if (c >= 0xAC00 && c <= 0xD7AF) return 'hangul';
  if (c >= 0xD00 && c <= 0xD7F) return 'malayalam';
  if (c >= 0x900 && c <= 0xDFF) return 'indic';
  return 'other';
}

/** The most frequent letters of each script. Real text uses them a lot; text
 *  decoded with the wrong code page hits them only by chance. */
const COMMON = {
  cyrillic: 'оеаинтсрвл',
  greek: 'αοετινσρκπάέίό',
  hebrew: 'יוהלאמבנ',
  arabic: 'الينمورته',
  thai: 'าเนรกอมงยด่้',
  cjk: '的一是不了人我在有他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实日者意无力它与长把机十民第公此已工使情明性知全三又关点正业外将两高间由问很最重并物手应向头文体相见被利什二等产或新己制身果加月话合回特代内信表化老给世位次度门任常先海通教儿原东声提立及比员解水名真论处走义各入几口认条平气题活更别打女变四神总何电数安少报才结反受目太量再感建务做接必场件计管期市直德资命山金指许统区保至队形社便空决治展马科司五基眼书非则听白却界达光放强即像难且权思王象完设式色路记南品住告类求据程北边死张该交规万取拉格望觉术领共确传师观清今切院让识候带导争运笑飞风步改收根干造言联持组每济车亲极林服快办议往元英士证近失转夫令准布始怎呢存未远叫台单影具字爱击流备连调深商算质团集百需价花华城石级整府离况请技际约示复病息究线似官火断精满支视消越器容照须九增研写称八功吗包片史委乎查轻易早曾除农找装广显吧阿李标谈吃图念六引历首医局突专费号尽另周较注语仅考落青随选列武红响虽推势参希古众构房半节土投某案黑维划致陈律足态护七兴派孩验责营星够章音跟志底站严巴例防族供效续施留讲型料终答紧黄绝奇察母京段依批群项故按河米围江织害斗双境客纪采举杀攻父苏密低朝友诉止细愿千值仍男钱破网热助倒育属坐帝限船脸职速刻乐否刚威毛状率甚独球般普怕弹校苦创假久错承印晚兰试股拿脑预谁益阳若哪微尼继送急血惊伤素药适波夜省初喜卫源食险待述陆习置居劳财环排福纳欢雷警获模充负云停木游龙树疑层冷洲冲射略范竟句室异激汉村哈策演简卡罪判担州静退既衣您宗积余痛检差富灵协角占配征修皮挥胜降阶审沉坚善妈刘读啊超免压银买皇养伊怀执副乱抗犯追帮宣佛岁航优怪香著田铁控税左右份穿艺背阵草脚概恶块顿敢守酒岛托央户烈洋哥索胡款靠评版宝座释景顾弟登货互付伯慢欧换闻危忙核暗姐介坏讨丽良序升监临亮露永呼味野架域沙掉括舰鱼杂误湖钟奔們麼樣這個來為說時會對經過發後裡長開問題當還機關讓頭見實學點東車邊間嗎們嗯謝麼樣邊聽覺誰歡氣應總從現兒沒動進種實業點認條報與結際樂體變親記親電話'
    + '日本人時間私彼女今何事見行出来言思分自上下中大小前後気手生方年度会社',
  kana: 'のにはをたがでてとしすっるいう',
  hangul: '이다는의에가을하고지기서리사요',
};
const COMMON_SET = Object.fromEntries(Object.entries(COMMON).map(([k, v]) => [k, new Set(v)]));
// Latin letters that are rare in real text but common in mis-decoded text.
// (À È Ì Ò Ù Æ Ø Å ß are everyday letters in French, Italian, German and the Nordic
// languages, so they don't count against an encoding.)
const RARE_LATIN = new Set('ÐÞÝðþýŕĺľďťŔĹĽĎŤ'.split(''));

/** Mojibake markers: UTF-8 bytes read as Windows-1252/Latin-1. */
const MOJIBAKE = /Ã[\u0080-¿]|Â[ -¿]|â€[\u0080-¿‘-›™œ]|Ã©|Ã¨|Ã¶|Ã¼/g;

/**
 * How readable is this decoded text? Higher is better. Rewards words written
 * in one script whose letters are that script's common ones; punishes
 * replacement and control characters, words mixing scripts, rare Latin
 * letters and runs of accented letters (classic mojibake).
 */
export function score(raw) {
  const sample = raw.slice(0, 20000).normalize('NFC');
  let s = 0;
  s -= (sample.match(/�/g) || []).length * 8;
  s -= (sample.match(/[\u0080-\u009F]/g) || []).length * 6;
  s -= (sample.match(MOJIBAKE) || []).length * 4;
  const hits = {}, totals = {};
  const words = sample.match(/[^\s\d.,:;!?'"()[\]<>{}\\/\-–—_=+*&%$#@|~`^]+/g) || [];
  for (const w of words) {
    const scripts = new Set();
    let nonAscii = 0, latinExt = 0, rare = 0, upperAfterLower = 0, prevLower = false, len = 0;
    for (const ch of w) {
      const sc = script(ch);
      if (!sc) continue;
      len += 1;
      if (sc !== 'ascii') nonAscii += 1;
      if (sc === 'latin') { latinExt += 1; if (RARE_LATIN.has(ch)) rare += 1; }
      scripts.add(sc === 'ascii' ? 'latin' : (sc === 'kana' ? 'cjk' : sc));
      if (COMMON_SET[sc]) { totals[sc] = (totals[sc] || 0) + 1; if (COMMON_SET[sc].has(ch.toLowerCase())) hits[sc] = (hits[sc] || 0) + 1; }
      const lower = ch !== ch.toUpperCase();
      if (!lower && ch !== ch.toLowerCase() && prevLower) upperAfterLower += 1;
      prevLower = lower;
    }
    // A Latin-1 sign between two letters ("Za¿ó³æ") is a wrong code page; real punctuation
    // like ¿ ¡ « » sits at the edge of a word.
    if (/\p{L}[\u00A0-\u00BF\u00D7\u00F7]+\p{L}/u.test(w)) { s -= 2; continue; }
    if (!nonAscii) continue; // plain ASCII words say nothing about the encoding
    if (scripts.has('other')) { s -= 2; continue; }
    if (scripts.size > 1) { s -= 3; continue; }
    if (rare) { s -= 2 * rare; continue; }
    if (latinExt >= 3 && latinExt / len > 0.5) { s -= 2; continue; }
    if (upperAfterLower) { s -= 1; continue; }
    s += 1;
  }
  // Letter-frequency check per script: +up to 12 points per 10 letters when the
  // common letters dominate, negative when they don't.
  for (const sc of Object.keys(totals)) {
    const ratio = (hits[sc] || 0) / totals[sc];
    const expect = sc === 'cjk' ? 0.45 : sc === 'hangul' || sc === 'kana' ? 0.3 : 0.42;
    s += Math.round(totals[sc] * (ratio - expect) * 1.2);
  }
  if (totals.kana) s += Math.round(totals.kana * 0.3); // kana only appear in real Japanese
  return s;
}

// When scores tie, prefer the more widely used encoding.
const PRIORITY = ['utf-8', 'utf-16le', 'utf-16be', 'windows-1252', 'windows-1251', 'windows-1250', 'gb18030', 'shift_jis', 'big5', 'euc-kr', 'windows-1256', 'windows-1253', 'windows-1254', 'windows-1255', 'windows-1257', 'windows-1258', 'windows-874', 'koi8-r', 'koi8-u', 'euc-jp', 'iso-8859-15', 'iso-8859-2', 'iso-8859-7', 'iso-8859-9', 'iso-8859-6', 'ibm866'];
const rank = (e) => { const i = PRIORITY.indexOf(e); return i < 0 ? 99 : i; };

/** Try every encoding on the bytes; return the best few, best first. */
export function suggest(bytes) {
  const out = [];
  for (const [, list] of ENCODINGS) {
    for (const [enc] of list) {
      if (enc.startsWith('utf-16') && !(bytes.length % 2 === 0 && (bytes[0] === 0 || bytes[1] === 0 || (bytes[0] === 0xFF && bytes[1] === 0xFE) || (bytes[0] === 0xFE && bytes[1] === 0xFF)))) continue;
      let text;
      try {
        if (enc === 'utf-8') text = new TextDecoder('utf-8', { fatal: true }).decode(bytes[0] === 0xEF && bytes[1] === 0xBB ? bytes.subarray(3) : bytes);
        else text = decode(bytes, enc);
      } catch { continue; }
      if (!/-->|Dialogue:|\d:\d{2}:\d{2}/.test(text.slice(0, 4000))) continue;
      let sc = score(text);
      // Text with accents or other scripts that is *valid* UTF-8 is almost certainly UTF-8:
      // legacy-encoded text practically never forms valid UTF-8 sequences by chance.
      if (enc === 'utf-8' && /[^\x00-\x7F]/.test(text)) sc += 10000;
      out.push({ enc, score: sc });
    }
  }
  out.sort((a, b) => b.score - a.score || rank(a.enc) - rank(b.enc));
  // Same text from several encodings (plain ASCII) — keep the first of each score/group.
  const seen = new Set();
  return out.filter(o => { const k = `${o.score}|${GROUP[o.enc]}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// Windows-1252 byte for each character, to undo "UTF-8 read as Windows-1252".
const CP1252 = (() => {
  const m = new Map();
  const dec = new TextDecoder('windows-1252');
  for (let i = 0; i < 256; i += 1) m.set(dec.decode(new Uint8Array([i])), i);
  return m;
})();

/** "CafÃ© â€” naÃ¯ve" → "Café — naïve". Returns null when the text isn't double-encoded. */
export function repairDoubleEncoding(text) {
  const before = (text.match(MOJIBAKE) || []).length;
  if (!before) return null;
  // Repair each run of Latin-1-range characters separately so real non-Latin text is untouched.
  let changed = 0;
  // "à" is C3 A0 in UTF-8; A0 shows as a no-break space, which copy/paste often turns
  // into a normal space ("dÃ©jÃ  vu"). Put it back so the run can be decoded.
  const prepared = text.replace(/([ÃÂ]) (?=[ \r\n]|$)/g, '$1\u00A0');
  const fixed = prepared.replace(/[\u0080-ÿŒœŠšŸŽžƒˆ˜–—‘-„†-•…‰‹›€™]{2,}/g, (run) => {
    const chars = [...run];
    const bytes = chars.map(ch => CP1252.get(ch));
    let out = '';
    for (let i = 0; i < chars.length;) {
      const b = bytes[i];
      const len = b >= 0xC2 && b <= 0xDF ? 2 : b >= 0xE0 && b <= 0xEF ? 3 : b >= 0xF0 && b <= 0xF4 ? 4 : 0;
      const seq = len ? bytes.slice(i, i + len) : null;
      // Decode a complete UTF-8 sequence; anything else is kept exactly as it was.
      if (seq && seq.length === len && seq.every((x, k) => x !== undefined && (k === 0 || (x & 0xC0) === 0x80))) {
        try {
          out += new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(seq));
          changed += 1; i += len; continue;
        } catch { /* overlong or surrogate: keep as is */ }
      }
      out += chars[i]; i += 1;
    }
    return out;
  });
  const after = (fixed.match(MOJIBAKE) || []).length;
  return changed && after < before ? fixed : null;
}


/** Best encoding for these bytes, or null when nothing decodes to subtitles. */
export function bestEncoding(bytes) {
  const s = suggest(bytes);
  return s.length ? s[0].enc : null;
}
