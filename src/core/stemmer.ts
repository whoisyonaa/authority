/** Small stemmers used to find words with a common root. */

const RU_VOWELS = "аеиоуыэюя";
const cache = new Map<string, string>();

const re = {
  perfective: /([ая])(в|вши|вшись)$|(ив|ивши|ившись|ыв|ывши|ывшись)$/,
  reflexive: /(с[яь])$/,
  adjective: /(ее|ие|ые|ое|ими|ыми|ей|ий|ый|ой|ем|им|ым|ом|его|ого|ему|ому|их|ых|ую|юю|ая|яя|ою|ею)$/,
  participle: /([ая])(ем|нн|вш|ющ|щ)$|(ивш|ывш|ующ)$/,
  verb: /([ая])(ла|на|ете|йте|ли|й|л|ем|н|ло|но|ет|ют|ны|ть|ешь|нно)$|(ила|ыла|ена|ейте|уйте|ите|или|ыли|ей|уй|ил|ыл|им|ым|ен|ило|ыло|ено|ят|ует|уют|ит|ыт|ены|ить|ыть|ишь|ую|ю)$/,
  noun: /(а|ев|ов|ие|ье|е|иями|ями|ами|еи|ии|и|ией|ей|ой|ий|й|иям|ям|ием|ем|ам|ом|о|у|ах|иях|ях|ы|ь|ию|ью|ю|ия|ья|я)$/,
  superlative: /(ейше|ейш)$/,
  derivational: /(ость|ост)$/,
};

/** Replaces a match with its kept first group (the preceding а/я), or removes it. Returns null if nothing matched. */
function strip(word: string, pattern: RegExp): string | null {
  const m = pattern.exec(word);
  if (!m) return null;
  return word.slice(0, m.index) + (m[1] && m[2] ? m[1] : "");
}

/** A compact version of the Snowball Russian algorithm. */
export function stemRu(input: string): string {
  const word = input.toLowerCase().replace(/ё/g, "е");
  const first = [...word].findIndex((c) => RU_VOWELS.includes(c));
  if (first < 0) return word;
  const head = word.slice(0, first + 1);
  let rv = word.slice(first + 1);

  // R1 / R2 on the whole word, needed for the "derivational" step.
  const regionAfter = (from: number): number => {
    for (let i = from + 1; i < word.length; i++) {
      if (!RU_VOWELS.includes(word[i]) && RU_VOWELS.includes(word[i - 1])) return i + 1;
    }
    return word.length;
  };
  const r2 = regionAfter(regionAfter(0) - 1);

  // Step 1
  let next = strip(rv, re.perfective);
  if (next !== null) rv = next;
  else {
    rv = strip(rv, re.reflexive) ?? rv;
    const adjective = (): string | null => {
      const adj = strip(rv, re.adjective);
      if (adj === null) return null;
      return strip(adj, re.participle) ?? adj;
    };
    next = adjective();
    if (next === null) next = strip(rv, re.verb);
    if (next === null) next = strip(rv, re.noun);
    if (next !== null) rv = next;
  }
  // Step 2
  if (rv.endsWith("и")) rv = rv.slice(0, -1);
  // Step 3
  const deriv = re.derivational.exec(rv);
  if (deriv && head.length + deriv.index >= r2) rv = rv.slice(0, deriv.index);
  // Step 4
  if (rv.endsWith("нн")) rv = rv.slice(0, -1);
  else {
    const sup = strip(rv, re.superlative);
    if (sup !== null) {
      rv = sup;
      if (rv.endsWith("нн")) rv = rv.slice(0, -1);
    } else if (rv.endsWith("ь")) rv = rv.slice(0, -1);
  }
  return head + rv;
}

/** A light English stemmer: enough to match "walk / walked / walking / walks". */
export function stemEn(input: string): string {
  let w = input.toLowerCase();
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) w = w.slice(0, -3) + "y";
  else if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us")) w = w.slice(0, -1);
  for (const suffix of ["ing", "edly", "ed", "ly", "ness", "er", "est"]) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 3) {
      w = w.slice(0, -suffix.length);
      if (/([^aeiou])\1$/.test(w)) w = w.slice(0, -1);
      break;
    }
  }
  if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
  return w;
}

/** Stem of a word in whichever script it is written in. Cached, because texts repeat words. */
export function stem(word: string): string {
  const key = word.toLowerCase();
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const result = /[\u0400-\u04FF]/.test(key) ? stemRu(key) : stemEn(key);
  if (cache.size > 20000) cache.clear();
  cache.set(key, result);
  return result;
}
