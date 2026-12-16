import type { EventRef } from "obsidian";
import type AuthorityPlugin from "../main";
import type { ModuleId } from "../settings";
import type { SettingsForm } from "./settingDefinitions";

/**
 * A self-contained feature. The plugin switches modules on and off at runtime:
 * everything a module sets up in onEnable() is undone in onDisable().
 */
export abstract class Module {
  abstract readonly id: ModuleId;
  abstract readonly name: string;
  abstract readonly description: string;

  enabled = false;
  private cleanups: Array<() => void> = [];

  constructor(protected readonly plugin: AuthorityPlugin) {}

  protected get app() {
    return this.plugin.app;
  }

  /** The plugin, for code outside the module that needs it (panels, dialogs). */
  get host(): AuthorityPlugin {
    return this.plugin;
  }

  /** Runs once on plugin load. Register code block processors and commands here; they check `enabled` themselves. */
  load(): void {}

  enable(): void {
    if (this.enabled) return;
    this.enabled = true;
    this.onEnable();
  }

  disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.onDisable();
    const pending = this.cleanups;
    this.cleanups = [];
    pending.forEach((fn) => fn());
  }

  /** Called after any setting changed while the module is enabled. */
  onSettingsChanged(): void {}

  protected abstract onEnable(): void;
  protected onDisable(): void {}

  protected cleanup(fn: () => void): void {
    this.cleanups.push(fn);
  }

  protected track(ref: EventRef, emitter: { offref(ref: EventRef): void }): void {
    this.cleanups.push(() => emitter.offref(ref));
  }

  abstract defineSettings(form: SettingsForm, redraw: () => void): void;
}
