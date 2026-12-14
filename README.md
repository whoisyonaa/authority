# Authority

**A toolkit for authors and fiction writers.** Seven independent modules for typography, repeats, name consistency, rhythm, symbols, writing statistics and safe bulk cleanup. Works on desktop and on phones, and speaks English and Russian.

![Obsidian](https://img.shields.io/badge/Obsidian-1.4.10%2B-7C3AED?logo=obsidian&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)
![Mobile Ready](https://img.shields.io/badge/Mobile-Ready-blue)

Русская версия: [README.ru.md](README.ru.md)

## Modules

Every module can be switched off completely in **Settings → Authority**. A disabled module does nothing and leaves your notes untouched.

| Module | What it does |
| --- | --- |
| **Slopspace exterminator** | Replaces non-breaking spaces with ordinary ones, in one note or the whole vault, with a preview, a backup and an undo. |
| **Typographer** | Proper quotes, dashes, spaces and punctuation. Every rule is a checkbox. |
| **Auto-symbols** | Shows a flag, emblem or icon next to chosen words without changing the note's text. |
| **Repeat checker** | Highlights repeated and related words that stand too close together, plus filler words. |
| **Writing tracker** | Daily statistics, goals, streak with freezes and days off, heatmap, time of day, month and year reports, and a summary of the open note. |
| **Linguo shield** | Finds mixed Cyrillic/Latin letters, misspelled names and inconsistent е/ё. |
| **Pacing view** | Colours sentences by length so the rhythm of a scene is visible at a glance. |

## Languages

The interface follows the language of Obsidian (Russian or English; anything else shows English). You can also pick the language manually in the settings. Command names follow a language change after Obsidian restarts.

## Safe bulk changes

Two modules can change many notes at once (Slopspace exterminator and Typographer). They share the same safety net:

1. **Scan first.** Nothing is changed until you have seen how many notes and changes are involved.
2. **Untick what you don't want.** Every note is listed with its number of changes.
3. **Extra confirmation** for whole-vault runs.
4. **Protected parts.** Fenced code, inline code, comments, properties, formulas, wikilinks, link targets, URLs, e-mails and HTML tags are never touched. Each group can be switched in the settings.
5. **Backup and undo.** The original text of every changed note is saved in the plugin folder, and **Undo the last bulk change** (in the settings) restores it. Only the latest runs are kept.
6. **Excluded folders** are skipped.

The open note is changed in the editor itself, so **Ctrl+Z** works.

## Typographer rules

Quotes (Russian «guillemets» with „nested“ ones, or English “curly” ones, chosen automatically by script), `--` to `—`, spaced hyphen to `—`, `...` to `…`, extra spaces, space before punctuation, missing space after punctuation, doubled punctuation, spaces inside brackets and quotes, trailing spaces and extra blank lines. Lines with unpaired quotes are skipped rather than guessed. Markdown line breaks (two trailing spaces), task boxes `[ ]`, tables, list markers and `![[embeds]]` are safe.

## Auto-symbols

Build a dictionary of words and pictures: **Settings → Authority → Auto-symbols**. A picture can be a vault image (png, svg, jpg, webp, gif), a web link or plain text such as an emoji. `Росси*` matches any ending. Each entry may have its own position and size.

You can also edit the whole dictionary as text, one entry per line:

```
Россия, РФ, Росси* = Flags/ru.svg ; before ; 1.3
France = 🇫🇷
```

Symbols are drawn by the editor and the reader, never written into the note. The symbol box is one line high and cannot grow wider than a few characters, so it does not stretch lines or spill out of a table cell. Limits worth knowing: in Live Preview, table cells are drawn by Obsidian itself; symbols appear there if Obsidian applies plugin extensions to cell editors, and always appear in reading view.

## Repeat checker

Highlights identical words, words with a common root (Russian and English), and filler words from your own list, within a radius you choose. Short words, capitalised words (names) and a list of exceptions are skipped. Switch it on and off while writing from the ribbon, the command palette or a hotkey. Highlighting is never saved to the file.

## Writing tracker

Open it with the **pen** ribbon button or the command **Open the writing panel**.

- **Counts** words and characters written and removed (net growth and the volume of typing), notes changed and notes created, by the device's local time. A new day may start at a later hour for night writers.
- **Goals** for the day, week, month and year.
- **Streak** with days off (weekdays and specific dates) and **freezes**, which you earn by writing and which save the streak if you miss a day.
- **Heatmap** of the last 12 months or any year.
- **Statistics** for today, this week, month, year and all time, plus averages and best day.
- **Time of day** chart: when you write most.
- **Month and year reports** appear when a month or a year ends.
- **Open note**: words, characters with and without spaces, reading time, dialogue against description (lines starting with a dash or a quote), and sentence length.

Statistics live in a small `stats.json` file in the plugin folder. Per-day hourly detail is kept for 120 days, older days keep their totals. Changes that come from outside the editor (sync, other plugins) are not counted as your writing.

## Linguo shield

- **Mixed letters:** a Latin `a` inside a Russian word, or the other way round, with one-tap fixes.
- **Name consistency:** a name or term that differs by one or two letters from the dictionary (Auto-symbols words and your own list) is flagged. Inflected forms are accepted.
- **е/ё:** optional, based on a compact built-in list of common words (you can add your own). Modes: stay consistent, always ё, never ё.

Tap a highlighted word (long-press on a phone) and pick the fix from the menu.

## Pacing view

Short, medium and long sentences get different colours; thresholds in words and colours for the light and dark theme are configurable.

## Installation

### BRAT

1. Install and enable **BRAT** from Community Plugins.
2. Choose **Add beta plugin** and enter `whoisyonaa/authority`.
3. Enable **Authority**.

### Manual

1. Download `main.js`, `manifest.json` and `styles.css` from the latest [release](https://github.com/whoisyonaa/authority/releases).
2. Copy them to `<vault>/.obsidian/plugins/authority/`.
3. Reload Obsidian and enable the plugin.

### Build from source

```bash
npm i && npm run build
```

## Notes on performance and privacy

- Highlights analyse only the part of the note on screen, plus a small margin.
- The plugin makes no network requests and has no runtime dependencies.
- It uses no desktop-only APIs and no lookbehind regular expressions, so it runs on phones, including older iOS versions.

## License

[MIT](LICENSE)
