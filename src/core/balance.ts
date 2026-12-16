import { frontmatterEnd, sentenceSpans, wordsIn } from "./text";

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

export interface ReadingOptions {
  wpm: number;
  hyphenIsDialogue: boolean;
}

/** Split the work into chunks without storing an array of every paragraph or sentence. */
function* readNote(text: string, o: ReadingOptions): Generator<void, NoteStats> {
  let pos = frontmatterEnd(text);
  const stats: NoteStats = {
    words: 0,
    charsAll: text.length - pos,
    charsNoSpaces: 0,
    readingMinutes: 0,
    dialogueLines: 0,
    descriptionLines: 0,
    dialogueWords: 0,
    descriptionWords: 0,
    sentences: 0,
    avgSentence: 0,
    longestSentence: 0,
  };
  let fence: string | null = null;
  let work = 0;
  while (pos < text.length) {
    const end = text.indexOf("\n", pos);
    const raw = text.slice(pos, end === -1 ? text.length : end);
    pos = end === -1 ? text.length : end + 1;
    const line = raw.trim();
    stats.charsNoSpaces += line.replace(/\s+/g, "").length;
    const code = /^(`{3,}|~{3,})/.exec(line)?.[1];
    const structure = Boolean(fence || code || /^(#{1,6}\s|\||<|%%|---|\*\*\*|___|>\s*\[!)/.test(line));
    if (code) {
      if (!fence) fence = code;
      else if (code.startsWith(fence) && code.length === line.length) fence = null;
    }
    if (structure) stats.words += wordsIn(line);
    else if (line) {
      let words = 0;
      for (const { from, to } of sentenceSpans(line)) {
        const n = wordsIn(line.slice(from, to));
        if (n) {
          words += n;
          stats.sentences++;
          stats.longestSentence = Math.max(stats.longestSentence, n);
        }
        work += to - from;
        if (work >= 32768) {
          work = 0;
          yield;
        }
      }
      stats.words += words;
      if (words) {
        const dialogue = DIALOGUE_DASH.test(raw) || DIALOGUE_QUOTE.test(raw) || (o.hyphenIsDialogue && DIALOGUE_HYPHEN.test(raw));
        if (dialogue) {
          stats.dialogueLines++;
          stats.dialogueWords += words;
        } else {
          stats.descriptionLines++;
          stats.descriptionWords += words;
        }
      }
    }
    work += structure ? raw.length + 1 : 1;
    if (work >= 32768) {
      work = 0;
      yield;
    }
  }
  stats.avgSentence = stats.sentences ? (stats.dialogueWords + stats.descriptionWords) / stats.sentences : 0;
  stats.readingMinutes = stats.words / Math.max(60, o.wpm);
  return stats;
}

export function analyzeNote(text: string, o: ReadingOptions): NoteStats {
  const source = readNote(text, o);
  let step = source.next();
  while (!step.done) step = source.next();
  return step.value;
}

/** Yield to the UI and stop as soon as the view is replaced, closed or changed. */
export async function analyzeDeferred(text: string, o: ReadingOptions, stillCurrent: () => boolean): Promise<NoteStats | null> {
  const source = readNote(text, o);
  while (stillCurrent()) {
    const step = source.next();
    if (step.done) return step.value;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return null;
}
