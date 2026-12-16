import { App, PluginSettingTab, type SettingDefinitionItem } from "obsidian";
import { SettingsForm } from "./core/settingDefinitions";
import { t } from "./i18n";
import type AuthorityPlugin from "./main";
import type { ProtectOptions } from "./core/protect";
import type { LangMode, ModuleId } from "./core/preferences";
export * from "./core/preferences";

const moduleOrder: ModuleId[] = ["tracker", "pacing", "tautology", "linguo", "symbols", "typograph", "nbsp"];

export class AuthoritySettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: AuthorityPlugin,
  ) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const { plugin } = this;
    const form = new SettingsForm();
    form.row(t("settings.language")).addDropdown((d) =>
      d
        .addOptions({ auto: t("settings.langAuto"), en: "English", ru: "Русский" })
        .setValue(plugin.settings.language)
        .onChange(async (value) => {
          plugin.settings.language = value as LangMode;
          await plugin.applyLanguage();
          this.update();
        }),
    );
    form.row(t("settings.ribbon"), t("settings.ribbonDesc")).addToggle((tg) =>
      tg.setValue(plugin.settings.ribbon).onChange(async (value) => {
        plugin.settings.ribbon = value;
        await plugin.saveSettings();
      }),
    );

    form.group(t("settings.modules"));
    for (const id of moduleOrder) {
      const module = plugin.moduleList.find((m) => m.id === id);
      if (!module) continue;
      const fields = new SettingsForm();
      fields.row(t("settings.enable")).addToggle((toggle) =>
        toggle.setValue(module.enabled).onChange(async (on) => {
          await plugin.setModuleEnabled(id, on);
          this.update();
        }),
      );
      if (module.enabled) module.defineSettings(fields, () => this.update());
      form.page({ type: "page", name: module.name, desc: module.description, items: fields.items });
    }
    const safety = new SettingsForm();
    this.defineSafety(safety);
    form.page({ type: "page", name: t("settings.safety"), desc: t("settings.safetyIntro"), items: safety.items });
    return form.items;
  }

  /** Options shared by the tools that change many notes at once. */
  private defineSafety(form: SettingsForm): void {
    const { plugin } = this;
    form.group();

    const toggle = (name: string, desc: string, key: keyof ProtectOptions) =>
      form.row()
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

    form.row()
      .setName(t("batch.backup"))
      .setDesc(t("batch.backupDesc"))
      .addToggle((tg) =>
        tg.setValue(plugin.settings.batch.backup).onChange(async (v) => {
          plugin.settings.batch.backup = v;
          await plugin.saveSettings();
        }),
      );
    form.row()
      .setName(t("batch.keep"))
      .setDesc(t("batch.keepDesc"))
      .addSlider((s) =>
        s
          .setLimits(1, 5, 1)
          .setValue(plugin.settings.batch.keep)
          .onChange(async (v) => {
            plugin.settings.batch.keep = v;
            await plugin.saveSettings();
          }),
      );
    form.row()
      .setName(t("batch.excluded"))
      .setDesc(t("batch.excludedDesc"))
      .addTextArea((a) =>
        a
          .setPlaceholder("Templates\nArchive")
          .setValue(plugin.settings.batch.excluded)
          .onChange(async (v) => {
            plugin.settings.batch.excluded = v;
            await plugin.saveSettings();
          }),
      );
    form.row()
      .setName(t("batch.undo"))
      .setDesc(
        plugin.settings.lastBatch
          ? t("batch.undoDesc", { label: plugin.settings.lastBatch.label, n: plugin.settings.lastBatch.files.length })
          : t("batch.undoNone"),
      )
      .addButton((b) =>
        b
          .setButtonText(t("batch.undoBtn"))
          .setDisabled(!plugin.settings.lastBatch)
          .onClick(() => void plugin.undoLastBatch().then(() => this.update())),
      );
  }
}
