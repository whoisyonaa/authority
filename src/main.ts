import { Command, Events, Plugin } from "obsidian";
import { EditorHub } from "./core/editorHub";
import { Module } from "./core/module";
import { undoLastBatch } from "./core/batch";
import { TextKey, currentLang, setLanguageMode, t } from "./i18n";
import { LinguoModule } from "./modules/linguo";
import { NbspModule } from "./modules/nbsp";
import { PacingModule } from "./modules/pacing";
import { SymbolsModule } from "./modules/symbols";
import { TautologyModule } from "./modules/tautology";
import { TrackerModule } from "./modules/tracker";
import { TypographModule } from "./modules/typograph";
import { AuthoritySettingTab, AuthoritySettings, DEFAULT_SETTINGS, ModuleId, mergeSettings } from "./settings";

export default class AuthorityPlugin extends Plugin {
  settings: AuthoritySettings = mergeSettings(DEFAULT_SETTINGS);
  moduleList: Module[] = [];
  readonly hub = new EditorHub();
  /** Fires "language" when the interface language changes. */
  readonly bus = new Events();
  tracker!: TrackerModule;

  private readonly localized: { command: Command; key: TextKey }[] = [];

  get pluginDir(): string {
    return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
  }

  async onload(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
    setLanguageMode(this.settings.language);

    this.registerEditorExtension(this.hub.extension());

    this.tracker = new TrackerModule(this);
    this.moduleList = [
      new NbspModule(this),
      new TypographModule(this),
      new SymbolsModule(this),
      new TautologyModule(this),
      this.tracker,
      new LinguoModule(this),
      new PacingModule(this),
    ];

    for (const module of this.moduleList) module.load();
    for (const module of this.moduleList) {
      if (this.settings.modules[module.id]) module.enable();
    }

    this.addSettingTab(new AuthoritySettingTab(this.app, this));
  }

  onunload(): void {
    this.moduleList.forEach((module) => module.disable());
  }

  /** Registers a command whose name follows the interface language. */
  addLocalizedCommand(key: TextKey, spec: Omit<Command, "name">): void {
    const command = this.addCommand({ ...spec, name: t(key) });
    this.localized.push({ command, key });
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.moduleList.forEach((module) => {
      if (module.enabled) module.onSettingsChanged();
    });
  }

  async applyLanguage(): Promise<void> {
    setLanguageMode(this.settings.language);
    for (const { command, key } of this.localized) command.name = t(key);
    await this.saveSettings();
    this.bus.trigger("language", currentLang());
  }

  async setModuleEnabled(id: ModuleId, on: boolean): Promise<void> {
    const module = this.moduleList.find((m) => m.id === id);
    if (!module) return;
    this.settings.modules[id] = on;
    if (on) module.enable();
    else module.disable();
    await this.saveSettings();
    this.app.workspace.updateOptions();
  }

  undoLastBatch(): Promise<void> {
    return undoLastBatch(this);
  }
}
