import { getLanguage } from "obsidian";
import * as common from "./lang/common";
import * as nbsp from "./lang/nbsp";
import * as typograph from "./lang/typograph";
import * as symbols from "./lang/symbols";
import * as tautology from "./lang/tautology";
import * as tracker from "./lang/tracker";
import * as linguo from "./lang/linguo";
import * as pacing from "./lang/pacing";

const en = { ...common.en, ...nbsp.en, ...typograph.en, ...symbols.en, ...tautology.en, ...tracker.en, ...linguo.en, ...pacing.en };
export type TextKey = keyof typeof en;
const ru: Record<TextKey, string> = { ...common.ru, ...nbsp.ru, ...typograph.ru, ...symbols.ru, ...tautology.ru, ...tracker.ru, ...linguo.ru, ...pacing.ru };

export type Lang = "en" | "ru";
let mode: "auto" | "en" | "ru" = "auto";

export function setLanguageMode(value: "auto" | "en" | "ru"): void {
  mode = value;
}

/** The language in use: the manual choice, or the language of Obsidian. Anything but Russian falls back to English. */
export function currentLang(): Lang {
  if (mode !== "auto") return mode;
  let code = "";
  try {
    code = typeof getLanguage === "function" ? getLanguage() : (window.localStorage.getItem("language") ?? "");
  } catch {
    code = "";
  }
  return code.toLowerCase().startsWith("ru") ? "ru" : "en";
}

/** Looks the text up on every call, so a language change shows up the next time something is drawn. */
export function t(key: TextKey, vars?: Record<string, string | number>): string {
  const table: Record<TextKey, string> = currentLang() === "ru" ? ru : en;
  let text = table[key];
  if (vars) {
    for (const [name, value] of Object.entries(vars)) text = text.split(`{${name}}`).join(String(value));
  }
  return text;
}

/** Picks the right plural form. Strings hold forms separated by "|": "{n} file|{n} files" (Russian has three). */
export function tp(key: TextKey, n: number, vars?: Record<string, string | number>): string {
  const forms = t(key, { n: n.toLocaleString(currentLang()), ...vars }).split("|");
  let index: number;
  if (currentLang() === "ru") {
    const mod10 = n % 10;
    const mod100 = n % 100;
    index = mod10 === 1 && mod100 !== 11 ? 0 : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 1 : 2;
  } else index = n === 1 ? 0 : 1;
  return forms[Math.min(index, forms.length - 1)];
}
