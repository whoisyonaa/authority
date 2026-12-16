import { analyzeDeferred, analyzeNote } from "../src/core/balance";
import { fingerprint, replaceIfCurrent } from "../src/core/checkpoint";
import test from "node:test";
import { webcrypto } from "node:crypto";
import assert from "node:assert/strict";
import { dayKey, summarize, emptyDay, startOfWeek, computeStreak, addDays, daysInMonth, addMonths } from "../src/core/stats";
import { frontmatterEnd, countWords, countChars } from "../src/core/text";
import { maskRanges, unmask, splitsProtected, findProtected } from "../src/core/protect";
import { mergeSettings, DEFAULT_SETTINGS } from "../src/core/preferences";
import { fresh, parseStats, StatsStorage, SerialWriter } from "../src/core/storage";
import { EditorState, Transaction } from "@codemirror/state";
import { writingDelta } from "../src/core/editing";

test("local day rollover respects both DST transitions", () => {
  assert.equal(dayKey(new Date(2026, 2, 8, 4, 0), 4), "2026-03-08");
  assert.equal(dayKey(new Date(2026, 10, 1, 3, 30), 4), "2026-10-31");
});
test("the year chart and best day honour the metric, even on an empty day", () => {
  const days = { "2026-02-28": { ...emptyDay(), w: 8, c: 80 }, "2026-03-01": emptyDay() };
  assert.equal(summarize(days, "2026-01-01", "2026-03-01", "chars", 50).months["2026-02"], 80);
  assert.equal(summarize(days, "2026-03-01", "2026-03-01", "words", 50).bestDay, null);
});
test("empty frontmatter does not swallow later horizontal rules", () => {
  assert.equal(frontmatterEnd("---\n---\nHello\n---\n"), 8);
});
test("literal private-use markers survive protection", () => {
  const text = "abc \uE0000\uE001 xyz";
  const { masked, segments } = maskRanges(text, [[0, 3]]);
  assert.equal(unmask(masked, segments), text);
});

test("legacy preferences are idempotent and preserve custom keys and arrays by value", () => {
  const input = {
    version: 1,
    other: { x: 1 },
    tracker: { goals: { weekly: 2700, stretch: 12 }, daysOff: [0, 6] },
    symbols: { entries: [{ id: "q", terms: ["Феликс"], icon: "♙", extra: true }] },
  };
  const first = mergeSettings(input);
  assert.deepEqual(mergeSettings(first), first);
  assert.deepEqual(first.tracker.goals, { daily: 0, weekly: 2700, monthly: 0, yearly: 0, stretch: 12 });
  assert.deepEqual(first.symbols.entries, input.symbols.entries);
  assert.equal(Reflect.get(first, "other").x, 1);
  first.tracker.daysOff.push(4);
  assert.equal(input.tracker.daysOff.length, 2);
  assert.deepEqual(mergeSettings(null), DEFAULT_SETTINGS);
});
test("settings refuse newer, malformed or unsafe shapes", () => {
  for (const value of [
    { version: 3 },
    { tracker: null },
    { symbols: { entries: [{}] } },
    { lastBatch: { stamp: "..", files: [] } },
  ])
    assert.throws(() => mergeSettings(value));
});
test("legacy statistics retain nested fields and gain missing counters", () => {
  const input = { days: { "2024-02-29": { w: 10, extra: 4 } }, plugins: { a: true }, files: { day: "", list: [], x: 0 } };
  const stats = parseStats(JSON.stringify(input));
  assert.deepEqual(stats.days["2024-02-29"], { ...emptyDay(), w: 10, extra: 4 });
  assert.equal(Reflect.get(stats, "plugins").a, true);
  assert.deepEqual(parseStats(JSON.stringify(stats)), stats);
  for (const s of ["{", "null", '{"v":2,"days":{}}', '{"days":{"2026-02-30":{}}}', '{"days":{"2026-01-01":{"w":-1}}}'])
    assert.throws(() => parseStats(s));
});
test("read errors, invalid JSON and sync conflicts never overwrite stats.json", async () => {
  const files = new Map([["stats", "{"]]);
  const io = {
    exists: async (k: string) => files.has(k),
    read: async (k: string) => files.get(k)!,
    write: async (k: string, v: string) => {
      files.set(k, v);
    },
  };
  const store = new StatsStorage(io, "stats");
  await assert.rejects(store.read());
  await assert.rejects(store.save(fresh()));
  assert.equal(files.get("stats"), "{");
  const original = JSON.stringify(fresh());
  files.set("stats", original);
  const loaded = await store.read();
  loaded.hours[5] = 20;
  await store.save(loaded);
  assert.equal(files.get("stats.bak"), original);
  files.set("stats", "external");
  await assert.rejects(store.save(loaded));
  assert.equal(files.get("stats"), "external");
});
test("serialized snapshots coalesce while a slow write is in flight and can retry", async () => {
  const writes: number[] = [];
  let busy = false;
  const q = new SerialWriter<number>(async (n) => {
    assert.equal(busy, false);
    busy = true;
    await new Promise((res) => setTimeout(res, 2));
    writes.push(n);
    busy = false;
    if (n === 4) throw Error("offline");
  });
  const one = q.enqueue(1);
  await Promise.resolve();
  await Promise.all([one, q.enqueue(2), q.enqueue(3)]);
  await assert.rejects(q.enqueue(4));
  await q.enqueue(5);
  assert.deepEqual(writes, [1, 3, 4, 5]);
});
test("incremental counting agrees with full text on 800 seeded mixed-language edits", () => {
  let state = EditorState.create({ doc: "---\nname: Magda\n---\n— Пора домой. Don't stop. Как-то так. 𐐀a𐐀га." });
  let seed = 18;
  const random = (n: number) => (seed = (seed * 1664525 + 1013904223) >>> 0) % n;
  const samples = ["раз", "o'reilly", "-", "\n", "'", "𐐀", "hello", " ", "---\n", "ёж"];
  for (let i = 0; i < 800; i++) {
    const from = random(state.doc.length + 1);
    const to = Math.min(state.doc.length, from + random(5));
    const tr = state.update({ changes: { from, to, insert: samples[random(samples.length)] }, userEvent: "input.type" });
    const before = state.doc.toString(),
      after = tr.newDoc.toString();
    const delta = writingDelta(tr, 0)!;
    assert.equal(delta.words, countWords(after) - countWords(before), `edit ${i}`);
    assert.equal(delta.chars, countChars(after).all - countChars(before).all);
    state = tr.state;
  }
});
test("multi-cursor, remote, non-user and pasted changes are independent", () => {
  const state = EditorState.create({ doc: "don't stop here" });
  const changes = [
    { from: 2, insert: " " },
    { from: 5, insert: " now" },
  ];
  assert.equal(writingDelta(state.update({ changes, userEvent: "input.type" }), 0)?.words, 2);
  assert.equal(writingDelta(state.update({ changes, userEvent: "input.paste" }), 4), null);
  assert.equal(writingDelta(state.update({ changes, userEvent: "input", annotations: Transaction.remote.of(true) }), 0), null);
  assert.equal(writingDelta(state.update({ changes }), 0), null);
});
test("250 keystrokes at the end of a 2.5M-character unwrapped paragraph", () => {
  let state = EditorState.create({ doc: "text ".repeat(500000) });
  let count = 0;
  for (let i = 0; i < 250; i++) {
    const tr = state.update({ changes: { from: state.doc.length, insert: "а " }, userEvent: "input.type" });
    count += writingDelta(tr, 0)!.words;
    state = tr.state;
  }
  assert.equal(count, 250);
});

test("week starts, leap years and month boundaries", () => {
  assert.equal(daysInMonth("2024-02"), 29);
  assert.equal(addDays("2024-02-28", 1), "2024-02-29");
  assert.equal(addMonths("2025-01", -1), "2024-12");
  assert.equal(startOfWeek("2026-12-13", true), "2026-12-07");
  assert.equal(startOfWeek("2026-12-13", false), "2026-12-13");
});
test("a rest day and a freeze protect the streak without adding to it", () => {
  const stat = { ...emptyDay(), w: 10 };
  const days = { "2026-01-01": stat, "2026-01-02": stat, "2026-01-05": stat };
  const result = computeStreak(days, "2026-01-06", {
    threshold: 10,
    metric: "words",
    isOff: (key) => key === "2026-01-03",
    freezeEvery: 2,
    maxFreezes: 1,
  });
  assert.deepEqual(result, { streak: 3, best: 3, freezes: 0, frozen: ["2026-01-04"], todayDone: false, remaining: 10 });
});
test("note analysis separates dialogue, prose and markup, excludes YAML and supports empty notes", () => {
  const options = { wpm: 180, hyphenIsDialogue: false };
  const body = "---\ntitle: Old\n---\n## Entry\n— Good morning!\nДоброе утро. И снова дождь.\n```text\nfoo\n```";
  const report = analyzeNote(body, options);
  assert.equal(report.words, countWords(body));
  assert.equal(report.charsAll, countChars(body).all);
  assert.equal(report.charsNoSpaces, countChars(body).noSpaces);
  assert.equal(report.dialogueWords, 2);
  assert.equal(report.descriptionWords, 5);
  assert.equal(report.sentences, 3);
  assert.equal(report.longestSentence, 3);
  assert.equal(analyzeNote("", options).words, 0);
  assert.equal(analyzeNote("- line", { ...options, hyphenIsDialogue: true }).dialogueLines, 1);
});
test("large note analysis yields and cancels cleanly", async () => {
  const text = "На улице шёл дождь.\n— Идём домой?\n".repeat(10000);
  const options = { wpm: 150, hyphenIsDialogue: false };
  let turns = 0;
  const yieldToTest = () => Promise.resolve();
  const complete = await analyzeDeferred(text, options, () => {
    turns++;
    return true;
  }, yieldToTest);
  assert(complete && complete.words === 60000 && complete.dialogueWords === 20000);
  assert(turns > 2);
  turns = 0;
  assert.equal(await analyzeDeferred(text, options, () => ++turns < 3, yieldToTest), null);
});
test("partial selections respect a code fence, links, comments, YAML, formula and HTML boundaries", () => {
  const text = "---\ntitle: NAME\n---\n```\ninside code\n```\n[[Link]] %%private%% $money$ <span>ok</span> a@b.co";
  for (const token of ["NAME", "inside", "Link", "private", "money", "span", "b.co"]) {
    const pos = text.indexOf(token);
    assert(splitsProtected(text, pos, pos + token.length, DEFAULT_SETTINGS.protect), token);
  }
  assert(!splitsProtected(text, 0, text.length, DEFAULT_SETTINGS.protect));
  assert.equal(findProtected("x".repeat(300000) + " t@example.org", DEFAULT_SETTINGS.protect).length, 1);
});
test("atomic file guard rejects a concurrent author edit", async () => {
  let body = "original";
  const vault = { read: async () => body, process: async (_file: string, fn: (value: string) => string) => (body = fn(body)) };
  assert.equal(await replaceIfCurrent(vault, "a", "original", "formatted"), true);
  body = "author revised";
  assert.equal(await replaceIfCurrent(vault, "a", "formatted", "original"), false);
  assert.equal(body, "author revised");
  assert.notEqual(await fingerprint(body), await fingerprint("original"));
});
test("fingerprints keep verified and legacy-fallback backups comparable", async () => {
  const hash = await fingerprint("abc", undefined, webcrypto.subtle);
  assert.equal(hash, "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const oldFallback = await fingerprint("abc");
  assert.match(oldFallback, /^local:/);
  assert.equal(await fingerprint("abc", oldFallback, webcrypto.subtle), oldFallback);
});
test("an adapter-level sync conflict does not modify the primary or previous backup", async () => {
  const store = new Map([
    ["stats", JSON.stringify(fresh())],
    ["stats.bak", "old backup"],
  ]);
  const storage = new StatsStorage(
    {
      exists: async (k) => store.has(k),
      read: async (k) => store.get(k)!,
      write: async (k, v) => {
        store.set(k, v);
      },
      process: async (k, fn) => {
        const value = fn(store.get(k)!);
        store.set(k, value);
        return value;
      },
    },
    "stats",
  );
  const stats = await storage.read();
  store.set("stats", "remote");
  await assert.rejects(storage.save(stats));
  assert.equal(store.get("stats"), "remote");
  assert.equal(store.get("stats.bak"), "old backup");
});
