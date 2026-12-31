# Converter and tool pages for srtcreator.com

Source for the free pages under `/convert/` (format converters) and `/tools/`
(fix a subtitle file, shift subtitles, fix overlaps, fix subtitle encoding). They use the editor's own parsers
(`src/lib/formats.js`), so a file reads exactly as it does in the editor.

## Rebuild after changing the copy, styles or the editor's lib
From this folder (`tools/convert-pages`):

```bash
npm i -D esbuild            # once
python build.py             # writes out/convert/** and out/tools/**
npx esbuild converter.js --bundle --minify --format=iife --target=es2018 --legal-comments=none --outfile=out/assets/converter.js
npx esbuild shift.js     --bundle --minify --format=iife --target=es2018 --legal-comments=none --outfile=out/assets/shift.js
npx esbuild overlap.js   --bundle --minify --format=iife --target=es2018 --legal-comments=none --outfile=out/assets/overlap.js
npx esbuild encoding.js  --bundle --minify --format=iife --target=es2018 --legal-comments=none --outfile=out/assets/encoding.js
npx esbuild fix.js       --bundle --minify --format=iife --target=es2018 --legal-comments=none --outfile=out/assets/fix.js
copy convert.css out\assets\convert.css
```

Then copy `out/convert`, `out/tools` and `out/assets` into `D:\subtitle_mainhome\Subtitle_home`.

**Note:** the site pages have been edited since `build.py` last ran, and the overlap and fix-a-file pages only exist on the site.
Copy only `out/assets` over, not `out/convert` or `out/tools`, or newer text will be lost.

## Files
- `build.py` – page template, SEO copy, FAQ and structured data for every page
- `core.js` – shared tool UI: drop/paste, preview, output options, download, GA4 events
- `converter.js` – format converter pages
- `shift.js` – shift subtitles (by an amount, from a time onward, or set the first cue)
- `overlap.js` – fix overlapping subtitles (`overlap-lib.js` finds and fixes, `overlap.test.mjs` tests it)
- `encoding.js` – fix encoding page (pick/suggest encoding, repair double-encoded UTF-8)
- `fix.js` – fix a broken subtitle file (`/tools/fix-srt-file/`): shows what was wrong and what changed
- `doctor/SubtitleDoctor.js` – checks and repairs damaged files. **A copy of SRT Creator X's
  `src/Utils/SubtitleDoctor.js`**: change it there, then copy it here (the app has its tests).
  `doctor/SrtParser.js` points its one import at the editor's `src/lib/time.js`.
- `detect.js` – encoding detection, also used by the converters for legacy files. Latin-1 signs
  (¿ ¡ « » °) count as punctuation, À È Ò Ù Æ Ø Å ß as normal letters; a sign *between* letters
  ("Za¿ó³æ") marks a wrong code page. Rebuild every asset after changing it.
- `convert.css` – shared styles (same palette as home.html)
- `test.py`, `test_tools.py` – Playwright checks (serve `out/` on port 8090 first;
  they read sample files from `/home/claude/samples` and `/home/claude/enc`, so
  change `S`/`E` at the top to your own sample folders)
