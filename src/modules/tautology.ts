import type { SettingsForm } from "../core/settingDefinitions";
import { Range } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import { Module } from "../core/module";
import type { Decorator, WindowContext } from "../core/editorHub";
import { stem } from "../core/stemmer";
import { QuickToggle } from "../core/toggle";
import { hexToRgba, isWordChar, parseList, phraseRegex, startsUpper } from "../core/text";
import { t } from "../i18n";
import type { ModuleId } from "../settings";
import { DEFAULT_IGNORE, DEFAULT_STOP } from "../data/wordlists";

const SAME = Decoration.mark({ class: "authority-taut-same" });
const STEM = Decoration.mark({ class: "authority-taut-stem" });
const STOP = Decoration.mark({ class: "authority-taut-stop" });

interface Word {
  from: number;
  to: number;
  lower: string;
  stem: string;
}

/** Highlights repeated and related words that sit too close together, and filler words. */
export class TautologyModule extends Module {
  readonly id: ModuleId = "tautology";
  get name() {
    return t("mod.tautology.name");
  }
  get description() {
    return t("mod.tautology.desc");
  }

  private ignore = new Set<string>();
  private stopRe: RegExp | null = null;
  private readonly toggle = new QuickToggle(this.plugin, {
    icon: "highlighter",
    title: "cmd.tautologyToggle",
    commandId: "tautology-toggle",
    message: "taut.toggled",
    isActive: () => this.plugin.settings.tautology.active,
    setActive: async (value) => {
      this.plugin.settings.tautology.active = value;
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
    this.plugin.hub.set("tautology", null);
    this.toggle.remove();
    this.plugin.documents.clear(this.id);
  }

  onSettingsChanged(): void {
    if (this.enabled) this.apply();
  }

  private apply(): void {
    const s = this.plugin.settings.tautology;
    this.ignore = new Set(parseList(s.ignoreList).map((w) => w.toLowerCase()));
    this.stopRe = s.stopWords ? phraseRegex(parseList(s.stopList)) : null;

    this.plugin.documents.effect(this.id, (doc) => {
      const body = doc.body;
      body.classList.toggle("authority-taut-bg", s.style === "background");
      body.classList.toggle("authority-taut-ul", s.style === "underline");
      for (const [name, color] of [["same", s.colorSame], ["stem", s.colorStem], ["stop", s.colorStop]] as const) {
        body.style.setProperty(`--authority-taut-${name}`, color);
        body.style.setProperty(`--authority-taut-${name}-bg`, hexToRgba(color, s.opacity));
      }
      return () => {
        for (const suffix of ["same", "stem", "stop"]) {
          body.style.removeProperty(`--authority-taut-${suffix}`);
          body.style.removeProperty(`--authority-taut-${suffix}-bg`);
        }
        body.classList.remove("authority-taut-bg", "authority-taut-ul");
      };
    });
    this.plugin.hub.set("tautology", s.active ? this.decorator : null);
    this.toggle.sync();
  }

  private readonly decorator: Decorator = {
    build: (ctx: WindowContext, out: Range<Decoration>[]) => {
      const s = this.plugin.settings.tautology;
      const tokens = ctx.tokens();

      // Words that take part in the comparison.
      const words: (Word | null)[] = tokens.map((tok) => {
        if (tok.text.length < s.minLength) return null;
        const lower = tok.text.toLowerCase();
        if (this.ignore.has(lower)) return null;
        if (s.ignoreCapitalized && startsUpper(tok.text)) return null;
        if (ctx.isProtected(tok.from)) return null;
        return { from: tok.from, to: tok.to, lower, stem: stem(lower) };
      });

      const marks = new Map<number, "same" | "stem">();
      for (let j = 0; j < words.length; j++) {
        const b = words[j];
        if (!b) continue;
        for (let i = j - 1; i >= 0 && j - i <= s.radius; i--) {
          const a = words[i];
          if (!a) continue;
          if (s.sameWord && a.lower === b.lower) {
            marks.set(i, "same");
            marks.set(j, "same");
          } else if (s.sameStem && a.stem.length >= 3 && a.stem === b.stem) {
            if (marks.get(i) !== "same") marks.set(i, "stem");
            if (marks.get(j) !== "same") marks.set(j, "stem");
          }
        }
      }
      for (const [i, kind] of marks) {
        const w = words[i];
        if (w) out.push((kind === "same" ? SAME : STEM).range(w.from, w.to));
      }

      // Filler words and phrases.
      const re = this.stopRe;
      if (re) {
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(ctx.text)) !== null) {
          if (isWordChar(ctx.text[m.index - 1])) {
            re.lastIndex = m.index + ((m[0].codePointAt(0) ?? 0) > 0xffff ? 2 : 1);
            continue;
          }
          const from = ctx.from + m.index;
          if (!ctx.isProtected(from)) out.push(STOP.range(from, from + m[0].length));
        }
      }
    },
  };

  defineSettings(form: SettingsForm, redraw: () => void): void {
    const { plugin } = this;
    const s = plugin.settings.tautology;

    form.row()
      .setName(t("taut.active"))
      .setDesc(t("taut.activeDesc"))
      .addToggle((tg) =>
        tg.setValue(s.active).onChange(async (v) => {
          s.active = v;
          await plugin.saveSettings();
        }),
      );
    form.row().setName(t("taut.radius")).setDesc(t("taut.radiusDesc")).addSlider((sl) =>
      sl.setLimits(3, 80, 1).setValue(s.radius).onChange(async (v) => {
        s.radius = v;
        await plugin.saveSettings();
      }),
    );
    form.row().setName(t("taut.minLength")).setDesc(t("taut.minLengthDesc")).addSlider((sl) =>
      sl.setLimits(2, 9, 1).setValue(s.minLength).onChange(async (v) => {
        s.minLength = v;
        await plugin.saveSettings();
      }),
    );

    const toggle = (name: string, desc: string, key: "sameWord" | "sameStem" | "ignoreCapitalized" | "stopWords") =>
      form.row()
        .setName(name)
        .setDesc(desc)
        .addToggle((tg) =>
          tg.setValue(s[key]).onChange(async (v) => {
            s[key] = v;
            await plugin.saveSettings();
          }),
        );
    toggle(t("taut.sameWord"), t("taut.sameWordDesc"), "sameWord");
    toggle(t("taut.sameStem"), t("taut.sameStemDesc"), "sameStem");
    toggle(t("taut.capitalized"), t("taut.capitalizedDesc"), "ignoreCapitalized");
    toggle(t("taut.stopWords"), t("taut.stopWordsDesc"), "stopWords");

    form.row()
      .setName(t("taut.stopList"))
      .setDesc(t("taut.stopListDesc"))
      .addTextArea((a) => {
        a.setValue(s.stopList).onChange(async (v) => {
          s.stopList = v;
          await plugin.saveSettings();
        });
        a.inputEl.rows = 5;
      })
      .addExtraButton((b) =>
        b.setIcon("rotate-ccw").setTooltip(t("common.reset")).onClick(async () => {
          s.stopList = DEFAULT_STOP;
          await plugin.saveSettings();
          redraw();
        }),
      );
    form.row()
      .setName(t("taut.ignoreList"))
      .setDesc(t("taut.ignoreListDesc"))
      .addTextArea((a) => {
        a.setValue(s.ignoreList).onChange(async (v) => {
          s.ignoreList = v;
          await plugin.saveSettings();
        });
        a.inputEl.rows = 5;
      })
      .addExtraButton((b) =>
        b.setIcon("rotate-ccw").setTooltip(t("common.reset")).onClick(async () => {
          s.ignoreList = DEFAULT_IGNORE;
          await plugin.saveSettings();
          redraw();
        }),
      );

    form.row()
      .setName(t("common.style"))
      .addDropdown((d) =>
        d.addOptions({ background: t("common.styleBg"), underline: t("common.styleUl") }).setValue(s.style).onChange(async (v) => {
          s.style = v as "background" | "underline";
          await plugin.saveSettings();
        }),
      );
    form.row().setName(t("common.intensity")).addSlider((sl) =>
      sl.setLimits(0.1, 0.8, 0.05).setValue(s.opacity).onChange(async (v) => {
        s.opacity = v;
        await plugin.saveSettings();
      }),
    );
    const color = (name: string, key: "colorSame" | "colorStem" | "colorStop") =>
      form.row().setName(name).addColorPicker((c) =>
        c.setValue(s[key]).onChange(async (v) => {
          s[key] = v;
          await plugin.saveSettings();
        }),
      );
    color(t("taut.colorSame"), "colorSame");
    color(t("taut.colorStem"), "colorStem");
    color(t("taut.colorStop"), "colorStop");
  }
}
