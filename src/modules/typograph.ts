import type { SettingsForm } from "../core/settingDefinitions";
import { Modal, Notice, Setting } from "obsidian";
import { Module } from "../core/module";
import { runBatch } from "../core/batch";
import { ProtectOptions, findProtected, maskRanges, unmask } from "../core/protect";
import { dominantScript } from "../core/text";
import { protectedSelection, applyTextToEditor, labelControls, filesInFolder, folderOptions } from "../core/ui";
import { TextKey, t, tp } from "../i18n";
import type { AuthoritySettings, ModuleId } from "../settings";

type Rules = AuthoritySettings["typograph"];
export interface TypographResult {
  text: string;
  total: number;
  counts: Record<string, number>;
}

const RULE_KEYS = [
  "quotes", "dash", "spacedHyphen", "ellipsis", "multiSpaces", "spaceBeforePunct", "spaceAfterPunct",
  "doublePunct", "bracketSpaces", "trailingSpaces", "blankLines",
] as const;

const QUOTES = {
  ru: [["«", "»"], ["„", "“"]],
  en: [["“", "”"], ["‘", "’"]],
} as const;

/** Straight quotes -> proper pairs. Returns null when the quotes do not pair up, so the line is left alone. */
function convertQuotes(line: string, style: "ru" | "en"): { text: string; count: number } | null {
  const total = (line.match(/"/g) ?? []).length;
  if (total === 0 || total % 2 === 1) return null;
  const chars = [...line];
  let depth = 0;
  let count = 0;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== '"') continue;
    const prev = chars[i - 1];
    const next = chars[i + 1];
    const opensHere = (!prev || /[\s([{—–\-/«„“‘‚]/.test(prev)) && !!next && !/\s/.test(next);
    const closesHere = !!prev && !/\s/.test(prev) && (!next || /[\s.,;:!?)\]}—–\-…»”’]/.test(next));
    const open = depth === 0 ? true : opensHere && !closesHere;
    const level = open ? depth : depth - 1;
    const pair = QUOTES[style][Math.min(level, 1)];
    chars[i] = open ? pair[0] : pair[1];
    depth += open ? 1 : -1;
    count++;
    if (depth < 0) return null;
  }
  return depth === 0 ? { text: chars.join(""), count } : null;
}

const HR_LINE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_DELIMITER = /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/;

/** Polishes a text with the enabled rules. Code, links, frontmatter and math are never touched. */
export function typograph(text: string, rules: Rules, protect: ProtectOptions): TypographResult {
  const ranges = findProtected(text, protect);
  const { masked, segments } = maskRanges(text, ranges);
  const counts: Record<string, number> = {};
  const bump = (key: string, n = 1) => {
    if (n > 0) counts[key] = (counts[key] ?? 0) + n;
  };

  const style: "ru" | "en" = rules.quoteStyle === "auto" ? (dominantScript(masked) === "lat" ? "en" : "ru") : rules.quoteStyle;
  const lines = masked.split("\n");

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (!line.trim() || HR_LINE.test(line) || TABLE_DELIMITER.test(line)) continue;
    const isTable = line.trimStart().startsWith("|");
    const sub = (re: RegExp, to: string | ((...a: string[]) => string), key: string) => {
      line = line.replace(re, (...args: unknown[]) => {
        bump(key);
        if (typeof to !== "string") return to(...(args as string[]));
        return to.replace(/\$(\d)/g, (_, n: string) => {
          const capture = args[Number(n)];
          return typeof capture === "string" ? capture : "";
        });
      });
    };

    if (rules.quotes) {
      const result = convertQuotes(line, style);
      if (result) {
        line = result.text;
        bump("quotes", result.count);
      }
    }
    if (rules.dash) sub(/(^|[^-<!])--(?![->])/g, (_m, before) => `${before}—`, "dash");
    if (rules.spacedHyphen) sub(/([\p{L}»”)"!?.…,]) - (?=[\p{L}«“("])/gu, "$1 — ", "spacedHyphen");
    if (rules.ellipsis) sub(/\.{3,}/g, "…", "ellipsis");
    if (rules.doublePunct) {
      sub(/,{2,}/g, ",", "doublePunct");
      sub(/;{2,}/g, ";", "doublePunct");
      sub(/([^.\n])\.\.(?![./])/g, "$1.", "doublePunct");
    }
    if (rules.multiSpaces && !isTable) sub(/(\S) {2,}(?=\S)/g, "$1 ", "multiSpaces");
    if (rules.spaceBeforePunct) {
      sub(/(\S) +([,;?…]|:(?![)(DPp\]/\\|])|!(?!\[))/g, "$1$2", "spaceBeforePunct");
      sub(/([\p{L}\p{N}»”)\]]) +\.(?=\s|$)/gu, "$1.", "spaceBeforePunct");
    }
    if (rules.spaceAfterPunct) sub(/([\p{L}\p{N}»”)])([,;!?])(?=[\p{L}«“"(])/gu, "$1$2 ", "spaceAfterPunct");
    if (rules.bracketSpaces) {
      sub(/\( +/g, "(", "bracketSpaces");
      sub(/ +\)/g, ")", "bracketSpaces");
      // “ opens a quote in English but closes the inner one in Russian, so the pair depends on the style.
      sub(style === "ru" ? /([«„]) +/g : /([“‘]) +/g, "$1", "bracketSpaces");
      sub(style === "ru" ? / +([»“])/g : / +([”’])/g, "$1", "bracketSpaces");
    }
    if (rules.trailingSpaces) {
      const m = /[ \t]+$/.exec(line);
      // Exactly two trailing spaces are a Markdown line break, so they stay.
      if (m && (m[0] !== "  " || !line.trim())) {
        line = line.slice(0, m.index);
        bump("trailingSpaces");
      }
    }
    lines[i] = line;
  }

  let result = lines.join("\n");
  if (rules.blankLines) result = result.replace(/\n{3,}/g, () => (bump("blankLines"), "\n\n"));

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { text: unmask(result, segments), total, counts };
}

export class TypographModule extends Module {
  readonly id: ModuleId = "typograph";
  get name() {
    return t("mod.typograph.name");
  }
  get description() {
    return t("mod.typograph.desc");
  }

  load(): void {
    this.plugin.addLocalizedCommand("cmd.typographNote", {
      id: "typograph-note",
      editorCheckCallback: (checking, editor) => {
        if (!this.enabled) return false;
        if (checking) return true;
        if (protectedSelection(editor,this.plugin.settings.protect)) return true;
        const selection = editor.getSelection();
        const result = this.run(selection || editor.getValue());
        if (!result.total) {
          new Notice(`Authority: ${t("typo.none")}`);
          return true;
        }
        if (selection) editor.replaceSelection(result.text);
        else applyTextToEditor(editor, result.text);
        new Notice(`Authority: ${this.report(result)}`, 6000);
        return true;
      },
    });
    this.plugin.addLocalizedCommand("cmd.typographMany", {
      id: "typograph-many",
      checkCallback: (checking) => {
        if (!this.enabled) return false;
        if (!checking) new ScopeModal(this).open();
        return true;
      },
    });
  }

  protected onEnable(): void {}

  run(text: string): TypographResult {
    return typograph(text, this.plugin.settings.typograph, this.plugin.settings.protect);
  }

  /** "42 fixes: quotes 12, dashes 5..." */
  report(result: TypographResult): string {
    const parts = RULE_KEYS.filter((k) => result.counts[k]).map((k) => `${t(`typo.short.${k}` as TextKey)} ${result.counts[k]}`);
    return `${tp("unit.fixes", result.total)}: ${parts.join(", ")}`;
  }

  async runOn(folder: string, deep: boolean): Promise<void> {
    await runBatch(this.plugin, {
      id: "typograph",
      title: t("mod.typograph.name"),
      unit: (n) => tp("unit.fixes", n),
      files: filesInFolder(this.app, folder, deep),
      transform: (text) => {
        const r = this.run(text);
        return { text: r.text, count: r.total };
      },
      careful: folder === "",
    });
  }

  defineSettings(form: SettingsForm): void {
    const { plugin } = this;
    const o = plugin.settings.typograph;

    form.row()
      .setName(t("typo.quoteStyle"))
      .setDesc(t("typo.quoteStyleDesc"))
      .addDropdown((d) =>
        d
          .addOptions({ auto: t("typo.styleAuto"), ru: "«Ёлочки» „лапки“", en: "“Curly” ‘quotes’" })
          .setValue(o.quoteStyle)
          .onChange(async (v) => {
            o.quoteStyle = v as Rules["quoteStyle"];
            await plugin.saveSettings();
          }),
      );

    for (const key of RULE_KEYS) {
      form.row()
        .setName(t(`typo.rule.${key}` as TextKey))
        .setDesc(t(`typo.ruleDesc.${key}` as TextKey))
        .addToggle((tg) =>
          tg.setValue(o[key]).onChange(async (v) => {
            o[key] = v;
            await plugin.saveSettings();
          }),
        );
    }

    form.row()
      .setName(t("typo.runNote"))
      .setDesc(t("typo.runNoteDesc"))
      .addButton((b) =>
        b.setButtonText(t("typo.runNoteBtn")).onClick(() => {
          const editor = this.app.workspace.activeEditor?.editor;
          if (!editor) {
            new Notice(`Authority: ${t("common.openNote")}`);
            return;
          }
          const result = this.run(editor.getValue());
          if (!result.total) new Notice(`Authority: ${t("typo.none")}`);
          else {
            applyTextToEditor(editor, result.text);
            new Notice(`Authority: ${this.report(result)}`, 6000);
          }
        }),
      );
    form.row()
      .setName(t("typo.runMany"))
      .setDesc(t("typo.runManyDesc"))
      .addButton((b) => b.setButtonText(t("typo.runManyBtn")).onClick(() => new ScopeModal(this).open()));
  }
}

/** Pick which notes to polish: a folder (with or without subfolders) or the whole vault. */
class ScopeModal extends Modal {
  private folder = "";
  private deep = true;

  constructor(private readonly module: TypographModule) {
    super(module.host.app);
  }

  onOpen(): void {
    this.contentEl.addClass("authority-dialog");
    this.titleEl.setText(t("typo.scopeTitle"));
    new Setting(this.contentEl).setName(t("typo.scopeFolder")).addDropdown((d) =>
      d.addOptions(folderOptions(this.app)).setValue("").onChange((v) => (this.folder = v)),
    );
    new Setting(this.contentEl).setName(t("typo.scopeDeep")).addToggle((tg) => tg.setValue(true).onChange((v) => (this.deep = v)));
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(t("common.cancel")).onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(t("typo.scopePreview"))
          .setCta()
          .onClick(() => {
            this.close();
            void this.module.runOn(this.folder, this.deep);
          }),
      );
    labelControls(this.contentEl);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
