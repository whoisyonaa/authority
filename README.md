![Authority logo](docs/demo/authority.svg)

Authority 1.1.2 is an Obsidian plugin for drafting and revising fiction, with an English/Russian UI, desktop and mobile support, and Obsidian 1.13.0 or newer.

These are real Windows desktop Obsidian screens from one invented harbor draft project.

![Today](docs/demo/native-tracker-today.png)

*After 54 words were entered in the synthetic vault, the Today panel tracks them toward a 250-word daily target and also shows recent activity and longer goals.*

![Native draft with live pacing and repeat annotations](docs/demo/native-revision.png)

*The pacing view shows short sentences in blue, medium in green, and long in orange, while the Repeat checker underlines repeats of letter and tide without changing the text.*

![Writing panel Note tab with reading time and sentence statistics](docs/demo/native-writing.png)

*The same harbor draft opens in the Note tab with a reading time, a dialogue and narration split, and sentence length statistics.*

![Auto-symbols / Linguo shield](docs/demo/native-symbols-linguo.png)

*Two envelope symbols appear beside letter, and Meren is flagged against the configured Maren; neither changes the Markdown.*

![Typographer bulk preview modal before applying edits](docs/demo/native-bulk-preview.png)

*The preview proposes 9 fixes across two sample Markdown notes before any change, and users can uncheck rows and keep a backup.*

![Slopspace Exterminator](docs/demo/native-slopspace-result.png)

*Slopspace Exterminator command changed two non-breaking spaces into normal spaces and left the wording unchanged; the measured non-breaking-space count is 2 → 0.*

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

Authority 1.1.2 is now publicly released at [the release page](https://github.com/whoisyonaa/authority/releases/tag/1.1.2), providing main.js, manifest.json and styles.css; when updating, preserve data.json, stats.json and backups.

## Privacy and license

No analytics or transmission of note contents. Optional remote Auto-symbol images contact their host; local files or text symbols work offline.

License: [MIT](LICENSE). Russian documentation: [README.ru.md](README.ru.md).
