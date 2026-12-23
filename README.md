# Scripture Study

A Bible study app built with React: a desktop app (Windows, macOS, Linux, via Electron) and the same app as a website you can install on a phone's home screen.

- **Launcher** to pick a layout and theme each time you open it
- **Reader**: a calm, single-column page; cross references slide in on demand
- **Deep Study**: text + Hebrew/Greek interlinear with Strong's numbers and definitions + cross references
- **Parallel**: compare 2–4 translations verse by verse
- **Split screen** (`S` or the ◫ button): a second pane beside any layout showing a Bible text, parallel translations, a commentary or the dictionary. Linked, it follows the main passage; unlinked, it has its own book and chapter. Drag the divider to resize.
- **Scripture Web**: every cross reference in the Bible as an arc diagram. *Explorer*: click a verse (or a whole chapter) to light up its links across the Bible, hover an arc to preview the other verse, click it to follow the thread. *Timeline*: watch all 300,563 links appear in the order the books were written, with traditional or critical-scholarship dates
- **Notebook**: highlight verses in six colors, write verse notes, tag and bookmark verses, and build sermon/study outlines. Everything stays on your computer and can be exported to (and restored from) a JSON backup
- **Word studies**: a full report for any Hebrew or Greek word: Strong's definition and derivation, how it is translated (renderings grouped and counted), grammatical forms and spellings, a by-book distribution chart (count or per 1,000 words), related words (root, derived words, words often found with it), and every occurrence with the verse text. Filter the verses by book, rendering or form. Open it from the interlinear ("Word study" button, or double-click a word) or from search
- **Commentaries** (all public domain): Matthew Henry, John Gill, Jamieson-Fausset-Brown, Adam Clarke, Keil & Delitzsch (OT). The panel follows the chapter you're reading and jumps to the comment on the verse you click
- **Bible dictionaries**: Easton's, Smith's and Hitchcock's Bible Names. Double-click any word in the text to look it up; select a verse to see the names and subjects in it
- **Search**: words, exact phrase or any word, scoped to the whole Bible, a testament, or one book. Type a reference (`John 3:16`) to jump there, or a Strong's number (`G26`, `H7225`) to find every place that Hebrew/Greek word is used. Greek/Hebrew words (`agape`, `λόγος`) and English words (`love`) also list matching word studies
- **8 themes**: Daylight, Dusk, Parchment, Midnight (OLED black), High Contrast, Glacier, Olive Grove, Royal
- Text size, serif/sans, paragraph or verse-per-line, keyboard shortcuts (`←`/`→` chapters, `Ctrl+K` search, `1`–`4` layouts, `C` commentary, `D` dictionary, `S` split screen)

## Translations

| Translation | How it works |
|---|---|
| KJV, ASV (1901), BSB | Public domain, built in, fully offline |
| 38 more free translations | Built in and offline. Modern: WEB, WEB British, World Messianic, MSB, FBV, T4T, Orthodox Jewish Bible, NHEB, LEB, BBE. Literal: LSV, ULB, ACV, YLT, Rotherham. Classic: RV (1885), ASV Byzantine, Douay-Rheims, Darby, Geneva (1599), Webster, Revised Webster, AKJV, UKJV. OT only: JPS (1917), Masoretic English Tanakh, Leeser, Brenton Septuagint. NT only: Text-Critical NT, Tyndale, Family 35, Anderson, Twentieth Century NT. Partial: Noyes, OEB, One Unity Resource Bible, Plain English Version, Wycliffe. Licences and sources are in `public/data/SOURCES.md` |
| ESV | Copyrighted by Crossway. Paste your free personal API key from [api.esv.org](https://api.esv.org/) in **Settings → Translations**; chapters load online |
| NKJV, NIV, others | Copyrighted, so they can't be shipped in this repo. If you own a licensed digital copy, import it in **Settings → Translations** (CSV/TSV `book,chapter,verse,text`, or JSON). It is stored only on your computer |

## Running it

Requires Node.js 22+.

```sh
npm install
npm start          # build and open the desktop app
npm run dev        # hot-reloading development mode
npm run dist       # build an installer for your OS into release/
```

Installers for all three platforms are also built by GitHub Actions: open the **Actions** tab → **Build desktop installers** → **Run workflow**, then download the files from the finished run. Builds are unsigned, so Windows SmartScreen and macOS Gatekeeper will warn the first time (on macOS, right-click the app → Open).

### Updates

Installed copies check this repo's latest GitHub Release when they start (and every few hours). On Windows and Linux (AppImage) the new version downloads in the background and installs when you restart; a notice offers **Restart now**. macOS builds are unsigned, which Apple doesn't allow to replace themselves, so on a Mac the app shows a **Download** link instead. Settings → About shows the version and has a **Check for updates** button.

To ship an update, bump `version` in `package.json` on `main` and run the **Build desktop installers** workflow. It publishes the installers plus the `latest*.yml` and `.blockmap` files the updater reads. Versions before 0.3.0 have no updater, so install 0.3.0 by hand once.

## Web and phone version

`npm run build` also produces an installable web app (PWA) in `dist/`. On iPads and wide browser windows it uses the full desktop layout (split screen included). Under 760 px wide it switches to a phone layout: one column, a bottom tab bar (Read, Study, Compare, Web, More), and the interlinear, cross references, notebook and library open as a sheet under the text (tap its grip to make it taller).

- **Hosting**: `vercel.json` is set up for [Vercel](https://vercel.com) (free Hobby plan). Import the repository in Vercel and every push to `main` redeploys. `api/esv.js` is a small Vercel function that passes ESV requests to api.esv.org with the user's own key, since the ESV API can't be called straight from a web page.
- **Offline**: a service worker (`pwa/sw.js`, filled in at build time by the plugin in `vite.config.ts`) keeps the app and about 22 MB of core data (plus the translation list) (BSB/KJV/ASV, cross references, Strong's) on the device. Anything else is saved the first time it's opened, and **Settings → Offline** downloads whole sections (the other 38 translations, interlinear, word studies, Scripture Web, each commentary, dictionaries).
- **Your data**: notes, highlights and imported translations stay in the browser on that device. Use **Notebook → Backup** to move them between devices.
- To try it locally: `npm run build && npx vite preview`.

## Data and licenses

See [`public/data/SOURCES.md`](public/data/SOURCES.md). In short: cross references from OpenBible.info (CC BY); interlinear data from STEPBible.org / Tyndale House Cambridge (CC BY 4.0); Strong's dictionaries (public domain) via Open Scriptures; commentaries from CrossWire SWORD modules and HelloAO, dictionaries from CCEL (all public domain). The build scripts for the data are in `scripts/data/`.
