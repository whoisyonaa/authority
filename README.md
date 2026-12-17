![Authority logo](docs/demo/authority.svg)

Authority 1.1.2 is an Obsidian plugin for drafting and revising fiction, with an English/Russian UI, desktop and mobile support, and Obsidian 1.13.0 or newer.

Screenshots use an invented letter-at-a-harbor draft captured in Windows desktop Obsidian.

![Native draft with live pacing and repeat annotations](docs/demo/native-revision.png)

*Revision: blue for short sentences, orange for long, green for medium; repeated words are underlined.*

![Writing panel Note tab with reading time and sentence statistics](docs/demo/native-writing.png)

*Writing panel Note tab with reading and sentence stats.*

![Typographer bulk preview modal before applying edits](docs/demo/native-bulk-preview.png)

*Typographer bulk preview before applying edits.*

## Modules

- **Writing tracker:** goals, recent activity, and note metrics including reading time, dialogue/narration, and sentence length.
- **Pacing view:** colors short, medium, and long sentences.
- **Repeat checker:** near repeats and filler.
- **Linguo shield:** name variants, mixed Cyrillic/Latin, and optional Russian е/ё.
- **Auto-symbols:** a user dictionary overlays symbols beside terms without writing to the note.
- **Typographer:** quotes, punctuation, and spaces.
- **Slopspace Exterminator:** selected unusual spaces and zero-width marks.

## Use

Preview changes and uncheck any notes you do not want included; when applying, the plugin skips notes edited since the preview. Backups allow you to undo if they are enabled.

Commands include `Open the writing panel`, `Analyze selection or note`, and `Typographer: polish several notes…`. Settings are under Settings → Authority.

## Install and update

Build 1.1.2 from source:

1. Use Node.js 22.13+ or 24.
2. Run `npm ci --ignore-scripts`.
3. Run `npm run check`.
4. With Obsidian closed, copy `main.js`, `manifest.json`, and `styles.css` to `<vault>/.obsidian/plugins/authority/`.

5. After copying the plugin files with Obsidian closed, reopen Obsidian and enable Authority in Settings → Community plugins.

Version 1.1.2 is on main, not an independently published GitHub release. To update, replace only the three plugin files listed above and keep data.json, stats.json, and backups.

## Privacy and license

No analytics or transmission of note contents. Optional remote Auto-symbol images contact their host; local files or text symbols work offline.

License: [MIT](LICENSE). Russian documentation: [README.ru.md](README.ru.md).
