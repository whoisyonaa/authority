import type { ProtectOptions } from "./protect";
import { DEFAULT_IGNORE, DEFAULT_STOP } from "../data/wordlists";
import { isPlain, JsonObject } from "./storage";

export type ModuleId = "nbsp" | "typograph" | "symbols" | "tautology" | "tracker" | "linguo" | "pacing";
export type LangMode = "auto" | "en" | "ru";

export interface SymbolEntry {
  id: string;
  /** Words that trigger the symbol. A trailing * matches any ending: "Росси*". */
  terms: string[];
  /** A vault path, a web link to an image, or plain text such as an emoji. */
  icon: string;
  position?: "before" | "after";
  /** Size relative to the text, e.g. 1.2 = 120%. */
  size?: number;
}

export interface TrackerGoals {
  daily: number;
  weekly: number;
  monthly: number;
  yearly: number;
}

export interface AuthoritySettings {
  version: number;
  language: LangMode;
  /** Show toggle buttons of the highlight modules in the ribbon. */
  ribbon: boolean;
  modules: Record<ModuleId, boolean>;
  protect: ProtectOptions;
  batch: { backup: boolean; keep: number; excluded: string };
  lastBatch: { stamp: string; label: string; files: string[] } | null;

  nbsp: { nbsp: boolean; narrow: boolean; figure: boolean; otherSpaces: boolean; zeroWidth: boolean };

  typograph: {
    quotes: boolean;
    quoteStyle: "auto" | "ru" | "en";
    dash: boolean;
    spacedHyphen: boolean;
    ellipsis: boolean;
    multiSpaces: boolean;
    spaceBeforePunct: boolean;
    spaceAfterPunct: boolean;
    doublePunct: boolean;
    bracketSpaces: boolean;
    trailingSpaces: boolean;
    blankLines: boolean;
  };

  symbols: {
    entries: SymbolEntry[];
    position: "before" | "after";
    size: number;
    gap: number;
    lift: number;
    once: boolean;
    caseSensitive: boolean;
    skipHeadings: boolean;
    showInSource: boolean;
    showInReading: boolean;
  };

  tautology: {
    active: boolean;
    radius: number;
    minLength: number;
    sameWord: boolean;
    sameStem: boolean;
    ignoreCapitalized: boolean;
    stopWords: boolean;
    stopList: string;
    ignoreList: string;
    style: "background" | "underline";
    opacity: number;
    colorSame: string;
    colorStem: string;
    colorStop: string;
  };

  tracker: {
    dayStartHour: number;
    weekStartsMonday: boolean;
    goalMetric: "words" | "chars";
    goals: TrackerGoals;
    streakThreshold: number;
    daysOff: number[];
    datesOff: string;
    freezeEvery: number;
    maxFreezes: number;
    ignorePasteOver: number;
    readingWpm: number;
    dashIsDialogue: boolean;
    statusBar: boolean;
    summaries: boolean;
  };

  linguo: {
    active: boolean;
    mixed: boolean;
    names: boolean;
    extraNames: string;
    maxDistance: number;
    onlyCapitalized: boolean;
    yo: "off" | "auto" | "always" | "never";
    yoExtra: string;
    opacity: number;
    colorMixed: string;
    colorNames: string;
    colorYo: string;
  };

  pacing: {
    active: boolean;
    shortMax: number;
    longMin: number;
    style: "background" | "underline";
    opacity: number;
    shortLight: string;
    mediumLight: string;
    longLight: string;
    shortDark: string;
    mediumDark: string;
    longDark: string;
  };
}

export const SETTINGS_VERSION = 2;

export const DEFAULT_SETTINGS: AuthoritySettings = {
  version: SETTINGS_VERSION,
  language: "auto",
  ribbon: true,
  modules: { nbsp: true, typograph: true, symbols: true, tautology: true, tracker: true, linguo: true, pacing: true },
  protect: { frontmatter: true, code: true, links: true, math: true },
  batch: { backup: true, keep: 2, excluded: "" },
  lastBatch: null,

  nbsp: { nbsp: true, narrow: false, figure: false, otherSpaces: false, zeroWidth: false },

  typograph: {
    quotes: true,
    quoteStyle: "auto",
    dash: true,
    spacedHyphen: false,
    ellipsis: true,
    multiSpaces: true,
    spaceBeforePunct: true,
    spaceAfterPunct: false,
    doublePunct: true,
    bracketSpaces: true,
    trailingSpaces: false,
    blankLines: false,
  },

  symbols: {
    entries: [],
    position: "before",
    size: 1.15,
    gap: 0.25,
    lift: 0.12,
    once: false,
    caseSensitive: false,
    skipHeadings: false,
    showInSource: true,
    showInReading: true,
  },

  tautology: {
    active: false,
    radius: 20,
    minLength: 4,
    sameWord: true,
    sameStem: true,
    ignoreCapitalized: true,
    stopWords: true,
    stopList: DEFAULT_STOP,
    ignoreList: DEFAULT_IGNORE,
    style: "background",
    opacity: 0.3,
    colorSame: "#e5534b",
    colorStem: "#e0a800",
    colorStop: "#8e6bd8",
  },

  tracker: {
    dayStartHour: 0,
    weekStartsMonday: true,
    goalMetric: "words",
    goals: { daily: 0, weekly: 0, monthly: 0, yearly: 0 },
    streakThreshold: 100,
    daysOff: [],
    datesOff: "",
    freezeEvery: 7,
    maxFreezes: 2,
    ignorePasteOver: 0,
    readingWpm: 180,
    dashIsDialogue: false,
    statusBar: true,
    summaries: true,
  },

  linguo: {
    active: true,
    mixed: true,
    names: true,
    extraNames: "",
    maxDistance: 2,
    onlyCapitalized: true,
    yo: "off",
    yoExtra: "",
    opacity: 0.3,
    colorMixed: "#e5534b",
    colorNames: "#e0a800",
    colorYo: "#3b82f6",
  },

  pacing: {
    active: false,
    shortMax: 6,
    longMin: 25,
    style: "background",
    opacity: 0.3,
    shortLight: "#5aa9ff",
    mediumLight: "#6fcf97",
    longLight: "#ff9f5a",
    shortDark: "#3b82f6",
    mediumDark: "#34a853",
    longDark: "#f97316",
  },
};

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function merge(defaults: JsonObject, saved: JsonObject): JsonObject {
  // Use spread rather than assigning user-supplied keys to a prototype-bearing object.
  const out = { ...saved };
  for (const [key, fallback] of Object.entries(defaults)) {
    const next = saved[key];
    if (next === undefined) out[key] = fallback;
    else if (isPlain(fallback) && isPlain(next)) out[key] = merge(fallback, next);
    else if (fallback === null || (Array.isArray(fallback) && Array.isArray(next))) out[key] = next;
    else if (
      typeof next !== typeof fallback ||
      typeof fallback === "object" ||
      (typeof next === "number" && !Number.isFinite(next))
    )
      throw new Error("Invalid setting: " + key);
  }
  return out;
}

export const validStamp = (name: string) => /^\d{8}-\d{6}(?:-\d{1,8})?$/.test(name);
export const validNotePath = (path: unknown): path is string =>
  typeof path === "string" &&
  /\.md$/i.test(path) &&
  !/[\\:\0]/.test(path) &&
  path.split("/").every((p) => p && p !== ".." && p !== ".");

/** v1 → v2 is additive. Unknown keys survive at every depth; a future version is never downgraded. */
export function mergeSettings(data: unknown): AuthoritySettings {
  if (data == null) return copy(DEFAULT_SETTINGS);
  if (
    !isPlain(data) ||
    (data.version !== undefined &&
      (!Number.isInteger(data.version) || Number(data.version) < 0 || Number(data.version) > SETTINGS_VERSION))
  ) {
    throw new Error("Unknown settings version");
  }
  const result = merge(copy(DEFAULT_SETTINGS) as unknown as JsonObject, copy(data)) as unknown as AuthoritySettings;
  const { tracker, symbols, lastBatch } = result;
  if (
    !["en", "ru", "auto"].includes(result.language) ||
    !["words", "chars"].includes(tracker.goalMetric) ||
    !tracker.daysOff.every((x) => Number.isInteger(x) && x >= 0 && x < 7) ||
    !symbols.entries.every(
      (e) =>
        isPlain(e) &&
        typeof e.id === "string" &&
        typeof e.icon === "string" &&
        Array.isArray(e.terms) &&
        e.terms.every((term) => typeof term === "string"),
    ) ||
    (lastBatch !== null &&
      (!isPlain(lastBatch) ||
        typeof lastBatch.stamp !== "string" ||
        !validStamp(lastBatch.stamp) ||
        typeof lastBatch.label !== "string" ||
        !Array.isArray(lastBatch.files) ||
        !lastBatch.files.every(validNotePath)))
  ) {
    throw new Error("Invalid settings");
  }
  result.version = SETTINGS_VERSION;
  result.batch.keep = Math.min(5, Math.max(1, Math.floor(result.batch.keep)));
  tracker.streakThreshold = Math.max(1, Math.floor(tracker.streakThreshold));
  tracker.readingWpm = Math.max(60, Math.floor(tracker.readingWpm));
  tracker.dayStartHour = Math.min(23, Math.max(0, Math.floor(tracker.dayStartHour)));
  return result;
}
