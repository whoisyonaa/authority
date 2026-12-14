import { Range } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import { Setting } from "obsidian";
import { Module } from "../core/module";
import type { Decorator, WindowContext } from "../core/editorHub";
import { QuickToggle } from "../core/toggle";
import { hexToRgba, splitSentences, wordsIn } from "../core/text";
import { t } from "../i18n";
import type { ModuleId } from "../settings";

const SHORT = Decoration.mark({ class: "authority-pace-s" });
const MEDIUM = Decoration.mark({ class: "authority-pace-m" });
const LONG = Decoration.mark({ class: "authority-pace-l" });

/** Colours sentences by length, so the rhythm of a scene is visible at a glance. The file is never changed. */
export class PacingModule extends Module {
  readonly id: ModuleId = "pacing";
  get name() {
    return t("mod.pacing.name");
  }
  get description() {
    return t("mod.pacing.desc");
  }

  private readonly toggle = new QuickToggle(this.plugin, {
    icon: "activity",
    title: "cmd.pacingToggle",
    commandId: "pacing-toggle",
    message: "pace.toggled",
    isActive: () => this.plugin.settings.pacing.active,
    setActive: async (value) => {
      this.plugin.settings.pacing.active = value;
      await this.plugin.saveSettings();
    },
    isEnabled: () => this.enabled,
  });

  load(): void {
    this.toggle.register();
  }

  protected onEnable(): void {
    this.apply();
  }

  protected onDisable(): void {
    this.plugin.hub.set("pacing", null);
    this.toggle.remove();
    document.body.classList.remove("authority-pace-bg", "authority-pace-ul");
  }

  onSettingsChanged(): void {
    if (this.enabled) this.apply();
  }

  private apply(): void {
    const s = this.plugin.settings.pacing;
    const body = document.body;
    body.classList.toggle("authority-pace-bg", s.style === "background");
    body.classList.toggle("authority-pace-ul", s.style === "underline");
    const set = (name: string, color: string) => {
      body.style.setProperty(`--authority-pace-${name}`, color);
      body.style.setProperty(`--authority-pace-${name}-bg`, hexToRgba(color, s.opacity));
    };
    set("s-light", s.shortLight);
    set("m-light", s.mediumLight);
    set("l-light", s.longLight);
    set("s-dark", s.shortDark);
    set("m-dark", s.mediumDark);
    set("l-dark", s.longDark);
    this.plugin.hub.set("pacing", s.active ? this.decorator : null);
    this.toggle.sync();
  }

  private readonly decorator: Decorator = {
    build: (ctx: WindowContext, out: Range<Decoration>[]) => {
      const s = this.plugin.settings.pacing;
      let offset = 0;
      for (const line of ctx.text.split("\n")) {
        const lineFrom = ctx.from + offset;
        offset += line.length + 1;
        const trimmed = line.trimStart();
        // Skip blank lines, headings, tables, rules, html and anything inside code or frontmatter.
        if (!trimmed || /^(#{1,6}\s|\||<|---|\*\*\*|___|```|~~~)/.test(trimmed)) continue;
        if (ctx.isProtected(lineFrom + (line.length - trimmed.length))) continue;

        for (const span of splitSentences(line)) {
          const words = wordsIn(line.slice(span.from, span.to));
          if (words < 1) continue;
          const mark = words <= s.shortMax ? SHORT : words >= s.longMin ? LONG : MEDIUM;
          out.push(mark.range(lineFrom + span.from, lineFrom + span.to));
        }
      }
    },
  };

  renderSettings(containerEl: HTMLElement): void {
    const { plugin } = this;
    const s = plugin.settings.pacing;
    containerEl.createEl("p", { cls: "setting-item-description", text: t("pace.intro") });

    new Setting(containerEl)
      .setName(t("pace.active"))
      .setDesc(t("pace.activeDesc"))
      .addToggle((tg) =>
        tg.setValue(s.active).onChange(async (v) => {
          s.active = v;
          await plugin.saveSettings();
        }),
      );
    new Setting(containerEl).setName(t("pace.shortMax")).setDesc(t("pace.shortMaxDesc")).addSlider((sl) =>
      sl.setLimits(1, 15, 1).setValue(s.shortMax).setDynamicTooltip().onChange(async (v) => {
        s.shortMax = Math.min(v, s.longMin - 1);
        await plugin.saveSettings();
      }),
    );
    new Setting(containerEl).setName(t("pace.longMin")).setDesc(t("pace.longMinDesc")).addSlider((sl) =>
      sl.setLimits(10, 80, 1).setValue(s.longMin).setDynamicTooltip().onChange(async (v) => {
        s.longMin = Math.max(v, s.shortMax + 1);
        await plugin.saveSettings();
      }),
    );
    new Setting(containerEl)
      .setName(t("common.style"))
      .addDropdown((d) =>
        d.addOptions({ background: t("common.styleBg"), underline: t("common.styleUl") }).setValue(s.style).onChange(async (v) => {
          s.style = v as "background" | "underline";
          await plugin.saveSettings();
        }),
      );
    new Setting(containerEl).setName(t("common.intensity")).addSlider((sl) =>
      sl.setLimits(0.1, 0.8, 0.05).setValue(s.opacity).setDynamicTooltip().onChange(async (v) => {
        s.opacity = v;
        await plugin.saveSettings();
      }),
    );

    containerEl.createEl("h4", { text: t("pace.colorsLight") });
    const color = (name: string, key: "shortLight" | "mediumLight" | "longLight" | "shortDark" | "mediumDark" | "longDark") =>
      new Setting(containerEl).setName(name).addColorPicker((c) =>
        c.setValue(s[key]).onChange(async (v) => {
          s[key] = v;
          await plugin.saveSettings();
        }),
      );
    color(t("pace.short"), "shortLight");
    color(t("pace.medium"), "mediumLight");
    color(t("pace.long"), "longLight");
    containerEl.createEl("h4", { text: t("pace.colorsDark") });
    color(t("pace.short"), "shortDark");
    color(t("pace.medium"), "mediumDark");
    color(t("pace.long"), "longDark");
  }
}
