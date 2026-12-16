<h1 align="center"><img src="docs/demo/authority.svg" alt="Authority" width="1040"></h1>

<p align="center"><strong>Write and revise fiction in Obsidian.</strong><br>
Set writing goals, spot repeats, and check the rhythm of a scene without leaving your draft.</p>

<p align="center"><a href="#build-and-install">Build and install</a> · <a href="README.ru.md">Русская документация</a></p>

## The writing workspace

<p align="center">
  <a href="docs/demo/writing-panel.webp"><img src="docs/demo/writing-panel.webp" alt="Desktop writing panel: daily word goal, seven-day chart and progress for the week and month" width="564"></a>
  <a href="docs/demo/note-analysis.webp"><img src="docs/demo/note-analysis.webp" alt="Note analysis at phone width: word count, reading time, dialogue balance and sentence length" width="210"></a>
</p>

*Browser previews with sample text and Obsidian styles. Version 1.1.0 has not been tested in native Obsidian or on physical devices.*

## In the editor

- **Track your writing.** Run **Open the writing panel** from the command palette. **Today** shows your goals; **History** has an activity calendar and monthly and yearly reports.
- **Check a scene.** Run **Analyze selection or note** for reading time, dialogue balance and sentence length.
- **Revise in place.** Highlight repeats, sentence lengths and inconsistent names. Fix punctuation and spaces with previews and backups for bulk edits. Display symbols beside names without changing the text.

Tools can be switched on or off in **Settings → Authority**. The interface supports English and Russian on desktop and mobile.

## Build and install

The manifest requires Obsidian 1.4.10 or later. Use Node.js 22.13+ or 24:

```sh
npm ci --ignore-scripts
npm run check
```

1. With Obsidian closed, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/authority/`.
2. Reopen Obsidian and enable **Authority** under **Settings → Community plugins**.

Updating? Test in a copy of your vault first. Replace only those three files and keep `data.json`, `stats.json` and any backups.

[MIT license](LICENSE)
