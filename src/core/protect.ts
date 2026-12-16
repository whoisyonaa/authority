import { frontmatterEnd } from "./text";

export interface ProtectOptions {
  frontmatter: boolean;
  code: boolean;
  links: boolean;
  math: boolean;
}

export type Range = [number, number];

/**
 * Finds the parts of a note that text tools must never touch: code, frontmatter, math,
 * comments, links and addresses. Returns sorted, merged [from, to) ranges.
 */
export function findProtected(text: string, o: ProtectOptions): Range[] {
  const ranges: Range[] = [];
  const blocks: Range[] = [];
  const fmEnd = frontmatterEnd(text);
  if (fmEnd > 0 && o.frontmatter) blocks.push([0, fmEnd]);

  // ---- block level: fenced code, $$ math, line by line
  let pos = 0;
  let fence: { ch: string; len: number; start: number } | null = null;
  let mathStart = -1;
  const lines = text.split("\n");
  for (const line of lines) {
    const end = pos + line.length;
    if (pos >= fmEnd) {
      if (fence) {
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/.exec(line);
        if (close && close[1][0] === fence.ch && close[1].length >= fence.len) {
          if (o.code) blocks.push([fence.start, end]);
          fence = null;
        }
      } else if (mathStart >= 0) {
        if (line.includes("$$")) {
          if (o.math) blocks.push([mathStart, end]);
          mathStart = -1;
        }
      } else {
        const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
        if (open) fence = { ch: open[1][0], len: open[1].length, start: pos };
        else {
          const trimmed = line.trim();
          if (trimmed.startsWith("$$")) {
            if (trimmed.length > 2 && trimmed.indexOf("$$", 2) > 0) {
              if (o.math) blocks.push([pos, end]);
            } else mathStart = pos;
          }
        }
      }
    }
    pos = end + 1;
  }
  if (fence && o.code) blocks.push([fence.start, text.length]);
  if (mathStart >= 0 && o.math) blocks.push([mathStart, text.length]);

  // Text where block parts are blanked out, so inline patterns never match inside them.
  let work = text;
  if (blocks.length) {
    const parts: string[] = [];
    let last = 0;
    for (const [from, to] of blocks.slice().sort((a, b) => a[0] - b[0])) {
      if (from < last) continue;
      parts.push(text.slice(last, from), text.slice(from, to).replace(/[^\n]/g, " "));
      last = to;
    }
    parts.push(text.slice(last));
    work = parts.join("");
  }
  ranges.push(...blocks);

  const add = (re: RegExp, pick?: (m: RegExpExecArray) => Range) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(work)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      ranges.push(pick ? pick(m) : [m.index, m.index + m[0].length]);
    }
  };

  // Comments are always protected.
  add(/<!--[\s\S]*?-->/g);
  add(/%%[\s\S]*?%%/g);

  if (o.code) add(/(`+)(?!`)[^\n]+?\1(?!`)/g);
  if (o.math) add(/\$(?=\S)[^$\n]*?\S\$(?![\d$])/g);

  if (o.links) {
    add(/!?\[\[[^\]\n]*\]\]/g); // wikilinks and embeds
    // the (address) part of [text](address), text itself stays editable
    add(/\]\(((?:[^()\n]|\([^()\n]*\))*)\)/g, (m) => [m.index + 1, m.index + m[0].length]);
    add(/^\[[^\]\n]+\]:[ \t]*\S+.*$/gm); // reference definitions
    add(/\b(?:https?:\/\/|www\.)[^\s<>"'\])]+/g);
    if (work.includes("@")) {
      // Anchoring each potential address avoids quadratic retries on long runs.
      add(/(^|[^\w.+-])[\w.+-]+@[\w-]+\.[\w.-]+/g, m => [m.index + m[1].length, m.index + m[0].length]);
    }
    add(/<\/?[A-Za-z][^>\n]*>/g); // html tags and autolinks
  }

  return mergeRanges(ranges);
}

export function mergeRanges(ranges: Range[]): Range[] {
  const sorted = ranges.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Range[] = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else out.push([range[0], range[1]]);
  }
  return out;
}

/** Walks `ranges` alongside increasing positions. Call with non-decreasing `pos`. */
export function makeRangeCursor(ranges: Range[]): (pos: number) => boolean {
  let i = 0;
  return (pos) => {
    while (i < ranges.length && ranges[i][1] <= pos) i++;
    return i < ranges.length && ranges[i][0] <= pos;
  };
}

const OPEN = "\uE000";
const CLOSE = "\uE001";

/** Replaces protected ranges with short markers, so rules can run on plain text safely. */
export function maskRanges(text: string, ranges: Range[]): { masked: string; segments: string[] } {
  // Literal marker-shaped text must survive the round trip, too.
  const escapes: Range[] = [];
  const marker = /\uE000\d+\uE001/g;
  let hit: RegExpExecArray | null;
  while ((hit = marker.exec(text))) escapes.push([hit.index, hit.index + hit[0].length]);
  if (escapes.length) ranges = mergeRanges([...ranges, ...escapes]);
  const segments: string[] = [];
  const parts: string[] = [];
  let last = 0;
  for (const [from, to] of ranges) {
    parts.push(text.slice(last, from), `${OPEN}${segments.length}${CLOSE}`);
    segments.push(text.slice(from, to));
    last = to;
  }
  parts.push(text.slice(last));
  return { masked: parts.join(""), segments };
}

export function unmask(masked: string, segments: string[]): string {
  return masked.replace(/\uE000(\d+)\uE001/g, (_, index: string) => segments[Number(index)] ?? _);
}

/** A selection missing the delimiters of a protected region must not be transformed in isolation. */
export function splitsProtected(text:string,from:number,to:number,options:ProtectOptions):boolean {
  return findProtected(text,options).some(([a,b])=>a<to && b>from && (a<from || b>to));
}
