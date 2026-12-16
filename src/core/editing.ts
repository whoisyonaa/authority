import { Text, Transaction } from "@codemirror/state";
import { wordsIn } from "./text";

const offsets = new WeakMap<Text, number>();

/** CodeMirror documents are immutable; the cache cannot retain a closed note. */
export function bodyStart(doc: Text): number {
  const cached = offsets.get(doc);
  if (cached !== undefined) return cached;
  let start = 0;
  if (doc.lines > 1 && doc.sliceString(0, 3) === "---" && /^---[ \t]*$/.test(doc.line(1).text)) {
    for (let n = 2; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (/^---[ \t]*$/.test(line.text)) {
        start = Math.min(doc.length, line.to + 1);
        break;
      }
    }
  }
  offsets.set(doc, start);
  return start;
}

interface Window {
  a: number;
  b: number;
  c: number;
  d: number;
}
export interface WritingDelta {
  words: number;
  chars: number;
  volume: number;
}

/**
 * Compare only changed runs, with four UTF-16 units of identical context either side.
 * A word boundary depends on at most two adjacent Unicode characters (apostrophe,
 * hyphen or a surrogate pair). Coalescing touching windows avoids double counting
 * in multi-cursor edits. Reclassifying YAML is the exceptional whole-body path.
 */
export function writingDelta(tr: Transaction, pasteLimit: number): WritingDelta | null {
  if (!tr.docChanged || tr.annotation(Transaction.remote)) return null;
  const pasted =
    tr.isUserEvent("input.paste") || tr.isUserEvent("paste") || tr.isUserEvent("drop") || tr.isUserEvent("input.drop");
  if (!pasted && !["input", "delete", "move", "undo", "redo"].some((kind) => tr.isUserEvent(kind))) return null;
  const before = tr.startState.doc;
  const after = tr.newDoc;
  let inserted = 0;
  let volume = 0;
  const spans: Window[] = [];
  tr.changes.iterChangedRanges((a, b, c, d) => {
    inserted += d - c;
    volume += b - a + d - c;
    const prev = spans[spans.length - 1];
    if (prev && a - prev.b <= 8) {
      prev.b = b;
      prev.d = d;
    } else spans.push({ a, b, c, d });
  });
  if (!spans.length || (pasted && pasteLimit > 0 && inserted > pasteLimit)) return null;
  const oldStart = bodyStart(before);
  const touchesHeader = spans[0].a <= oldStart || spans[0].a <= 3 || (oldStart === 0 && before.sliceString(0, 3) === "---");
  if (!touchesHeader) offsets.set(after, oldStart);
  const newStart = bodyStart(after);
  const chars = after.length - newStart - (before.length - oldStart);
  if (oldStart !== newStart || ((newStart || oldStart) && touchesHeader)) {
    const words = wordsIn(after.sliceString(newStart)) - wordsIn(before.sliceString(oldStart));
    return { words, chars, volume };
  }
  let words = 0;
  for (const { a, b, c, d } of spans) {
    words += wordsIn(after.sliceString(Math.max(newStart, c - 4), Math.min(after.length, d + 4)));
    words -= wordsIn(before.sliceString(Math.max(oldStart, a - 4), Math.min(before.length, b + 4)));
  }
  return { words, chars, volume };
}
