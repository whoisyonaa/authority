import { Command, Events, Notice, Plugin } from "obsidian";
import { SerialWriter } from "./core/storage";
import { EditorHub } from "./core/editorHub";
import { WorkspaceDocuments } from "./core/workspaceDocuments";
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
  readonly documents = new WorkspaceDocuments();
  /** Fires "language" when the interface language changes. */
  readonly bus = new Events();
  tracker!: TrackerModule;

  private readonly writes = new SerialWriter<AuthoritySettings>((data) => this.saveData(data));
  private readonly fingerprints = new Map<ModuleId, string>();
  private saveWarning = false;
  private readonly localized: { command: Command; key: TextKey }[] = [];

  get settingsPersisted(): boolean {
    return !this.saveWarning;
  }

  get pluginDir(): string {
    return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
  }

  async onload(): Promise<void> {
    try {
      const data: unknown = await this.loadData();
      // Obsidian versions may return null instead of throwing on invalid JSON.
      if (data == null && (await this.app.vault.adapter.exists(`${this.pluginDir}/data.json`))) {
        throw new Error("Existing settings could not be read");
      }
      this.settings = mergeSettings(data);
    } catch (error) {
      console.error("Authority: settings left untouched", error);
      new Notice(`Authority: ${t("settings.invalid")}`, 15000);
      return;
    }
    setLanguageMode(this.settings.language);

    this.documents.start(this);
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
      this.fingerprints.set(module.id, this.signature(module.id));
    }

    this.addSettingTab(new AuthoritySettingTab(this.app, this));
  }

  onunload(): void {
    this.moduleList.forEach((module) => module.disable());
    this.documents.stop();
  }

  /** Registers a command whose name follows the interface language. */
  addLocalizedCommand(key: TextKey, spec: Omit<Command, "name">): void {
    const command = this.addCommand({ ...spec, name: t(key) });
    this.localized.push({ command, key });
  }

  private signature(id: ModuleId): string {
    const s = this.settings;
    return JSON.stringify([s[id], s.language, s.ribbon, id === "linguo" && s.modules.symbols && s.symbols.entries]);
  }

  async saveSettings(): Promise<void> {
    // A tracker goal must not rebuild the dictionary or re-decorate every editor.
    for (const module of this.moduleList) {
      const next = this.signature(module.id);
      if (this.fingerprints.get(module.id) === next) continue;
      this.fingerprints.set(module.id, next);
      if (module.enabled) module.onSettingsChanged();
    }
    try {
      await this.writes.enqueue(JSON.parse(JSON.stringify(this.settings)) as AuthoritySettings);
      this.saveWarning = false;
    } catch (error) {
      console.error("Authority: could not save settings", error);
      if (!this.saveWarning) new Notice(`Authority: ${t("settings.saveFailed")}`, 12000);
      this.saveWarning = true;
    }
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
  }

  undoLastBatch(): Promise<void> {
    return undoLastBatch(this);
  }
}
