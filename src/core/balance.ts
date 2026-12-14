import { frontmatterEnd, splitSentences, wordsIn } from "./text";

export interface NoteStats {
  words: number;
  charsAll: number;
  charsNoSpaces: number;
  readingMinutes: number;
  dialogueLines: number;
  descriptionLines: number;
  dialogueWords: number;
  descriptionWords: number;
  sentences: number;
  avgSentence: number;
  longestSentence: number;
}

const DIALOGUE_DASH = /^\s*[—–―]\s?/;
const DIALOGUE_HYPHEN = /^\s*-\s+/;
const DIALOGUE_QUOTE = /^\s*["«“„]/;

/** A quick summary of a note: size, reading time, dialogue against description, sentence length. */
export function analyzeNote(text: string, o: { wpm: number; hyphenIsDialogue: boolean }): NoteStats {
  const body = text.slice(frontmatterEnd(text));
  const stats: NoteStats = {
    words: wordsIn(body),
    charsAll: body.length,
    charsNoSpaces: body.replace(/\s+/g, "").length,
    readingMinutes: 0,
    dialogueLines: 0,
    descriptionLines: 0,
    dialogueWords: 0,
    descriptionWords: 0,
    sentences: 0,
    avgSentence: 0,
    longestSentence: 0,
  };
  stats.readingMinutes = stats.words / Math.max(60, o.wpm);

  let inCode = false;
  let sentenceWords = 0;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode || !line) continue;
    // Headings, tables, rules, html, callout markers and comments are structure, not prose.
    if (/^(#{1,6}\s|\||<|%%|---|\*\*\*|___|>\s*\[!)/.test(line)) continue;

    const words = wordsIn(line);
    if (!words) continue;
    const isDialogue = DIALOGUE_DASH.test(raw) || DIALOGUE_QUOTE.test(raw) || (o.hyphenIsDialogue && DIALOGUE_HYPHEN.test(raw));
    if (isDialogue) {
      stats.dialogueLines++;
      stats.dialogueWords += words;
    } else {
      stats.descriptionLines++;
      stats.descriptionWords += words;
    }
    for (const span of splitSentences(line)) {
      const n = wordsIn(line.slice(span.from, span.to));
      if (!n) continue;
      stats.sentences++;
      sentenceWords += n;
      stats.longestSentence = Math.max(stats.longestSentence, n);
    }
  }
  stats.avgSentence = stats.sentences ? sentenceWords / stats.sentences : 0;
  return stats;
}
