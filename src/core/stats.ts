/** Pure statistics helpers: dates, streaks, sums. Kept free of Obsidian so they are easy to test. */

export interface DayStat {
  /** words written / removed */
  w: number;
  wd: number;
  /** characters written / removed */
  c: number;
  cd: number;
  /** edit volume: every typed or deleted character */
  ev: number;
  /** notes created, notes changed */
  cr: number;
  ed: number;
  /** edit volume per local hour */
  h?: number[];
}

export const emptyDay = (): DayStat => ({ w: 0, wd: 0, c: 0, cd: 0, ev: 0, cr: 0, ed: 0 });

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-03-14" for the local day of `date`. With startHour = 4, 02:30 still belongs to the day before. */
export function dayKey(date: Date, startHour = 0): string {
  const shifted = new Date(date);
  // Compare wall time, not elapsed milliseconds: DST creates 23- and 25-hour days.
  if (date.getHours() < startHour) shifted.setDate(date.getDate() - 1);
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
}

function parts(key: string): [number, number, number] {
  const [y, m, d] = key.split("-").map(Number);
  return [y, m, d];
}

export function addDays(key: string, n: number): string {
  const [y, m, d] = parts(key);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** 0 = Sunday ... 6 = Saturday */
export function weekday(key: string): number {
  const [y, m, d] = parts(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

export function startOfWeek(key: string, mondayFirst: boolean): string {
  const wd = weekday(key);
  const back = mondayFirst ? (wd + 6) % 7 : wd;
  return addDays(key, -back);
}

export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

export type Metric = "words" | "chars";
export const metricOf = (day: DayStat | undefined, metric: Metric): number => (day ? (metric === "words" ? day.w : day.c) : 0);

export interface Summary extends DayStat {
  activeDays: number;
  bestDay: { key: string; value: number } | null;
  goalDays: number;
  hours: number[];
  /** Selected metric per calendar month inside the range, for year charts. */
  months: Record<string, number>;
}

/** Totals for every day from `from` to `to` (inclusive keys). */
export function summarize(days: Record<string, DayStat>, from: string, to: string, metric: Metric, dailyGoal: number): Summary {
  const sum: Summary = {
    ...emptyDay(),
    activeDays: 0,
    bestDay: null,
    goalDays: 0,
    hours: new Array<number>(24).fill(0),
    months: {},
  };
  for (const key of Object.keys(days)) {
    if (key < from || key > to) continue;
    const d = days[key];
    sum.w += d.w;
    sum.wd += d.wd;
    sum.c += d.c;
    sum.cd += d.cd;
    sum.ev += d.ev;
    sum.cr += d.cr;
    sum.ed += d.ed;
    const value = metricOf(d, metric);
    if (d.w > 0 || d.c > 0 || d.ev > 0) sum.activeDays++;
    if (value > 0 && (!sum.bestDay || value > sum.bestDay.value || (value === sum.bestDay.value && key < sum.bestDay.key)))
      sum.bestDay = { key, value };
    if (dailyGoal > 0 && value >= dailyGoal) sum.goalDays++;
    d.h?.forEach((v, i) => (sum.hours[i] += v));
    const ym = key.slice(0, 7);
    sum.months[ym] = (sum.months[ym] ?? 0) + value;
  }
  return sum;
}

export interface StreakOptions {
  /** Minimum of the metric for a day to count. */
  threshold: number;
  metric: Metric;
  isOff: (key: string) => boolean;
  /** Earn one freeze every N counted days (0 = never). */
  freezeEvery: number;
  maxFreezes: number;
}

export interface StreakResult {
  streak: number;
  best: number;
  freezes: number;
  /** Days that were saved by a freeze. */
  frozen: string[];
  todayDone: boolean;
  /** How much more is needed today to keep the streak going. */
  remaining: number;
}

/**
 * Walks through history day by day. A day off neither adds to the streak nor breaks it. A missed day
 * breaks it, unless a freeze is available. Freezes are earned by writing, up to a limit.
 */
export function computeStreak(days: Record<string, DayStat>, today: string, o: StreakOptions): StreakResult {
  const keys = Object.keys(days).sort();
  const todayValue = metricOf(days[today], o.metric);
  const result: StreakResult = {
    streak: 0,
    best: 0,
    freezes: 0,
    frozen: [],
    todayDone: todayValue >= o.threshold,
    remaining: Math.max(0, o.threshold - todayValue),
  };
  if (!keys.length) return result;

  let streak = 0;
  let best = 0;
  let freezes = 0;
  const frozen: string[] = [];
  for (let d = keys[0]; d <= today; d = addDays(d, 1)) {
    if (metricOf(days[d], o.metric) >= o.threshold) {
      streak++;
      best = Math.max(best, streak);
      if (o.freezeEvery > 0 && streak % o.freezeEvery === 0) freezes = Math.min(o.maxFreezes, freezes + 1);
    } else if (o.isOff(d) || d === today) {
      // Rest day, or today is not over yet: nothing changes.
    } else if (freezes > 0) {
      freezes--;
      frozen.push(d);
    } else streak = 0;
  }
  return { ...result, streak, best, freezes, frozen };
}

/** Heatmap level 0..4. With a goal, levels are shares of it; otherwise shares of the busiest day. */
export function level(value: number, goal: number, max: number): number {
  if (value <= 0) return 0;
  const reference = goal > 0 ? goal : max;
  if (reference <= 0) return 1;
  return Math.min(4, Math.max(1, Math.ceil((value / reference) * 4)));
}
