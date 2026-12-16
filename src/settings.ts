import { App, PluginSettingTab, Setting } from "obsidian";
import { labelControls } from "./core/ui";
import { t } from "./i18n";
import type AuthorityPlugin from "./main";
import type { ProtectOptions } from "./core/protect";
import { LangMode, ModuleId } from "./core/preferences";
export * from "./core/preferences";

// ---------------------------------------------------------------- settings tab

export class AuthoritySettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: AuthorityPlugin,
  ) {
    super(app, plugin);
  }

  private page: ModuleId | "safety" | null = null;

  display(): void {
    const { containerEl, plugin } = this;
    const scroll = containerEl.scrollTop;
    containerEl.empty();
    const root = containerEl.createDiv({ cls: "authority-settings" });
    if (this.page) {
      const back = root.createEl("button", { text: t("settings.back"), cls: "authority-link", attr: { type: "button" } });
      back.addEventListener("click", () => {
        const old = this.page;
        this.page = null;
        this.display();
        containerEl.querySelector<HTMLElement>(`[data-authority-page="${old}"]`)?.focus();
      });
      if (this.page === "safety") this.renderSafety(root);
      else {
        const module = plugin.moduleList.find((m) => m.id === this.page);
        if (module) {
          new Setting(root).setName(module.name).setHeading();
          new Setting(root).setName(t("settings.enable")).addToggle((toggle) => {
            toggle.setValue(module.enabled).onChange(async (on) => {
              await plugin.setModuleEnabled(module.id, on);
              this.display();
              containerEl.querySelector<HTMLElement>(".checkbox-container")?.focus();
            });
          });
          if (module.enabled) module.renderSettings(root, () => this.display());
        }
      }
    } else {
      new Setting(root).setName(t("settings.language")).addDropdown((d) =>
        d
          .addOptions({ auto: t("settings.langAuto"), en: "English", ru: "Русский" })
          .setValue(plugin.settings.language)
          .onChange(async (value) => {
            plugin.settings.language = value as LangMode;
            await plugin.applyLanguage();
            this.display();
            containerEl.querySelector("select")?.focus();
          }),
      );
      new Setting(root)
        .setName(t("settings.ribbon"))
        .setDesc(t("settings.ribbonDesc"))
        .addToggle((tg) =>
          tg.setValue(plugin.settings.ribbon).onChange(async (value) => {
            plugin.settings.ribbon = value;
            await plugin.saveSettings();
          }),
        );
      const enter = (id: ModuleId | "safety", label: string, desc: string) => {
        const row = new Setting(root);
        row.settingEl.addClass("authority-index");
        const button = row.nameEl.createEl("button", {
          text: label,
          cls: "authority-page-link",
          attr: { type: "button", "data-authority-page": id, "aria-label": t("settings.options", { name: label }) },
        });
        button.addEventListener("click", () => {
          this.page = id;
          this.display();
          containerEl.scrollTop = 0;
          containerEl.querySelector<HTMLElement>(".authority-link")?.focus();
        });
        if (desc) row.setDesc(desc);
        return row;
      };
      new Setting(root).setName(t("settings.modules")).setHeading();
      for (const id of ["tracker", "pacing", "tautology", "linguo", "symbols", "typograph", "nbsp"] as const) {
        const module = plugin.moduleList.find((m) => m.id === id);
        if (!module) continue;
        enter(id, module.name, module.description).addToggle((toggle) =>
          toggle.setValue(module.enabled).onChange((value) => plugin.setModuleEnabled(id, value)),
        );
      }
      enter("safety", t("settings.safety"), "");
    }
    labelControls(root);
    containerEl.scrollTop = scroll;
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
        s
          .setLimits(1, 5, 1)
          .setValue(plugin.settings.batch.keep)
          .setDynamicTooltip()
          .onChange(async (v) => {
            plugin.settings.batch.keep = v;
            await plugin.saveSettings();
          }),
      );
    new Setting(containerEl)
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
    new Setting(containerEl)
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
          .onClick(() => void plugin.undoLastBatch().then(() => this.display())),
      );
  }
}
