import { DayStat, emptyDay } from "./stats";

export type JsonObject = Record<string, unknown>;
export const isPlain = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export interface StatsFile {
  v: 1;
  days: Record<string, DayStat>;
  hours: number[];
  files: { day: string; list: string[] };
  summary: { month: string; year: string };
}

const hours = () => new Array<number>(24).fill(0);
export const fresh = (): StatsFile => ({
  v: 1,
  days: {},
  hours: hours(),
  files: { day: "", list: [] },
  summary: { month: "", year: "" },
});

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Unrecognized statistics format");
}
function validDay(key: string): boolean {
  return (
    /^[1-9]\d{3}-\d{2}-\d{2}$/.test(key) && Number.isFinite(Date.parse(key)) && new Date(key).toISOString().slice(0, 10) === key
  );
}
const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
const validHours = (h: unknown): h is number[] => Array.isArray(h) && h.length === 24 && h.every(count);

/** Add defaults to known legacy fields. Never "repair" a malformed or newer file by erasing it. */
export function parseStats(source: string): StatsFile {
  const raw: unknown = JSON.parse(source);
  check(isPlain(raw) && (raw.v === undefined || raw.v === 1) && isPlain(raw.days));
  const out = { ...fresh(), ...raw, v: 1 } as StatsFile;
  check(validHours(out.hours));
  if (raw.files !== undefined) {
    check(isPlain(raw.files));
    out.files = { ...fresh().files, ...raw.files };
    check(
      typeof out.files.day === "string" &&
        (!out.files.day || validDay(out.files.day)) &&
        Array.isArray(out.files.list) &&
        out.files.list.every((p) => typeof p === "string"),
    );
  }
  if (raw.summary !== undefined) {
    check(isPlain(raw.summary));
    out.summary = { ...fresh().summary, ...raw.summary };
    check(typeof out.summary.month === "string" && typeof out.summary.year === "string");
  }
  for (const [key, data] of Object.entries(raw.days)) {
    check(validDay(key) && isPlain(data));
    const day = { ...emptyDay(), ...data };
    for (const field of Object.keys(emptyDay()) as (keyof DayStat)[]) check(count(day[field]));
    if (day.h !== undefined) check(validHours(day.h));
    out.days[key] = day;
  }
  return out;
}

/** At most one operation in flight, with latest-snapshot coalescing. Rejections do not poison the queue. */
export class SerialWriter<T> {
  private pending: { value: T } | null = null;
  private running: Promise<void> | null = null;
  constructor(private readonly write: (value: T) => Promise<void>) {}

  enqueue(value: T): Promise<void> {
    this.pending = { value };
    if (!this.running) this.running = Promise.resolve().then(() => this.drain());
    return this.running;
  }

  private async drain(): Promise<void> {
    try {
      while (this.pending) {
        const { value } = this.pending;
        this.pending = null;
        try {
          await this.write(value);
        } catch (error) {
          if (!this.pending) throw error;
        }
      }
    } finally {
      this.running = null;
    }
  }
}

interface Adapter {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
  process?(path: string, fn: (text: string) => string): Promise<string>;
}

/** Refuse stale writes (e.g. sync from another device). Keep a last known good copy. */
export class StatsStorage {
  private expected: string | null | undefined;
  private readonly writer = new SerialWriter<string>((text) => this.commit(text));
  constructor(
    private readonly io: Adapter,
    private readonly path: string,
  ) {}

  async read(): Promise<StatsFile> {
    this.expected = undefined;
    const text = (await this.io.exists(this.path)) ? await this.io.read(this.path) : null;
    const result = text === null ? fresh() : parseStats(text);
    this.expected = text;
    return result;
  }
  save(stats: StatsFile): Promise<void> {
    return this.writer.enqueue(JSON.stringify(stats));
  }
  private async commit(text: string): Promise<void> {
    const expected = this.expected;
    if (expected === undefined) throw new Error("Statistics not loaded");
    const verify = (value: string | null) => {
      if (value !== expected) throw new Error("Statistics changed outside Authority");
      return text;
    };
    if (expected !== null && this.io.process) {
      verify(await this.io.read(this.path));
      await this.io.write(this.path + ".bak", expected);
      await this.io.process(this.path, verify);
    } else {
      verify((await this.io.exists(this.path)) ? await this.io.read(this.path) : null);
      if (expected !== null) await this.io.write(this.path + ".bak", expected);
      await this.io.write(this.path, text);
    }
    this.expected = text;
  }
}
