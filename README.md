<h1 align="center"><img src="docs/demo/authority.svg" alt="Authority" width="1040"></h1>

<p align="center"><strong>Write and revise fiction in Obsidian.</strong><br>
Track your progress, see how a scene reads, and edit your draft without leaving your vault.</p>

<p align="center"><a href="#modules">Modules</a> · <a href="#build-and-install">Build and install</a> · <a href="README.ru.md">Русская документация</a></p>

## The writing workspace

<p align="center">
  <a href="docs/demo/writing-panel.webp"><img src="docs/demo/writing-panel.webp" alt="Desktop writing panel: 824 of 1,000 words, a seven-day chart, and weekly and monthly goals beside a draft" width="564"></a>
  <a href="docs/demo/note-analysis.webp"><img src="docs/demo/note-analysis.webp" alt="Note analysis at phone width: a 72-word draft, reading time, dialogue balance, and sentence lengths" width="210"></a>
</p>

**Writing panel.** Check your daily goal and recent progress alongside the draft.<br>
**Note analysis.** At phone width, see reading time, the dialogue-to-narration split, and how long your sentences run.

*The previews use sample text and Obsidian styles in a browser. Version 1.1.0 has not been tested in native Obsidian or on physical devices.*

## Modules

Enable each tool under **Settings → Authority**. The interface is available in English and Russian on desktop and mobile.

### Track and read

**Writing tracker.** Run **Open the writing panel** to set word or character goals and track streaks. Explore your activity calendar and monthly or yearly reports in **History**. Run **Analyze selection or note** to check a passage or the whole draft.

### Revise a draft

Pacing view, Repeat checker, and Linguo shield each have a **toggle highlighting** command in the command palette. Highlights leave the text unchanged.

- **Pacing view** colors short, medium, and long sentences. Set your own length thresholds to spot runs of choppy or long sentences.
- **Repeat checker** flags nearby repeats, words with a shared root, and filler phrases. Choose how many words apart to look and what to ignore.
- **Linguo shield** flags variant spellings of names in your dictionary, mixed Latin and Cyrillic letters, and optional е/ё checks for Russian. Open the editor’s context menu on a marked word for suggested fixes.
- **Auto-symbols** draws an image or symbol beside a term without changing the note. Add entries to its dictionary and choose where they appear in the editor or reading view.

<p align="center"><a href="docs/demo/revision-marks.webp"><img src="docs/demo/revision-marks.webp" alt="Sample chapter: sentence length is color-coded, two mentions of letter are underlined, Lidia is flagged, and a clock symbol appears beside the word clock" width="776"></a></p>

*Blue, green, and orange mark sentence lengths. Underlines point out the repeated “letter” and the “Lidia” variant. The clock comes from the Auto-symbols dictionary.*

### Clean up a manuscript

- **Typographer.** Run **Typographer: polish this note (or selection)** for quotes, dashes, ellipses, and punctuation. Use **Typographer: polish several notes…** to apply your chosen rules in bulk.
- **Slopspace exterminator.** Select **Clean this note** or **Scan the vault…** in its settings. Replace non-breaking and other selected spaces with regular spaces, or remove zero-width marks.

Both tools preview bulk edits so you can choose which notes to change. Keep backups on to undo the last run; notes edited after the preview are skipped.

## Build and install

Download the three plugin files from [GitHub Releases](https://github.com/whoisyonaa/authority/releases). To build them from source, use Node.js 22.13+ or 24:

```sh
npm ci --ignore-scripts
npm run check
```

Authority 1.1.1 requires Obsidian 1.13.0 or later for searchable, native settings. If your Obsidian is older, update it before installing this release.

1. With Obsidian closed, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/authority/`.
2. Reopen Obsidian and enable **Authority** under **Settings → Community plugins**.

Updating? Test in a copy of your vault first. Replace only those three files and keep `data.json`, `stats.json` and any backups.

## Privacy

Authority does not send note contents or usage analytics. It stores settings, writing statistics, and backups in your vault. Auto-symbols can load images from URLs you add, which contacts the hosts of those images. Use vault images or text symbols to keep the plugin offline.

[MIT license](LICENSE)
