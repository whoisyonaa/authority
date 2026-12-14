/** Text helpers shared by every module. No lookbehind regexes anywhere: older iOS webviews reject them. */

export const WORD_COUNT_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
export const LETTERS_RE = /[\p{L}\p{M}]+/gu;
const CYRILLIC = /[\u0400-\u04FF]/;
const LATIN = /[A-Za-z\u00C0-\u024F]/;

export interface Span {
  from: number;
  to: number;
}

/** Length of the YAML frontmatter block at the very start of a note, or 0. */
export function frontmatterEnd(text: string): number {
  if (!text.startsWith("---")) return 0;
  const match = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return match ? match[0].length : 0;
}

export function countWords(text: string): number {
  const body = text.slice(frontmatterEnd(text));
  const found = body.match(WORD_COUNT_RE);
  return found ? found.length : 0;
}

export function countChars(text: string): { all: number; noSpaces: number } {
  const body = text.slice(frontmatterEnd(text));
  return { all: body.length, noSpaces: body.replace(/\s+/g, "").length };
}

export function isCyrillic(ch: string): boolean {
  return CYRILLIC.test(ch);
}

export function isLatin(ch: string): boolean {
  return LATIN.test(ch);
}

/** "cyr" or "lat" depending on which script dominates the text, or "none". */
export function dominantScript(text: string): "cyr" | "lat" | "none" {
  let cyr = 0;
  let lat = 0;
  for (const ch of text) {
    if (CYRILLIC.test(ch)) cyr++;
    else if (LATIN.test(ch)) lat++;
  }
  if (!cyr && !lat) return "none";
  return cyr >= lat ? "cyr" : "lat";
}

// ---------------------------------------------------------------- sentences

const ABBREVIATIONS = new Set([
  "т", "д", "п", "е", "к", "г", "гг", "см", "им", "ср", "напр", "рис", "табл", "стр", "англ", "лат", "тыс", "млн", "млрд",
  "mr", "mrs", "ms", "dr", "st", "vs", "etc", "eg", "ie", "no", "jr", "sr", "prof",
]);

/** True if the dot after `word` probably belongs to an abbreviation or an initial. */
function isAbbreviation(word: string): boolean {
  if (!word) return false;
  if (word.length === 1 && word === word.toUpperCase() && word !== word.toLowerCase()) return true; // initials: "А. С. Пушкин"
  return ABBREVIATIONS.has(word.toLowerCase());
}

const SENTENCE_END_RE = /[.!?…]+["»”’)\]]*(?=\s|$)/g;

/** Splits one line (paragraph) into sentence spans, relative to the start of `line`. */
export function splitSentences(line: string): Span[] {
  const spans: Span[] = [];
  let start = 0;
  SENTENCE_END_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_END_RE.exec(line)) !== null) {
    const end = match.index + match[0].length;
    if (match[0].startsWith(".") && match[0].length === 1) {
      const before = line.slice(start, match.index).match(/([\p{L}]+)$/u);
      if (before && isAbbreviation(before[1])) continue;
    }
    pushSpan(line, spans, start, end);
    start = end;
  }
  pushSpan(line, spans, start, line.length);
  return spans;
}

function pushSpan(line: string, spans: Span[], from: number, to: number): void {
  while (from < to && /\s/.test(line[from])) from++;
  while (to > from && /\s/.test(line[to - 1])) to--;
  if (to > from) spans.push({ from, to });
}

export function wordsIn(text: string): number {
  const found = text.match(WORD_COUNT_RE);
  return found ? found.length : 0;
}

// ---------------------------------------------------------------- distance

/** Levenshtein distance, giving up early. Returns max + 1 when the distance is larger than `max`. */
export function levenshtein(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = new Array<number>(b.length + 1);
  let cur = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function hexToRgba(hex: string, alpha: number): string {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return `rgba(255, 200, 0, ${alpha})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Splits a list typed into a text box: one item per line or comma-separated. */
export function parseList(value: string): string[] {
  return value
    .split(/[\n,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[\p{L}\p{N}_]/u.test(ch);
}

/** One regex for a list of words and phrases. Spaces match any run of whitespace. Null for an empty list. */
export function phraseRegex(phrases: string[]): RegExp | null {
  const parts = phrases
    .map((p) => p.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((p) => escapeRegExp(p).replace(/\s+/g, "\\s+"));
  if (!parts.length) return null;
  return new RegExp(`(?:${parts.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
}

export function startsUpper(word: string): boolean {
  const first = word[0];
  return !!first && first !== first.toLowerCase();
}
