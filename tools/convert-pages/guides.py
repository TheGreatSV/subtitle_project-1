"""Generates the long-form guides under /guides/ for srtcreator.com.

Each guide is a dict: slug, title, desc, h1, lede, kind, minutes, toc [(id, label)], body (HTML), faq [(q, a)], related [slugs/paths].
Output: ./out/guides/<slug>.html  (same look as the hand-written guides)
"""
import html, json, os, re

SITE = "https://www.srtcreator.com"
EDITOR = "https://creator.srtcreator.com"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "guides")
STYLE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "guide_style.css"), encoding="utf-8").read()
PUBLISHED = "2026-12-08"
E = html.escape

GUIDES = []
def guide(**kw): GUIDES.append(kw)

# Shared diagram: constant offset vs drift ------------------------------------------
def sync_svg():
    def row(y, label, offs, color, note, ncolor):
        dots = "".join(f'<rect x="{x:.0f}" y="{y}" width="40" height="16" rx="3" fill="{color}"/>' for x in offs)
        return (f'<text x="16" y="{y+12}" font-size="12" fill="#55585E" font-family="Segoe UI, Arial">{label}</text>{dots}'
                f'<text x="540" y="{y+12}" font-size="12" fill="{ncolor}" font-family="Segoe UI, Arial">{note}</text>')
    speech = [110, 190, 270, 350, 430]
    return f'''<svg viewBox="0 0 800 240" role="img" aria-labelledby="syncsvg-t">
<title id="syncsvg-t">Constant offset compared with gradual drift</title>
<line x1="110" y1="206" x2="512" y2="206" stroke="#DEDCD5"/>
<text x="110" y="226" font-size="11" fill="#55585E" font-family="Segoe UI, Arial">start of video</text>
<text x="512" y="226" font-size="11" fill="#55585E" text-anchor="end" font-family="Segoe UI, Arial">end →</text>
{row(24, "Speech", speech, "#1B1C1E", "when each line is spoken", "#55585E")}
{row(74, "In sync", speech, "#2F6B3F", "subtitles match the speech", "#2F6B3F")}
{row(124, "Offset", [x + 24 for x in speech], "#A86A00", "same delay everywhere: one shift fixes it", "#A86A00")}
{row(174, "Drift", [110 + (x - 110) * 1.12 for x in speech], "#a1281e", "gap grows over time: needs a stretch", "#a1281e")}
</svg>'''

# 1 ── How to sync subtitles ─────────────────────────────────────────────────────────
guide(
    slug="how-to-sync-subtitles", kind="Troubleshooting", minutes=9,
    title="How to Fix Out-of-Sync Subtitles (Offset vs. Drift) — SRT Creator",
    desc="Subtitles too early, too late, or drifting further out of sync as the video plays? Learn to tell an offset from a drift, measure it, and fix the file for good.",
    h1="How to fix subtitles that are out of sync",
    lede="Out-of-sync subtitles come in two kinds, and each needs a different fix. Here's how to tell which one you have, measure it in under a minute, and correct the file so it plays in sync in every player.",
    toc=[("two-kinds", "Offset or drift?"), ("measure", "Measure the error"), ("offset", "Fix an offset"), ("drift", "Fix a drift"),
         ("player", "Player-only fixes"), ("check", "Check the result"), ("faq", "FAQ")],
    body=f"""
<section id="two-kinds">
<h2>First: is it an offset or a drift?</h2>
<p>Before changing anything, play the video at three points: near the start, in the middle and near the end. At each point, note whether the subtitles come early or late, and by roughly how much. The pattern tells you which problem you have.</p>
<figure>{sync_svg()}<figcaption>An offset is the same delay everywhere. A drift starts small (or at zero) and grows as the video plays.</figcaption></figure>
<ul>
<li><strong>Offset:</strong> the subtitles are early or late by the <em>same</em> amount everywhere, say 2 seconds at the start and 2 seconds at the end. This usually happens when the video has a different intro, a studio logo, or a few seconds trimmed from the start compared with the version the subtitles were made for.</li>
<li><strong>Drift:</strong> the subtitles are close at the start but get further out as the video plays, for example fine at 1 minute, half a second late at 30 minutes and two seconds late at an hour. This almost always means the subtitles were timed for a different frame rate. A video that slowly goes out of sync over a long film is the classic sign.</li>
<li><strong>Jump:</strong> the subtitles are perfect until one point, then suddenly off by a fixed amount from there on. Your copy has a scene, recap or ad break that the subtitle file doesn't (or the other way round). This is an offset that only applies to part of the file.</li>
</ul>
</section>

<section id="measure">
<h2>Measure the error</h2>
<p>Pick a line of dialogue that's easy to hear and starts cleanly, ideally after a short silence. Then:</p>
<ol>
<li>Pause the video the moment the person starts speaking and write down the time, for example <code>00:05:12.0</code>.</li>
<li>Find that line in the subtitle file (or keep playing until it appears) and note its start time, for example <code>00:05:14.5</code>.</li>
<li>Subtract: subtitle time minus speech time. Here 14.5 − 12.0 = <strong>+2.5 seconds</strong>, so the subtitles are 2.5 seconds late and need to move 2.5 seconds <em>earlier</em>.</li>
</ol>
<p>A positive result means the subtitles are late; a negative one means they're early. Repeat with a line near the end of the video. If both measurements agree to within about a tenth of a second, it's an offset. If the second one is clearly bigger, it's a drift.</p>
<div class="callout"><div class="k">Tip</div><p>Measure against the start of speech, not the end. People trail off, and the end of a subtitle is often deliberately held a little longer so it can be read.</p></div>
</section>

<section id="offset">
<h2>Fix an offset: shift every subtitle</h2>
<p>An offset is fixed by adding or subtracting the same amount from every start and end time. In an SRT file, a 2.5-second shift earlier turns</p>
<div class="code-block">12<br><span class="tc">00:05:14,500 --&gt; 00:05:17,200</span><br>We should go before it gets dark.</div>
<p>into</p>
<div class="code-block">12<br><span class="ok">00:05:12,000 --&gt; 00:05:14,700</span><br>We should go before it gets dark.</div>
<p>Doing that by hand for hundreds of lines is slow and error-prone, so use a tool. The free <a href="/tools/shift-subtitles/">Shift subtitles</a> tool does it in your browser: enter the amount and pick <strong>Earlier</strong> or <strong>Later</strong>. It works on SRT, VTT, ASS and SBV files and keeps the file's format.</p>
<p>Two shortcuts help:</p>
<ul>
<li><strong>Set the first subtitle's time.</strong> If you know when the first line is spoken, enter that time and the tool works out the shift for you.</li>
<li><strong>Shift only from a point onward.</strong> For a jump, tick <strong>Only move subtitles from … onward</strong> and enter the time where the subtitles go wrong. Everything before it stays as it is.</li>
</ul>
<p>If a shift pushes the first subtitles before 0:00, they have to be trimmed or removed, because a subtitle can't start before the video does. That's normally just an opening credit or a sound cue, but check what was lost.</p>
<div class="inline-cta"><p><strong>Shift a whole file in seconds.</strong> Free, works in your browser, nothing is uploaded.</p><a href="/tools/shift-subtitles/" class="btn">Shift subtitles →</a></div>
</section>

<section id="drift">
<h2>Fix a drift: stretch the timing</h2>
<p>A drift can't be fixed with a shift: if you line up the start, the end is still out, and the other way round. The timing has to be <em>stretched</em> (or squeezed) as well as moved. There are two ways to do it.</p>
<h3>If you know the frame rates: convert the frame rate</h3>
<p>Most drifts come from a frame-rate mismatch, for example subtitles made for a 23.976 fps release played with a 25 fps European TV version. The 25 fps version runs about 4% faster, so by the end of a 90-minute film the subtitles are more than three and a half minutes late. Frame-rate conversion multiplies every time by the ratio of the two rates. Our guide to <a href="/guides/subtitle-frame-rate-drift.html">subtitle frame rates</a> explains which pair of rates to pick from the size of the drift.</p>
<h3>If you don't: two-point sync</h3>
<p>Two-point sync needs only two measurements. Pick one line near the start and one near the end. For each, note when the subtitle currently appears and when it should appear. Those two pairs define a straight line, and every subtitle in between is moved along it. This fixes any combination of offset and steady drift, whatever caused it.</p>
<p>For example, if line 3 appears at 0:00:41.0 but is spoken at 0:00:40.0, and line 812 appears at 1:31:20.0 but is spoken at 1:27:35.0, two-point sync both shifts and squeezes the timing so both lines (and everything between them) land where they should.</p>
<p>The <a href="{EDITOR}">SRT Creator editor</a> has both tools, <strong>Frame rate</strong> and <strong>Two-point sync</strong>, and shows a preview of every changed line before you apply it.</p>
</section>

<section id="player">
<h2>Player-only fixes (and why they're temporary)</h2>
<p>Most players can delay subtitles while you watch. In VLC, press <strong>H</strong> to delay the subtitles by 50 ms and <strong>G</strong> to make them appear 50 ms sooner; MPC-HC and mpv have similar shortcuts. That's handy for finding the right amount, but the setting is lost when you close the video, and it doesn't help on a TV, a phone or a website. Once you know the amount, fix the file itself so it's right everywhere.</p>
<p>A player delay also can't fix a drift: it moves everything by the same amount, so it only ever lines up one part of the video at a time.</p>
</section>

<section id="check">
<h2>Check the result</h2>
<ol>
<li>Play the start, middle and end again. All three should now be within a frame or two of the speech.</li>
<li>Look for subtitles that now overlap the next one, or flash past too quickly. Stretching and trimming can create them. The <a href="/guides/fix-srt-overlap.html">overlap guide</a> covers how to fix them.</li>
<li>Keep the original file until you've watched a few scenes. Save the fixed copy under a new name, such as <code>movie.synced.srt</code>.</li>
</ol>
</section>
""",
    faq=[
        ("Why are my subtitles out of sync when they worked before?", "The subtitle file hasn't changed, but the video probably has: a different release, a re-encode, or a copy with a different intro or frame rate. Subtitles are tied to one specific version of a video."),
        ("Can I fix subtitles that are only out of sync in one part?", "Yes. That's usually a scene or ad break that one version has and the other doesn't. Shift only from that point onward, and leave the earlier subtitles as they are."),
        ("How accurate does the sync need to be?", "Viewers notice subtitles that are more than about a quarter of a second early or late. Aim for within a tenth of a second at the start of each line."),
        ("Does fixing the timing change the subtitle text?", "No. Shifting, frame-rate conversion and two-point sync only change the start and end times. The text, line breaks and formatting stay exactly as they were."),
    ],
    related=["/tools/shift-subtitles/", "subtitle-frame-rate-drift", "fix-srt-overlap"],
)

# 2 ── SRT vs VTT vs ASS ─────────────────────────────────────────────────────────────
guide(
    slug="srt-vs-vtt-vs-ass", kind="Formats", minutes=8,
    title="SRT vs VTT vs ASS vs SBV: Which Subtitle Format Should You Use? — SRT Creator",
    desc="A clear comparison of SRT, WebVTT, ASS/SSA and SBV subtitle formats: what each looks like, what it supports, which players and sites accept it, and when to convert.",
    h1="SRT vs VTT vs ASS: which subtitle format should you use?",
    lede="Subtitle formats all store the same basic thing, text with a start and end time, but they differ in styling, positioning and where they're accepted. Here's what each one is for, and how to pick.",
    toc=[("short", "The short answer"), ("srt", "SRT"), ("vtt", "WebVTT"), ("ass", "ASS / SSA"), ("sbv", "SBV"), ("compare", "Side by side"), ("convert", "Converting safely"), ("faq", "FAQ")],
    body="""
<section id="short">
<h2>The short answer</h2>
<ul>
<li><strong>Use SRT</strong> unless you have a reason not to. It's the most widely accepted format: desktop players, TVs, phones, video editors and video sites all read it.</li>
<li><strong>Use WebVTT (.vtt)</strong> for video on your own website. It's the only format browsers support natively through the HTML <code>&lt;track&gt;</code> element.</li>
<li><strong>Use ASS</strong> when the look matters: fonts, colours, outlines, signs placed on screen, or karaoke effects. It's the standard for anime fansubs and styled releases.</li>
<li><strong>SBV</strong> is YouTube's older caption format. You'll mostly meet it when downloading captions from YouTube Studio, and you'll usually want to convert it.</li>
</ul>
</section>

<section id="srt">
<h2>SRT (SubRip)</h2>
<p>SRT is a plain-text format with numbered blocks. Each block has a number, a time range, one or more lines of text and a blank line:</p>
<div class="code-block">1<br><span class="tc">00:00:01,000 --&gt; 00:00:03,500</span><br>Where are we going?<br><br>2<br><span class="tc">00:00:04,000 --&gt; 00:00:06,200</span><br>&lt;i&gt;Somewhere quiet.&lt;/i&gt;</div>
<p>Times use hours, minutes, seconds and milliseconds, with a <strong>comma</strong> before the milliseconds. Most players also understand a few simple tags: <code>&lt;i&gt;</code>, <code>&lt;b&gt;</code>, <code>&lt;u&gt;</code> and sometimes <code>&lt;font color&gt;</code>, plus <code>{\\an8}</code> to move a line to the top of the screen. Anything more than that isn't reliably supported.</p>
<p><strong>Strengths:</strong> supported almost everywhere and easy to read and edit in any text editor. <strong>Limits:</strong> no real styling or positioning, and no standard way to say which text encoding the file uses, which is why old SRT files often show <a href="/guides/fix-garbled-subtitle-characters.html">garbled characters</a>.</p>
<p>Our guide to <a href="/guides/how-to-create-srt-file-from-scratch.html">creating an SRT file from scratch</a> covers the format in detail.</p>
</section>

<section id="vtt">
<h2>WebVTT (.vtt)</h2>
<p>WebVTT was designed for the web and looks a lot like SRT, with three visible differences: the file starts with <code>WEBVTT</code>, the milliseconds use a <strong>dot</strong>, and cue numbers are optional.</p>
<div class="code-block">WEBVTT<br><br><span class="tc">00:00:01.000 --&gt; 00:00:03.500</span> line:10%<br>Where are we going?<br><br><span class="tc">00:00:04.000 --&gt; 00:00:06.200</span><br>&lt;v Maya&gt;Somewhere quiet.</div>
<p>It adds features SRT lacks: cue settings that place a line on screen (<code>line</code>, <code>position</code>, <code>align</code>), speaker tags like <code>&lt;v Maya&gt;</code>, comment blocks, and styling with CSS through the <code>::cue</code> selector. Browsers only load subtitles from a <code>&lt;track&gt;</code> element when they're in WebVTT, so it's the format for HTML5 video, and most online video platforms accept it too.</p>
<p><strong>Strengths:</strong> native in browsers, always UTF-8, positioning and styling. <strong>Limits:</strong> some older TVs, set-top boxes and editing programs don't read it, and how much styling is shown depends on the player.</p>
</section>

<section id="ass">
<h2>ASS / SSA (Advanced SubStation Alpha)</h2>
<p>ASS is a much richer format. A file has a header with the video resolution, a list of named <strong>styles</strong> (font, size, colours, outline, shadow, margins, position), and then one <code>Dialogue</code> line per subtitle:</p>
<div class="code-block">[V4+ Styles]<br>Style: Default,Arial,48,&amp;H00FFFFFF,...<br>Style: Sign,Georgia,40,&amp;H0000FFFF,...<br><br>[Events]<br>Dialogue: 0,<span class="tc">0:00:01.00,0:00:03.50</span>,Default,,0,0,0,,Where are we going?<br>Dialogue: 0,<span class="tc">0:00:04.00,0:00:06.20</span>,Sign,,0,0,0,,{\\pos(640,80)}EXIT</div>
<p>Inline override tags in curly braces change things for a single line: <code>{\\i1}</code> for italics, <code>{\\pos(x,y)}</code> to place text exactly, <code>{\\fad(200,200)}</code> to fade, and <code>{\\k}</code> tags for karaoke timing. Times are in hundredths of a second. SSA is the older version of the same format; ASS replaced it, and most tools read both.</p>
<p><strong>Strengths:</strong> full control of how subtitles look, several lines on screen at once, signs and song lyrics. <strong>Limits:</strong> needs a player with a proper ASS renderer (VLC, mpv, MPC-HC and Plex or Jellyfin with the right settings do; many TVs and websites don't), and the file is hard to edit by hand.</p>
</section>

<section id="sbv">
<h2>SBV (YouTube)</h2>
<p>SBV is the simple format YouTube used for captions. Each block has a time range on one line, with start and end separated by a comma, then the text:</p>
<div class="code-block"><span class="tc">0:00:01.000,0:00:03.500</span><br>Where are we going?<br><br><span class="tc">0:00:04.000,0:00:06.200</span><br>Somewhere quiet.</div>
<p>It has no styling at all. YouTube still accepts it, but almost nothing else does, so if you've downloaded SBV captions to use elsewhere, <a href="/convert/sbv-to-srt/">convert them to SRT</a>.</p>
</section>

<section id="compare">
<h2>Side by side</h2>
<div class="tbl-wrap"><table class="tbl">
<thead><tr><th></th><th>SRT</th><th>WebVTT</th><th>ASS / SSA</th><th>SBV</th></tr></thead>
<tbody>
<tr><td>Time format</td><td><code>00:00:01,000</code></td><td><code>00:00:01.000</code></td><td><code>0:00:01.00</code></td><td><code>0:00:01.000</code></td></tr>
<tr><td>Styling</td><td>Basic tags</td><td>CSS via <code>::cue</code></td><td>Full: fonts, colours, effects</td><td>None</td></tr>
<tr><td>Positioning</td><td><code>{\\an8}</code> in many players</td><td>Cue settings</td><td>Exact, per line</td><td>None</td></tr>
<tr><td>Encoding</td><td>Not specified</td><td>Always UTF-8</td><td>Usually UTF-8</td><td>UTF-8</td></tr>
<tr><td>Web browsers</td><td>No</td><td>Yes, native</td><td>No</td><td>No</td></tr>
<tr><td>Desktop players</td><td>Yes</td><td>Most</td><td>VLC, mpv, MPC-HC</td><td>Rarely</td></tr>
<tr><td>TVs and boxes</td><td>Almost all</td><td>Some</td><td>Some</td><td>Rarely</td></tr>
<tr><td>Best for</td><td>Sharing, TVs, editors</td><td>Websites, online video</td><td>Styled subtitles, anime</td><td>YouTube only</td></tr>
</tbody></table></div>
</section>

<section id="convert">
<h2>Converting between formats safely</h2>
<p>Converting <em>up</em> (SRT to VTT, SBV to SRT) never loses anything, because the target format can hold everything the source had. Converting <em>down</em> loses what the target can't hold:</p>
<ul>
<li><strong>ASS to SRT</strong> keeps the text, timing, italics and bold, and a top-of-screen position, but drops fonts, colours, exact positions and effects. Lines that ASS drew in two places at the same time may end up as two overlapping SRT subtitles.</li>
<li><strong>VTT to SRT</strong> drops cue settings, speaker tags and CSS styling, and keeps the rest.</li>
<li><strong>Anything to plain text</strong> drops all timing. Useful for a transcript, not for playback.</li>
</ul>
<p>Keep the original file, especially an ASS one, in case you need the styling later. The free converters handle the details (time formats, tags, line breaks) for you:</p>
<div class="inline-cta"><p><strong>Convert SRT, VTT, ASS and SBV.</strong> Uses the same parser as the editor. Nothing is uploaded.</p><a href="/convert/" class="btn">Open the converter →</a></div>
</section>
""",
    faq=[
        ("Is VTT better than SRT?", "For a website, yes, because browsers only support VTT. For everything else SRT is the safer choice, because more devices and programs accept it."),
        ("Can I just rename .srt to .vtt?", "No. A VTT file needs the WEBVTT header, and the milliseconds must use a dot instead of a comma. Renaming without changing those makes the file fail to load in browsers."),
        ("Which format does YouTube accept?", "YouTube accepts SRT, WebVTT and SBV among others. SRT is the simplest choice for uploading."),
        ("Why does my ASS file look plain after converting to SRT?", "SRT can't store fonts, colours or exact positions, so a converter has to drop them. Keep the ASS file if you want to play it with its styling in a player like VLC or mpv."),
    ],
    related=["/convert/", "how-to-create-srt-file-from-scratch", "fix-garbled-subtitle-characters"],
)

# 3 ── Garbled characters ────────────────────────────────────────────────────────────
guide(
    slug="fix-garbled-subtitle-characters", kind="Troubleshooting", minutes=8,
    title="Subtitles Showing Strange Characters (Ã©, Ïðèâåò, ???)? Here's the Fix — SRT Creator",
    desc="Why subtitles show Ã©, â€™, Ïðèâåò or question marks instead of letters, how to recognise the encoding from the garbage, and how to fix the file permanently by saving it as UTF-8.",
    h1="Why subtitles show strange characters, and how to fix them",
    lede="When subtitles show <code>Ã©</code>, <code>â€™</code> or <code>Ïðèâåò</code> instead of real letters, the text isn't damaged: it's being read with the wrong character encoding. Here's how to recognise which encoding the file really uses, and fix it for good.",
    toc=[("why", "What's going on"), ("recognise", "Recognise the pattern"), ("fix", "Fix the file"), ("double", "Double-encoded text"),
         ("lost", "When text is really lost"), ("players", "Player settings"), ("faq", "FAQ")],
    body="""
<section id="why">
<h2>What's actually going on</h2>
<p>A subtitle file is stored as bytes. A <strong>character encoding</strong> is the table that says which letter each byte stands for. English letters are the same in almost every table, which is why the English parts of a broken file still look fine. Letters like é, ж, ש, ع or 中 are stored differently in each table, so if a player picks the wrong one, every such letter turns into something else.</p>
<p>Old subtitle files were usually saved in a regional encoding: Windows-1251 for Russian, Windows-1256 for Arabic, Windows-1253 for Greek, GBK for Chinese, and so on. SRT files have no way to say which one they use, so the player has to guess. Modern files use <strong>UTF-8</strong>, a single encoding that covers every language, and that's what fixes the problem permanently.</p>
</section>

<section id="recognise">
<h2>Recognise the pattern</h2>
<p>The garbage isn't random. The same word always breaks the same way, so the pattern tells you which encoding the file really uses:</p>
<div class="tbl-wrap"><table class="tbl">
<thead><tr><th>You see</th><th>It should say</th><th>The file is really</th></tr></thead>
<tbody>
<tr><td><code>CafÃ©</code>, <code>donâ€™t</code></td><td>Café, don’t</td><td>UTF-8, read as Western European</td></tr>
<tr><td><code>Ïðèâåò</code></td><td>Привет</td><td>Cyrillic, Windows-1251</td></tr>
<tr><td><code>ÇáÓáÇã Úáíßã</code></td><td>السلام عليكم</td><td>Arabic, Windows-1256</td></tr>
<tr><td><code>Ãåéá óïõ</code></td><td>Γεια σου</td><td>Greek, Windows-1253</td></tr>
<tr><td><code>Günaydýn þimdi</code></td><td>Günaydın şimdi</td><td>Turkish, Windows-1254</td></tr>
<tr><td>Runs of <code>Ä</code>, <code>Å</code>, <code>Ã</code> or <code>�</code></td><td>Chinese, Japanese or Korean</td><td>GBK, Big5, Shift_JIS or EUC-KR</td></tr>
</tbody></table></div>
<p>A quick rule: if accented letters turn into <strong>two</strong> characters starting with <code>Ã</code> or <code>â</code>, the file is UTF-8 and the player is the problem. If each letter turns into <strong>one</strong> wrong accented letter, the file is in a regional encoding.</p>
</section>

<section id="fix">
<h2>Fix the file: re-read it, then save as UTF-8</h2>
<p>The fix is to open the file's bytes with the <em>right</em> encoding and save the result as UTF-8. After that, every modern player reads it correctly without any settings.</p>
<ol>
<li>Open the file in the free <a href="/tools/fix-subtitle-encoding/">Fix subtitle encoding</a> tool. It tries every common encoding and picks the one that gives the most readable text.</li>
<li>Read the sample it shows. If it's right, download. If it's still wrong, try the next suggested match or choose your language's encoding from the list.</li>
<li>Save with <strong>Add UTF-8 BOM</strong> ticked if the file is for a TV or an older player. The BOM is three invisible bytes at the start of the file that announce "this is UTF-8", and many TVs need them.</li>
</ol>
<p>You can do the same in a text editor like Notepad++ (Encoding → Character sets → pick the language, then Encoding → Convert to UTF-8), but you need to know the right encoding first, and it's easy to convert from the wrong one and make things worse.</p>
<div class="inline-cta"><p><strong>Fix the encoding in seconds.</strong> Detects the right encoding automatically and saves UTF-8. Nothing is uploaded.</p><a href="/tools/fix-subtitle-encoding/" class="btn">Fix encoding →</a></div>
</section>

<section id="double">
<h2>Double-encoded text: when the file itself contains Ã©</h2>
<p>Sometimes the garbage is saved <em>into</em> the file. This happens when a UTF-8 file was opened as Windows-1252 and then saved again as UTF-8: the broken characters become real characters. Re-reading the file with a different encoding won't help, because the file really does contain <code>Ã©</code> now.</p>
<p>This kind of damage can still be undone, because the steps that caused it can be reversed exactly: turn each broken character back into its original byte, then read those bytes as UTF-8. The encoding tool offers <strong>Repair double-encoded characters</strong> whenever it spots the pattern, and it only changes sequences that decode cleanly, so real accented letters elsewhere in the file are left alone.</p>
</section>

<section id="lost">
<h2>When the text is really lost</h2>
<p>Two situations can't be fixed by changing the encoding:</p>
<ul>
<li><strong>Question marks in the file.</strong> If a program saved the file in an encoding that couldn't hold the letters, it replaced them with <code>?</code>. The original letters are gone. Look for another copy of the subtitles.</li>
<li><strong>Old Indian-language font encodings.</strong> Some old Malayalam, Tamil and Hindi subtitles were typed with special fonts that drew local letters over English ones, so the file contains English letters like <code>aebmfw</code>. That isn't an encoding problem: the file needs a font converter to become Unicode text.</li>
</ul>
</section>

<section id="players">
<h2>Player settings (a temporary fix)</h2>
<p>If you only need to watch something once, you can tell the player which encoding to use. In VLC, go to <strong>Tools → Preferences → Subtitles / OSD</strong> and set <strong>Default encoding</strong> to your language. That only affects VLC on that computer, though: the same file still breaks on your phone, your TV or a website. Fixing the file is the permanent solution.</p>
</section>
""",
    faq=[
        ("What encoding should subtitle files use?", "UTF-8. It covers every language and is the default for every modern player, editor and video site. WebVTT files are required to be UTF-8."),
        ("Why do the subtitles work on my computer but not on my TV?", "Many TVs and media boxes only recognise UTF-8 when the file starts with a byte order mark (BOM). Save the file as UTF-8 with a BOM."),
        ("Will fixing the encoding change the timing?", "No. Only the way the letters are stored changes. Timing, line breaks and formatting stay the same."),
        ("Can I fix a file where every letter is a question mark?", "No. The question marks are in the file itself, so the original letters were already lost when it was saved. You need another copy of the subtitles."),
    ],
    related=["/tools/fix-subtitle-encoding/", "srt-vs-vtt-vs-ass", "how-to-sync-subtitles"],
)

# 4 ── Frame-rate drift ──────────────────────────────────────────────────────────────
guide(
    slug="subtitle-frame-rate-drift", kind="Sync", minutes=7,
    title="Subtitles Drifting Out of Sync? Frame Rates Explained (23.976, 24, 25 fps) — SRT Creator",
    desc="Why subtitles that start in sync slowly drift out, how frame rates like 23.976, 24, 25 and 29.97 cause it, how to work out the right conversion from the drift, and how to fix the file.",
    h1="Subtitles drifting out of sync? It's probably the frame rate",
    lede="If subtitles are fine at the start but a little more out of sync with every scene, the file was almost certainly timed for a video with a different frame rate. Here's why that happens, how to work out which conversion you need, and how to fix it.",
    toc=[("why", "Why frame rate matters"), ("rates", "The common frame rates"), ("which", "Find the right pair"), ("fix", "Fix the file"), ("not-fps", "When it isn't the frame rate"), ("faq", "FAQ")],
    body=f"""
<section id="why">
<h2>Why frame rate causes drift</h2>
<p>Films are usually made at 24 frames per second (or 23.976 for video releases). Europe's broadcast standard, PAL, uses 25 frames per second, so for decades films shown in PAL countries were simply played about 4% faster: same frames, just more of them each second. The picture looks the same, but a 100-minute film finishes in about 96 minutes.</p>
<p>Subtitle times are stored in hours, minutes and seconds, not frames. Subtitles made for the 23.976 fps version expect a line spoken at 1:00:00 in that version to appear at 1:00:00. In the faster 25 fps version, that line is spoken at about 0:57:33, and the error keeps growing as the film plays.</p>
<figure>{sync_svg()}<figcaption>A frame-rate mismatch shows up as drift: the gap between speech and subtitle grows steadily from the start of the video to the end.</figcaption></figure>
</section>

<section id="rates">
<h2>The common frame rates</h2>
<div class="tbl-wrap"><table class="tbl">
<thead><tr><th>Frame rate</th><th>Where you'll find it</th></tr></thead>
<tbody>
<tr><td>23.976 fps</td><td>Most film and TV series releases, streaming, Blu-ray (24000/1001)</td></tr>
<tr><td>24 fps</td><td>Cinema, some Blu-ray and digital releases</td></tr>
<tr><td>25 fps</td><td>PAL TV and DVDs (Europe, India, Australia and others)</td></tr>
<tr><td>29.97 fps</td><td>NTSC TV and DVDs (North America, Japan), many phone and camera videos</td></tr>
<tr><td>30, 50, 60 fps</td><td>Phone and camera recordings, games, sports</td></tr>
</tbody></table></div>
<p>The mismatch that causes the most trouble by far is <strong>23.976 vs 25</strong>, because so many subtitle files were made for one and played with the other.</p>
</section>

<section id="which">
<h2>Work out the right pair from the drift</h2>
<p>You don't need to know either frame rate in advance. Measure how far out the subtitles are near the end of the video (see <a href="/guides/how-to-sync-subtitles.html#measure">how to measure</a>), then compare with this table for a 90-minute video:</p>
<div class="tbl-wrap"><table class="tbl">
<thead><tr><th>Subtitles made for</th><th>Video is</th><th>Error after 90 min</th></tr></thead>
<tbody>
<tr><td>23.976 fps</td><td>25 fps</td><td>about 3 min 41 s <strong>late</strong></td></tr>
<tr><td>25 fps</td><td>23.976 fps</td><td>about 3 min 50 s <strong>early</strong></td></tr>
<tr><td>24 fps</td><td>25 fps</td><td>about 3 min 36 s late</td></tr>
<tr><td>23.976 fps</td><td>24 fps</td><td>about 5 s late</td></tr>
<tr><td>24 fps</td><td>23.976 fps</td><td>about 5 s early</td></tr>
</tbody></table></div>
<p>A drift of several minutes over a film is almost always 23.976 or 24 against 25. A drift of a few seconds is usually 23.976 against 24. Anything else probably isn't a frame-rate problem (see below).</p>
<div class="callout"><div class="k">The maths</div><p>Every time is multiplied by the subtitle file's frame rate divided by the video's frame rate. For a file made for 23.976 fps played with a 25 fps video, that's 23.976 ÷ 25 ≈ 0.959, so a line at 1:00:00 moves to about 0:57:33.</p></div>
</section>

<section id="fix">
<h2>Fix the file</h2>
<p>In the <a href="{EDITOR}">SRT Creator editor</a>, open the video and the subtitle file, then use <strong>Frame rate</strong>: choose the rate the subtitles were made for and the rate of your video. Check a line near the end before saving. If it's now in sync, you're done.</p>
<p>If the subtitles are now close but still off by the same amount everywhere, there was an offset as well as the drift (a different intro, for example). Fix that with a <a href="/tools/shift-subtitles/">shift</a> afterwards. Or use <strong>Two-point sync</strong> instead, which fixes both in one step from two lines you've measured.</p>
<div class="inline-cta"><p><strong>Fix drift with Frame rate or Two-point sync.</strong> Free, in your browser, with a preview before anything changes.</p><a href="{EDITOR}" class="btn">Open the editor →</a></div>
</section>

<section id="not-fps">
<h2>When it isn't the frame rate</h2>
<ul>
<li><strong>The subtitles are out by the same amount everywhere.</strong> That's an offset, not a drift. A single <a href="/tools/shift-subtitles/">shift</a> fixes it.</li>
<li><strong>They're fine until one point, then suddenly off.</strong> Your video has a scene, recap or ad break that the subtitle version doesn't (or the reverse). Shift only from that point onward.</li>
<li><strong>The error jumps around rather than growing steadily.</strong> The subtitles were probably made for a different cut of the film. Two-point sync between the scenes on either side of each cut, or find subtitles made for your version.</li>
</ul>
</section>
""",
    faq=[
        ("What's the difference between 23.976 and 24 fps?", "23.976 fps (exactly 24000/1001) is 24 fps slowed down by 0.1% to fit old NTSC TV. The difference is tiny but adds up to about 5 seconds over 90 minutes."),
        ("How do I find my video's frame rate?", "In VLC, open Tools → Media Information → Codec. On Windows, right-click the file, choose Properties → Details and look for Frame rate."),
        ("Does converting the frame rate change the subtitle text?", "No. Only start and end times change. The text and formatting stay the same."),
        ("Can a player fix frame-rate drift?", "Mostly no. A player's subtitle delay moves everything by the same amount, so it can only line up one part of the video at a time. The file has to be converted."),
    ],
    related=["how-to-sync-subtitles", "/tools/shift-subtitles/", "fix-srt-overlap"],
)


# Related-link metadata for pages that aren't generated here
EXTRA = {
    "fix-srt-overlap": ("/guides/fix-srt-overlap.html", "How to fix SRT overlap and timing errors", "Overlaps, sequence errors and cues that flash past"),
    "how-to-create-srt-file-from-scratch": ("/guides/how-to-create-srt-file-from-scratch.html", "How to create an SRT file from scratch", "The format, cue by cue, and the timing rules"),
    "/tools/shift-subtitles/": ("/tools/shift-subtitles/", "Shift subtitles tool", "Move every subtitle earlier or later"),
    "/tools/fix-subtitle-encoding/": ("/tools/fix-subtitle-encoding/", "Fix subtitle encoding tool", "Repair garbled characters and save as UTF-8"),
    "/convert/": ("/convert/", "Subtitle converter", "SRT, VTT, ASS, SBV and plain text"),
}
for g in GUIDES:
    EXTRA[g["slug"]] = (f"/guides/{g['slug']}.html", g["h1"], re.sub(r"<[^>]+>", "", g["lede"]).split(". ")[0] + ".")


def render(g):
    url = f"{SITE}/guides/{g['slug']}.html"
    plain = lambda s: html.unescape(re.sub(r"<[^>]+>", "", s))
    ld = [
        {"@context": "https://schema.org", "@type": "Article", "headline": g["h1"], "description": g["desc"],
         "author": {"@type": "Organization", "name": "SRT Creator", "url": f"{SITE}/about.html"},
         "publisher": {"@type": "Organization", "name": "SRT Creator", "logo": {"@type": "ImageObject", "url": f"{SITE}/icon-512.png"}},
         "mainEntityOfPage": url, "datePublished": PUBLISHED, "dateModified": PUBLISHED, "image": f"{SITE}/vector/cover.png"},
        {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": plain(q), "acceptedAnswer": {"@type": "Answer", "text": plain(a)}} for q, a in g["faq"]]},
        {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "SRT Creator", "item": f"{SITE}/"},
            {"@type": "ListItem", "position": 2, "name": "Guides", "item": f"{SITE}/guides/"},
            {"@type": "ListItem", "position": 3, "name": g["h1"], "item": url}]},
    ]
    ld_html = "\n".join(f'<script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>' for x in ld)
    toc = "".join(f'<li><a href="#{i}">{E(t)}</a></li>' for i, t in g["toc"])
    faq = "".join(f"<details><summary>{E(q)}</summary><p>{a}</p></details>" for q, a in g["faq"])
    rel = "".join(f'<a href="{EXTRA[r][0]}">{E(EXTRA[r][1])}<span>{E(EXTRA[r][2])}</span></a>' for r in g["related"])
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{E(g['title'])}</title>
<meta name="description" content="{E(g['desc'])}">
<link rel="canonical" href="{url}">
<meta name="robots" content="index, follow">

<meta property="og:type" content="article">
<meta property="og:title" content="{E(g['h1'])}">
<meta property="og:description" content="{E(g['desc'])}">
<meta property="og:url" content="{url}">
<meta property="og:site_name" content="SRT Creator">
<meta property="og:image" content="{SITE}/vector/cover.png">
<meta name="twitter:card" content="summary_large_image">

<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="google-adsense-account" content="ca-pub-4244969979682175">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4244969979682175" crossorigin="anonymous"></script>

{ld_html}

<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=AW-412154504"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){{dataLayer.push(arguments);}}
  gtag('js', new Date());
  gtag('config', 'AW-412154504');
</script>

<style>{STYLE}</style>
</head>
<body>

<header>
  <div class="wrap nav">
    <a href="/home" class="logo"><span class="bracket">[</span>SRT Creator<span class="bracket">]</span></a>
    <nav class="links">
      <a href="/home">Home</a>
      <a href="/guides/">Guides</a>
      <a href="/about.html">About</a>
      <a href="/contact.html">Contact</a>
      <a href="{EDITOR}" class="btn always-show">Open Editor</a>
    </nav>
  </div>
</header>

<main>
  <article>
    <section class="article-head">
      <div class="wrap">
        <div class="breadcrumb"><a href="/home">Home</a> / <a href="/guides/">Guides</a> / {E(g['h1'])}</div>
        <div class="eyebrow">Guide · {E(g['kind'])}</div>
        <h1>{E(g['h1'])}</h1>
        <p class="article-lede">{g['lede']}</p>
        <div class="article-meta">
          <span>{g['minutes']} min read</span>
          <span>Updated December 2026</span>
          <span>By the SRT Creator team</span>
        </div>
      </div>
    </section>

    <section class="article-body">
      <div class="wrap article-grid">
        <nav class="toc" aria-label="On this page">
          <div class="label">On this page</div>
          <ul>{toc}</ul>
        </nav>

        <div class="prose">
{g['body']}
          <section id="faq">
            <h2>Frequently asked questions</h2>
            <div class="faq">{faq}</div>
          </section>

          <section>
            <h2>Related</h2>
            <div class="related-guides">{rel}</div>
          </section>
        </div>
      </div>
    </section>

    <section class="cta-final">
      <div class="wrap">
        <h2>Edit subtitles in your browser</h2>
        <p>Time cues on the waveform, fix sync and check for errors. Free, no account, nothing uploaded.</p>
        <a href="{EDITOR}" class="btn">Open SRT Creator →</a>
      </div>
    </section>
  </article>
</main>

<footer>
  <div class="wrap footer-row">
    <p>© 2026 SRT Creator. All rights reserved.</p>
    <div class="footer-links">
      <a href="/home">Home</a>
      <a href="/guides/">Guides &amp; tools</a>
      <a href="/convert/">Subtitle converter</a>
      <a href="/about.html">About</a>
      <a href="/contact.html">Contact</a>
      <a href="/privacy.html">Privacy Policy</a>
    </div>
  </div>
</footer>
</body>
</html>
"""

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for g in GUIDES:
        open(os.path.join(OUT, g["slug"] + ".html"), "w", encoding="utf-8").write(render(g))
        words = len(re.sub(r"<[^>]+>", " ", g["body"] + "".join(q + a for q, a in g["faq"])).split())
        print(f"built guides/{g['slug']}.html  ({words} words)")
