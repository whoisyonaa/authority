import { App, PluginSettingTab, Setting } from "obsidian";
import { t } from "./i18n";
import type AuthorityPlugin from "./main";
import type { ProtectOptions } from "./core/protect";
import { DEFAULT_IGNORE, DEFAULT_STOP } from "./data/wordlists";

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

export const SETTINGS_VERSION = 1;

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

function isPlain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key of Object.keys(target)) {
    const incoming = source[key];
    if (incoming === undefined) continue;
    const current = target[key];
    if (isPlain(current) && isPlain(incoming)) deepMerge(current, incoming);
    else if (typeof incoming === typeof current || current === null) target[key] = incoming;
    else if (Array.isArray(current) && Array.isArray(incoming)) target[key] = incoming;
  }
}

/** Fills every missing value with its default, so older data.json files keep working. */
export function mergeSettings(data: unknown): AuthoritySettings {
  const result = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as AuthoritySettings;
  if (isPlain(data)) deepMerge(result as unknown as Record<string, unknown>, data);
  result.version = SETTINGS_VERSION;
  return result;
}

// ---------------------------------------------------------------- settings tab

export class AuthoritySettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: AuthorityPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl, plugin } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName(t("settings.language"))
      .setDesc(t("settings.languageDesc"))
      .addDropdown((d) =>
        d
          .addOptions({ auto: t("settings.langAuto"), en: "English", ru: "Русский" })
          .setValue(plugin.settings.language)
          .onChange(async (value) => {
            plugin.settings.language = value as LangMode;
            await plugin.applyLanguage();
            this.display();
          }),
      );

    new Setting(containerEl)
      .setName(t("settings.ribbon"))
      .setDesc(t("settings.ribbonDesc"))
      .addToggle((tg) =>
        tg.setValue(plugin.settings.ribbon).onChange(async (v) => {
          plugin.settings.ribbon = v;
          await plugin.saveSettings();
          plugin.moduleList.forEach((m) => m.onSettingsChanged());
        }),
      );

    new Setting(containerEl).setName(t("settings.modules")).setHeading();
    containerEl.createEl("p", { cls: "setting-item-description", text: t("settings.modulesIntro") });
    for (const module of plugin.moduleList) {
      new Setting(containerEl)
        .setName(module.name)
        .setDesc(module.description)
        .addToggle((toggle) =>
          toggle.setValue(plugin.settings.modules[module.id]).onChange(async (value) => {
            await plugin.setModuleEnabled(module.id, value);
            this.display();
          }),
        );
    }

    if (plugin.settings.modules.nbsp || plugin.settings.modules.typograph) this.renderSafety(containerEl);

    for (const module of plugin.moduleList) {
      if (!plugin.settings.modules[module.id]) continue;
      new Setting(containerEl).setName(module.name).setHeading();
      module.renderSettings(containerEl, () => this.display());
    }
  }

  /** Options shared by the tools that change many notes at once. */
  private renderSafety(containerEl: HTMLElement): void {
    const { plugin } = this;
    new Setting(containerEl).setName(t("settings.safety")).setHeading();
    containerEl.createEl("p", { cls: "setting-item-description", text: t("settings.safetyIntro") });

    const toggle = (name: string, desc: string, key: keyof ProtectOptions) =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addToggle((tg) =>
          tg.setValue(plugin.settings.protect[key]).onChange(async (v) => {
            plugin.settings.protect[key] = v;
            await plugin.saveSettings();
          }),
        );
    toggle(t("protect.code"), t("protect.codeDesc"), "code");
    toggle(t("protect.links"), t("protect.linksDesc"), "links");
    toggle(t("protect.frontmatter"), t("protect.frontmatterDesc"), "frontmatter");
    toggle(t("protect.math"), t("protect.mathDesc"), "math");

    new Setting(containerEl)
      .setName(t("batch.backup"))
      .setDesc(t("batch.backupDesc"))
      .addToggle((tg) =>
        tg.setValue(plugin.settings.batch.backup).onChange(async (v) => {
          plugin.settings.batch.backup = v;
          await plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName(t("batch.keep"))
      .setDesc(t("batch.keepDesc"))
      .addSlider((s) =>
        s.setLimits(1, 5, 1).setValue(plugin.settings.batch.keep).setDynamicTooltip().onChange(async (v) => {
          plugin.settings.batch.keep = v;
          await plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName(t("batch.excluded"))
      .setDesc(t("batch.excludedDesc"))
      .addTextArea((a) =>
        a.setPlaceholder("Templates\nArchive").setValue(plugin.settings.batch.excluded).onChange(async (v) => {
          plugin.settings.batch.excluded = v;
          await plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName(t("batch.undo"))
      .setDesc(plugin.settings.lastBatch ? t("batch.undoDesc", { label: plugin.settings.lastBatch.label, n: plugin.settings.lastBatch.files.length }) : t("batch.undoNone"))
      .addButton((b) =>
        b
          .setButtonText(t("batch.undoBtn"))
          .setDisabled(!plugin.settings.lastBatch)
          .onClick(() => void plugin.undoLastBatch().then(() => this.display())),
      );
  }
}
