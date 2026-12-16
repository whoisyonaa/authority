import { Notice } from "obsidian";
import { TextKey, t } from "../i18n";
import type AuthorityPlugin from "../main";

export interface ToggleOptions {
  icon: string;
  /** Ribbon tooltip and command name. */
  title: TextKey;
  commandId: string;
  /** Message shown after switching, with {state} for "on"/"off". */
  message: TextKey;
  isActive: () => boolean;
  setActive: (value: boolean) => Promise<void>;
  isEnabled: () => boolean;
}

/** A quick on/off switch for a highlight: a command (usable from the phone toolbar) and a ribbon button. */
export class QuickToggle {
  private ribbon: HTMLElement | null = null;

  constructor(
    private readonly plugin: AuthorityPlugin,
    private readonly o: ToggleOptions,
  ) {}

  /** Call once from load(). */
  register(): void {
    this.plugin.addLocalizedCommand(this.o.title, {
      id: this.o.commandId,
      checkCallback: (checking) => {
        if (!this.o.isEnabled()) return false;
        if (!checking) void this.flip(true);
        return true;
      },
    });
  }

  /** Create or remove the ribbon button and refresh its state. Call whenever settings may have changed. */
  sync(): void {
    const wanted = this.o.isEnabled() && this.plugin.settings.ribbon;
    if (wanted && !this.ribbon) {
      this.ribbon = this.plugin.addRibbonIcon(this.o.icon, t(this.o.title), () => void this.flip(true));
    } else if (!wanted && this.ribbon) {
      this.ribbon.remove();
      this.ribbon = null;
    }
    this.ribbon?.toggleClass("authority-ribbon-on", this.o.isActive());
    this.ribbon?.setAttr("aria-pressed", String(this.o.isActive()));
    this.ribbon?.setAttr("aria-label", t(this.o.title));
  }

  remove(): void {
    this.ribbon?.remove();
    this.ribbon = null;
  }

  async flip(announce: boolean): Promise<void> {
    await this.o.setActive(!this.o.isActive());
    this.sync();
    if (announce) new Notice(`Authority: ${t(this.o.message, { state: this.o.isActive() ? t("common.on") : t("common.off") })}`, 2500);
  }
}
