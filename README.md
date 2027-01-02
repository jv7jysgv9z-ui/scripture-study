# Deepwell Bible

A Bible study app built with React: a desktop app (Windows, macOS, Linux, via Electron) and the same app as a website you can install on a phone's home screen. To start using it, see [Get the app](#get-the-app).

- **Launcher** to pick a layout and theme each time you open it
- **Reader**: a calm, single-column page; cross references slide in on demand
- **Deep Study**: text + Hebrew/Greek interlinear with Strong's numbers and definitions + cross references
- **Parallel**: compare 2–4 translations verse by verse
- **Split screen** (`S` or the ◫ button): a second pane beside any layout showing a Bible text, parallel translations, a commentary or the dictionary. Linked, it follows the main passage; unlinked, it has its own book and chapter. Drag the divider to resize.
- **Scripture Web**: every cross reference in the Bible as an arc diagram. *Explorer*: click a verse (or a whole chapter) to light up its links across the Bible, hover an arc to preview the other verse, click it to follow the thread. *Timeline*: watch all 300,563 links appear in the order the books were written, with traditional or critical-scholarship dates
- **Notebook**: highlight verses in six colors, write verse notes, tag and bookmark verses, and build sermon/study outlines. Everything is saved on your device and can be exported to (and restored from) a JSON backup
- **Passage guide**: everything on one verse in a single report: the verse in your reading and parallel translations, your own highlight, notes and outlines, the key Hebrew or Greek words (with definitions, how often they're used and other renderings), cross references with where they point, the comment on that verse from every commentary, dictionary entries for the people, places and subjects in it, and the verses around it. Select a verse and press **G** or the Guide button. Arrow keys step through verses.
- **Optional account and sync**: sign in with just your email (Settings → Account) to keep highlights, notes, bookmarks and outlines the same on your computer, phone and tablet. No account is needed to use the app. See [docs/SYNC.md](docs/SYNC.md)
- **Word studies**: a full report for any Hebrew or Greek word: Strong's definition and derivation, how it is translated (renderings grouped and counted), grammatical forms and spellings, a by-book distribution chart (count or per 1,000 words), related words (root, derived words, words often found with it), and every occurrence with the verse text. Filter the verses by book, rendering or form. Open it from the interlinear ("Word study" button, or double-click a word) or from search
- **Commentaries** (all public domain): Matthew Henry, John Gill, Jamieson-Fausset-Brown, Adam Clarke, Keil & Delitzsch (OT). The panel follows the chapter you're reading and jumps to the comment on the verse you click
- **Bible dictionaries**: Easton's, Smith's and Hitchcock's Bible Names. Double-click any word in the text to look it up; select a verse to see the names and subjects in it
- **Bible maps** (`M` or the ⌖ button): the places named in the chapter you're reading, pinned on a terrain map. Click a verse to light up its places, or a place to see how sure scholars are of the site, other proposed sites, and where else the Bible names it. All map data ships with the app, so it works offline and needs no map service. Switch to **Satellite** for a cloud-free Sentinel-2 view of the Bible lands (sharpest over Israel)
- **Listen** (`L` or the 🔊 Listen button under the chapter title): the chapter is read aloud with your device's built-in voices, highlighting each verse as it is read and moving on to the next chapter. Pause, skip a verse, click a verse to jump to it, and pick the voice and speed. Works offline; the voices available depend on your computer or phone
- **Search**: words, exact phrase or any word, scoped to the whole Bible, a testament, or one book. Type a reference (`John 3:16`) to jump there, or a Strong's number (`G26`, `H7225`) to find every place that Hebrew/Greek word is used. Greek/Hebrew words (`agape`, `λόγος`) and English words (`love`) also list matching word studies
- **8 themes**: Daylight, Dusk, Parchment, Midnight (OLED black), High Contrast, Glacier, Olive Grove, Royal
- Text size, serif/sans, paragraph or verse-per-line, keyboard shortcuts (`←`/`→` chapters, `Ctrl+K` search, `1`–`4` layouts, `C` commentary, `D` dictionary, `S` split screen, `M` map, `T` topics, `L` listen, `G` passage guide, `Ctrl+P` print)

## Get the app

You don't need to build anything. Pick whichever fits your device.

### Use it in a browser (any device)

Open **[scripture-study-nine.vercel.app](https://scripture-study-nine.vercel.app/)**. It works in Chrome, Edge, Safari and Firefox. On a computer or iPad you get the full layout; on a phone you get a phone layout with a bar at the bottom (Read, Study, Compare, Web, More).

### iPhone or iPad

1. Open [scripture-study-nine.vercel.app](https://scripture-study-nine.vercel.app/) in **Safari**.
2. Tap **Share** (the square with an arrow). On newer iPhones it may be under the **⋯** button first.
3. Scroll down and tap **Add to Home Screen**, then **Add**. If you don't see it, tap **Edit Actions** or **More** at the bottom of the list.
4. Open Deepwell Bible from the new icon once while you're online, so the Bible texts can save for offline use.

### Android

1. Open [scripture-study-nine.vercel.app](https://scripture-study-nine.vercel.app/) in **Chrome**.
2. Tap **Install** on the start screen if it appears. Otherwise open the **⋮** menu and choose **Add to Home screen** or **Install app**.
3. Open it from the new icon once while you're online, so the Bible texts can save for offline use.

### Windows

1. Go to the [latest release](https://github.com/jv7jysgv9z-ui/scripture-study/releases/latest) and download **Deepwell-Bible-Setup-<version>.exe** (under **Assets**).
2. Run it. Because the app isn't signed with a paid certificate, Windows shows **"Windows protected your PC"**. Click **More info**, then **Run anyway**. Your browser may also ask you to confirm the download first (choose **Keep**).
3. The app installs and opens. It updates itself from then on: when a new version is ready it offers **Restart now**.

### Linux

1. From the [latest release](https://github.com/jv7jysgv9z-ui/scripture-study/releases/latest), download **Deepwell-Bible-<version>.AppImage**.
2. Make it runnable: right-click → Properties → Permissions → **Allow executing as a program**, or run `chmod +x Deepwell-Bible-*.AppImage`.
3. Double-click it to open. Like the Windows version, it updates itself.

### Mac

1. From the [latest release](https://github.com/jv7jysgv9z-ui/scripture-study/releases/latest), download **Deepwell-Bible-<version>-arm64.dmg** for an Apple silicon Mac (M1 or newer) or **Deepwell-Bible-<version>-x64.dmg** for an older Intel Mac. Apple menu → **About This Mac** shows which you have.
2. Open the .dmg and drag **Deepwell Bible** into Applications. If you had the app when it was called Scripture Study, your notes carry over, and you can delete the old Scripture Study app.
3. The app isn't signed by Apple, so the first time macOS refuses to open it. Go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway** (on older macOS, right-click the app and choose **Open**).
4. A Mac can't update the app by itself: when a new version is out the app shows a **Download** link, and you install it the same way.

If you'd rather not install anything, the website works too: in Safari choose **File → Add to Dock**, or in Chrome or Edge click the install icon in the address bar, and it opens in its own window like an app.

### After installing

- **Offline**: the core Bible texts (KJV, ASV, BSB), cross references and Strong's work offline right away. To keep the other translations, commentaries, word studies, dictionaries and Scripture Web offline on a phone or in the browser, go to **Settings → Offline** and download the sections you want. The desktop app has everything built in.
- **ESV**: paste your free key from [api.esv.org](https://api.esv.org/) in **Settings → Translations**. Do this once on each device.
- **Your notes and highlights** are saved on the device where you made them. To have them on all your devices, sign in under **Settings → Account** with your email (optional). Or use **Notebook → Backup** to save a backup file and restore it on the other device.

## Privacy

No ads, analytics or tracking. Without an account everything stays on the device; with the optional
account only the email address and synced notebook items are stored. The full policy is
[`public/privacy.html`](public/privacy.html), served at
[scripture-study-nine.vercel.app/privacy](https://scripture-study-nine.vercel.app/privacy) and shown in the app
under Settings → About. Update it (and its date) whenever the app starts collecting or sending anything new.

## Translations

| Translation | How it works |
|---|---|
| KJV, ASV (1901), BSB | Public domain, built in, fully offline |
| 38 more free translations | Built in and offline. Modern: WEB, WEB British, World Messianic, MSB, FBV, T4T, Orthodox Jewish Bible, NHEB, LEB, BBE. Literal: LSV, ULB, ACV, YLT, Rotherham. Classic: RV (1885), ASV Byzantine, Douay-Rheims, Darby, Geneva (1599), Webster, Revised Webster, AKJV, UKJV. OT only: JPS (1917), Masoretic English Tanakh, Leeser, Brenton Septuagint. NT only: Text-Critical NT, Tyndale, Family 35, Anderson, Twentieth Century NT. Partial: Noyes, OEB, One Unity Resource Bible, Plain English Version, Wycliffe. Licences and sources are in `public/data/SOURCES.md` |
| ESV | Copyrighted by Crossway. Paste your free personal API key from [api.esv.org](https://api.esv.org/) in **Settings → Translations**; chapters load online |
| NKJV, NIV, others | Copyrighted, so they can't be shipped in this repo. If you own a licensed digital copy, import it in **Settings → Translations** (CSV/TSV `book,chapter,verse,text`, or JSON). It is stored only on your computer |

## Building it yourself

For developers. Requires Node.js 22+.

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

See [`public/data/SOURCES.md`](public/data/SOURCES.md). In short: cross references from OpenBible.info (CC BY); interlinear data from STEPBible.org / Tyndale House Cambridge (CC BY 4.0); Strong's dictionaries (public domain) via Open Scriptures; commentaries from CrossWire SWORD modules and HelloAO, dictionaries from CCEL (all public domain); Bible places from OpenBible.info (CC BY 4.0) on a base map from Natural Earth (public domain) and USGS/NOAA/Copernicus terrain data. The build scripts for the data are in `scripts/data/`.

## License

The code is © the author, all rights reserved: it is public so you can read it and see how the app works, but it may not be copied or reused without permission. The Bible texts and data in `public/data` keep their own public domain or open licenses, listed in [SOURCES.md](public/data/SOURCES.md). See [LICENSE](LICENSE).
