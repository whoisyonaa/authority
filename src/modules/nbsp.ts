import type { SettingsForm } from "../core/settingDefinitions";
import { Notice, TFile } from "obsidian";
import { Module } from "../core/module";
import { runBatch } from "../core/batch";
import { findProtected, makeRangeCursor } from "../core/protect";
import { protectedSelection, applyTextToEditor, confirmDialog } from "../core/ui";
import { t, tp } from "../i18n";
import type { ModuleId } from "../settings";

const ZERO_WIDTH = "\u200B\u2060\uFEFF";
const NARROW = "\u202F";
const FIGURE = "\u2007";
const OTHER = "\u2002\u2003\u2004\u2005\u2006\u2008\u2009\u200A\u205F\u3000";

/** Slopspace exterminator: replaces non-breaking and other odd spaces with plain ones. */
export class NbspModule extends Module {
  readonly id: ModuleId = "nbsp";
  get name() {
    return t("mod.nbsp.name");
  }
  get description() {
    return t("mod.nbsp.desc");
  }

  load(): void {
    this.plugin.addLocalizedCommand("cmd.nbspNote", {
      id: "nbsp-note",
      editorCheckCallback: (checking, editor) => {
        if (!this.enabled) return false;
        if (checking) return true;
        if (protectedSelection(editor,this.plugin.settings.protect)) return true;
        const selection = editor.getSelection();
        const source = selection || editor.getValue();
        const result = this.transform(source);
        if (!result.count) {
          new Notice(`Authority: ${t("nbsp.none")}`);
          return true;
        }
        if (selection) editor.replaceSelection(result.text);
        else applyTextToEditor(editor, result.text);
        new Notice(`Authority: ${t("nbsp.fixed", { n: tp("unit.replacements", result.count) })}`);
        return true;
      },
    });
    this.plugin.addLocalizedCommand("cmd.nbspVault", {
      id: "nbsp-vault",
      checkCallback: (checking) => {
        if (!this.enabled) return false;
        if (!checking) void this.cleanVault();
        return true;
      },
    });
  }

  protected onEnable(): void {}

  /** The characters to replace, as a regex. */
  private regex(): RegExp | null {
    const o = this.plugin.settings.nbsp;
    let chars = "";
    if (o.nbsp) chars += "\u00A0";
    if (o.narrow) chars += NARROW;
    if (o.figure) chars += FIGURE;
    if (o.otherSpaces) chars += OTHER;
    if (o.zeroWidth) chars += ZERO_WIDTH;
    return chars ? new RegExp(`[${chars}]`, "g") : null;
  }

  transform(text: string): { text: string; count: number } {
    const re = this.regex();
    if (!re) return { text, count: 0 };
    // Cheap exit for the common case: nothing to do.
    re.lastIndex = 0;
    if (!re.test(text)) return { text, count: 0 };
    re.lastIndex = 0;

    const inProtected = makeRangeCursor(findProtected(text, this.plugin.settings.protect));
    let count = 0;
    const out = text.replace(re, (ch: string, offset: number) => {
      if (inProtected(offset)) return ch;
      count++;
      return ZERO_WIDTH.includes(ch) ? "" : " ";
    });
    return { text: out, count };
  }

  async cleanVault(): Promise<void> {
    const files: TFile[] = this.app.vault.getMarkdownFiles();
    await runBatch(this.plugin, {
      id: "nbsp",
      title: t("mod.nbsp.name"),
      unit: (n) => tp("unit.replacements", n),
      files,
      transform: (text) => this.transform(text),
      careful: true,
    });
  }

  defineSettings(form: SettingsForm): void {
    const { plugin } = this;
    const o = plugin.settings.nbsp;

    const toggle = (name: string, desc: string, key: keyof typeof o) =>
      form.row()
        .setName(name)
        .setDesc(desc)
        .addToggle((tg) =>
          tg.setValue(o[key]).onChange(async (v) => {
            o[key] = v;
            await plugin.saveSettings();
          }),
        );
    toggle(t("nbsp.nbsp"), t("nbsp.nbspDesc"), "nbsp");
    toggle(t("nbsp.narrow"), t("nbsp.narrowDesc"), "narrow");
    toggle(t("nbsp.figure"), t("nbsp.figureDesc"), "figure");
    toggle(t("nbsp.other"), t("nbsp.otherDesc"), "otherSpaces");
    toggle(t("nbsp.zero"), t("nbsp.zeroDesc"), "zeroWidth");

    form.row()
      .setName(t("nbsp.runNote"))
      .setDesc(t("nbsp.runNoteDesc"))
      .addButton((b) =>
        b.setButtonText(t("nbsp.runNoteBtn")).onClick(() => {
          const view = this.app.workspace.activeEditor?.editor;
          if (!view) {
            new Notice(`Authority: ${t("common.openNote")}`);
            return;
          }
          const result = this.transform(view.getValue());
          if (!result.count) new Notice(`Authority: ${t("nbsp.none")}`);
          else {
            applyTextToEditor(view, result.text);
            new Notice(`Authority: ${t("nbsp.fixed", { n: tp("unit.replacements", result.count) })}`);
          }
        }),
      );

    form.row()
      .setName(t("nbsp.runVault"))
      .setDesc(t("nbsp.runVaultDesc"))
      .addButton((b) =>
        b
          .setButtonText(t("nbsp.runVaultBtn"))
          .setDestructive()
          .onClick(async () => {
            const ok = await confirmDialog(this.app, {
              title: t("mod.nbsp.name"),
              message: t("nbsp.confirmScan"),
              confirm: t("nbsp.confirmScanBtn"),
            });
            if (ok) void this.cleanVault();
          }),
      );
  }
}
