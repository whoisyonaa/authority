# Authority

**Write and revise fiction in Obsidian.** Set writing goals, spot repeats, and check the rhythm of a scene without leaving your draft.

Desktop and mobile · English and Russian · [Русская документация](README.ru.md)

![Dark writing panel beside a sample draft, with a daily word goal and a seven-day chart](docs/demo/writing-panel.webp)

## Use it

- **Track your writing.** Run **Open the writing panel** from the command palette. **Today** shows your goals; **History** has an activity calendar and month and year reports.
- **Check a scene.** Run **Analyze selection or note** for reading time, dialogue balance and sentence length.
- **Revise in place.** Highlight repeats, sentence lengths and inconsistent names. Clean up punctuation and spaces with a preview and backups for bulk edits. Display symbols beside names without changing the text.

Switch tools on or off in **Settings → Authority**.

<details>
<summary>See note analysis at phone width</summary>

![Light Note tab at phone width, showing reading time, dialogue balance and sentence length](docs/demo/note-analysis.webp)

</details>

*Previews use sample text in a browser test with Obsidian styles. Native Obsidian and physical devices have not been tested for 1.1.0.*

## Build and install

The manifest requires Obsidian 1.4.10 or later. Build from this repository with Node.js 22.13+ or 24:

```sh
npm ci --ignore-scripts
npm run check
```

With Obsidian closed, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/authority/`. Reopen Obsidian and enable **Authority** under **Settings → Community plugins**.

If you’re updating, test in a copy of your vault first. Replace only the three files above. Keep `data.json`, `stats.json` and any backups.

[MIT license](LICENSE)
