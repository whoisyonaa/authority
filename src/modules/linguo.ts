import type { SettingsForm } from "../core/settingDefinitions";
import { Range } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import { Editor, Notice } from "obsidian";
import { Module } from "../core/module";
import type { Decorator, WindowContext } from "../core/editorHub";
import { QuickToggle } from "../core/toggle";
import { protectedSelection, applyTextToEditor } from "../core/ui";
import { findProtected, makeRangeCursor } from "../core/protect";
import { LETTERS_RE, hexToRgba, isCyrillic, isLatin, levenshtein, parseList, startsUpper } from "../core/text";
import { buildYoMap } from "../data/yo";
import { t, tp } from "../i18n";
import type { ModuleId } from "../settings";
import type { SymbolsModule } from "./symbols";

/** Latin letters that look like Cyrillic ones, and the other way round. */
const LAT_TO_CYR: Record<string, string> = {
  a: "а",
  c: "с",
  e: "е",
  o: "о",
  p: "р",
  x: "х",
  y: "у",
  k: "к",
  m: "м",
  t: "т",
  h: "н",
  b: "в",
  A: "А",
  B: "В",
  C: "С",
  E: "Е",
  H: "Н",
  K: "К",
  M: "М",
  O: "О",
  P: "Р",
  T: "Т",
  X: "Х",
  Y: "У",
};
const CYR_TO_LAT: Record<string, string> = Object.fromEntries(Object.entries(LAT_TO_CYR).map(([l, c]) => [c, l]));

const MIXED = Decoration.mark({ class: "authority-ling-mixed" });
const NAME = Decoration.mark({ class: "authority-ling-name" });
const YO = Decoration.mark({ class: "authority-ling-yo" });

interface MixedInfo {
  /** The script most letters of the word belong to. */
  target: "cyr" | "lat";
  /** Fixed spelling, or null if some stray letter has no look-alike. */
  fixed: string | null;
}

/** Cyrillic word with a Latin letter in it (or the opposite). Null if the word is clean. */
export function checkMixed(word: string): MixedInfo | null {
  let cyr = 0;
  let lat = 0;
  for (const ch of word) {
    if (isCyrillic(ch)) cyr++;
    else if (isLatin(ch)) lat++;
  }
  if (!cyr || !lat) return null;
  const target = cyr >= lat ? "cyr" : "lat";
  let fixable = true;
  const fixed = [...word]
    .map((ch) => {
      if (target === "cyr" && isLatin(ch)) {
        const to = LAT_TO_CYR[ch];
        if (!to) fixable = false;
        return to ?? ch;
      }
      if (target === "lat" && isCyrillic(ch)) {
        const to = CYR_TO_LAT[ch];
        if (!to) fixable = false;
        return to ?? ch;
      }
      return ch;
    })
    .join("");
  return { target, fixed: fixable ? fixed : null };
}

/** Matches the case of `source` for a replacement word. */
function matchCase(source: string, replacement: string): string {
  if (source.length > 1 && source === source.toUpperCase() && source !== source.toLowerCase()) return replacement.toUpperCase();
  if (startsUpper(source)) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  return replacement;
}

export class LinguoModule extends Module {
  readonly id: ModuleId = "linguo";
  get name() {
    return t("mod.linguo.name");
  }
  get description() {
    return t("mod.linguo.desc");
  }

  private names: string[] = [];
  private nameSet = new Set<string>();
  private nameCache = new Map<string, string | null>();
  private yoMap = new Map<string, string>();
  private yoMode: "off" | "auto" | "always" | "never" = "off";

  private readonly toggle = new QuickToggle(this.plugin, {
    icon: "shield-check",
    title: "cmd.linguoToggle",
    commandId: "linguo-toggle",
    message: "ling.toggled",
    isActive: () => this.plugin.settings.linguo.active,
    setActive: async (value) => {
      this.plugin.settings.linguo.active = value;
      await this.plugin.saveSettings();
    },
    isEnabled: () => this.enabled,
  });

  load(): void {
    this.toggle.register();

    this.plugin.addLocalizedCommand("cmd.fixMixed", {
      id: "fix-mixed",
      editorCheckCallback: (checking, editor) => {
        if (!this.enabled) return false;
        if (!checking) this.fixMixedIn(editor);
        return true;
      },
    });
    this.plugin.addLocalizedCommand("cmd.fixYo", {
      id: "fix-yo",
      editorCheckCallback: (checking, editor) => {
        if (!this.enabled) return false;
        if (!checking) this.fixYoIn(editor);
        return true;
      },
    });
  }

  protected onEnable(): void {
    this.apply();
    // A fix suggestion in the context menu (long-press on a phone).
    this.track(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        const hit = this.suggestionAt(editor);
        if (!hit) return;
        const previous = editor.getRange(hit.from, hit.to);
        menu.addItem((item) =>
          item
            .setTitle(hit.title)
            .setIcon("spell-check")
            .onClick(() => {
              if (editor.getRange(hit.from, hit.to) === previous) editor.replaceRange(hit.replacement, hit.from, hit.to);
            }),
        );
      }),
      this.app.workspace,
    );
  }

  protected onDisable(): void {
    this.plugin.hub.set("linguo", null);
    this.toggle.remove();
    this.plugin.documents.clear(this.id);
  }

  onSettingsChanged(): void {
    if (this.enabled) this.apply();
  }

  private apply(): void {
    const s = this.plugin.settings.linguo;
    const symbols = this.plugin.moduleList.find((m) => m.id === "symbols") as SymbolsModule | undefined;
    const fromDictionary = symbols?.enabled ? symbols.plainTerms() : [];
    this.names = [...new Set([...parseList(s.extraNames), ...fromDictionary].map((n) => n.trim()).filter((n) => n.length >= 4))];
    this.nameSet = new Set(this.names.map((n) => n.toLowerCase()));
    this.nameCache.clear();
    this.yoMode = s.yo;
    this.yoMap = buildYoMap(parseList(s.yoExtra));

    this.plugin.documents.effect(this.id, (doc) => {
      const body = doc.body;
      for (const [name, color] of [
        ["mixed", s.colorMixed],
        ["name", s.colorNames],
        ["yo", s.colorYo],
      ] as const) {
        body.style.setProperty(`--authority-ling-${name}`, color);
        body.style.setProperty(`--authority-ling-${name}-bg`, hexToRgba(color, s.opacity));
      }
      return () => {
        for (const suffix of ["mixed", "name", "yo"]) {
          body.style.removeProperty(`--authority-ling-${suffix}`);
          body.style.removeProperty(`--authority-ling-${suffix}-bg`);
        }
      };
    });
    this.plugin.hub.set("linguo", s.active ? this.decorator : null);
    this.toggle.sync();
  }

  // ------------------------------------------------------------ checks

  /** The correct spelling of a name this word is probably a typo of, or null. Cached, because texts repeat words. */
  private nameTypo(word: string): string | null {
    const s = this.plugin.settings.linguo;
    const lower = word.toLowerCase();
    if (lower.length < 4 || this.nameSet.has(lower)) return null;
    if (s.onlyCapitalized && !startsUpper(word)) return null;
    const cached = this.nameCache.get(lower);
    if (cached !== undefined) return cached;

    let best: string | null = null;
    let bestDistance = s.maxDistance + 1;
    for (const name of this.names) {
      const canon = name.toLowerCase();
      // Short names tolerate fewer mistakes: one slip in "Алиса" is a typo, in "Ян" it is another word.
      const limit = Math.min(s.maxDistance, canon.length >= 8 ? 2 : canon.length >= 5 ? 1 : 0);
      // A slip rarely changes the first letter. Requiring it keeps "Лиса" from being taken for "Алиса".
      if (limit === 0 || canon[0] !== lower[0] || Math.abs(canon.length - lower.length) > limit + 3) continue;

      // The word may be an inflected form: "Артуриусу" is fine, "Артериусу" is not.
      const stem = canon.length > 5 ? canon.slice(0, canon.length - 2) : canon;
      let d = levenshtein(lower, canon, limit);
      if (lower.length > stem.length && lower.length <= canon.length + 3) {
        d = Math.min(d, levenshtein(lower.slice(0, stem.length), stem, limit));
        if (lower.startsWith(stem)) d = 0; // a normal inflection of this very name
      }
      if (d >= 1 && d <= limit && d < bestDistance) {
        best = name;
        bestDistance = d;
      } else if (d === 0) {
        best = null;
        bestDistance = 0;
        break;
      }
    }
    const result = bestDistance >= 1 && bestDistance <= s.maxDistance ? best : null;
    if (this.nameCache.size > 5000) this.nameCache.clear();
    this.nameCache.set(lower, result);
    return result;
  }

  /** The ё spelling a word should have under the current mode, or null. */
  private yoFix(word: string, docHasYo: boolean): string | null {
    const mode = this.yoMode;
    if (mode === "off") return null;
    if (mode === "never") return /[ёЁ]/.test(word) ? matchCase(word, word.toLowerCase().replace(/ё/g, "е")) : null;
    if (mode === "auto" && !docHasYo) return null;
    const hit = this.yoMap.get(word.toLowerCase());
    return hit ? matchCase(word, hit) : null;
  }

  // ------------------------------------------------------------ highlighting

  private readonly decorator: Decorator = {
    build: (ctx: WindowContext, out: Range<Decoration>[]) => {
      const s = this.plugin.settings.linguo;
      const docHasYo = this.yoMode === "auto" ? ctx.view.state.doc.sliceString(0, 300000).search(/[ёЁ]/) >= 0 : false;
      for (const tok of ctx.tokens()) {
        if (ctx.isProtected(tok.from)) continue;
        if (s.mixed && checkMixed(tok.text)) {
          out.push(MIXED.range(tok.from, tok.to));
          continue;
        }
        if (s.names && this.names.length && this.nameTypo(tok.text)) {
          out.push(NAME.range(tok.from, tok.to));
          continue;
        }
        if (this.yoMode !== "off" && tok.text.length > 2 && this.yoFix(tok.text, docHasYo)) out.push(YO.range(tok.from, tok.to));
      }
    },
  };

  // ------------------------------------------------------------ fixes

  /** A suggestion for the word under the cursor, for the context menu. */
  private suggestionAt(
    editor: Editor,
  ): { title: string; replacement: string; from: { line: number; ch: number }; to: { line: number; ch: number } } | null {
    const cursor = editor.getCursor();
    const line = editor.getLine(cursor.line);
    LETTERS_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = LETTERS_RE.exec(line)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (cursor.ch < start || cursor.ch > end) continue;
      const word = m[0];
      const from = { line: cursor.line, ch: start };
      const to = { line: cursor.line, ch: end };
      const position = editor.posToOffset(from);
      if (findProtected(editor.getValue(), this.plugin.settings.protect).some(([a, b]) => a <= position && position < b))
        return null;
      const s = this.plugin.settings.linguo;

      if (s.mixed) {
        const mixed = checkMixed(word);
        if (mixed?.fixed) return { title: t("ling.menuMixed", { word: mixed.fixed }), replacement: mixed.fixed, from, to };
      }
      if (s.names) {
        const name = this.nameTypo(word);
        if (name) return { title: t("ling.menuName", { word: name }), replacement: matchCase(word, name), from, to };
      }
      if (this.yoMode !== "off") {
        const docHasYo = /[ёЁ]/.test(editor.getValue());
        const yo = this.yoFix(word, docHasYo);
        if (yo) return { title: t("ling.menuYo", { word: yo }), replacement: yo, from, to };
      }
      return null;
    }
    return null;
  }

  private fixMixedIn(editor: Editor): void {
    if (protectedSelection(editor, this.plugin.settings.protect)) return;
    const source = editor.getSelection() || editor.getValue();
    const result = this.rewrite(source, (word) => checkMixed(word)?.fixed ?? null);
    this.finish(editor, result, source, "ling.fixedMixed");
  }

  private fixYoIn(editor: Editor): void {
    if (protectedSelection(editor, this.plugin.settings.protect)) return;
    const source = editor.getSelection() || editor.getValue();
    const docHasYo = /[ёЁ]/.test(editor.getValue());
    const mode = this.yoMode === "off" ? "always" : this.yoMode;
    const previous = this.yoMode;
    this.yoMode = mode;
    const result = this.rewrite(source, (word) => this.yoFix(word, docHasYo));
    this.yoMode = previous;
    this.finish(editor, result, source, "ling.fixedYo");
  }

  private rewrite(text: string, fix: (word: string) => string | null): { text: string; count: number } {
    const inProtected = makeRangeCursor(findProtected(text, this.plugin.settings.protect));
    let count = 0;
    LETTERS_RE.lastIndex = 0;
    const out = text.replace(LETTERS_RE, (word: string, offset: number) => {
      if (inProtected(offset)) return word;
      const fixed = fix(word);
      if (fixed === null || fixed === word) return word;
      count++;
      return fixed;
    });
    return { text: out, count };
  }

  private finish(
    editor: Editor,
    result: { text: string; count: number },
    source: string,
    key: "ling.fixedMixed" | "ling.fixedYo",
  ): void {
    if (!result.count) {
      new Notice(`Authority: ${t("ling.nothing")}`);
      return;
    }
    if (editor.getSelection()) editor.replaceSelection(result.text);
    else if (result.text !== source) applyTextToEditor(editor, result.text);
    new Notice(`Authority: ${t(key, { n: tp("unit.words", result.count) })}`);
  }

  // ------------------------------------------------------------ settings

  defineSettings(form: SettingsForm): void {
    const { plugin } = this;
    const s = plugin.settings.linguo;

    form.row()
      .setName(t("ling.active"))
      .setDesc(t("ling.activeDesc"))
      .addToggle((tg) =>
        tg.setValue(s.active).onChange(async (v) => {
          s.active = v;
          await plugin.saveSettings();
        }),
      );

    form.row()
      .setName(t("ling.mixed"))
      .setDesc(t("ling.mixedDesc"))
      .addToggle((tg) =>
        tg.setValue(s.mixed).onChange(async (v) => {
          s.mixed = v;
          await plugin.saveSettings();
        }),
      );

    form.row()
      .setName(t("ling.names"))
      .setDesc(t("ling.namesDesc"))
      .addToggle((tg) =>
        tg.setValue(s.names).onChange(async (v) => {
          s.names = v;
          await plugin.saveSettings();
        }),
      );
    form.row()
      .setName(t("ling.extraNames"))
      .setDesc(t("ling.extraNamesDesc"))
      .addTextArea((a) => {
        a.setPlaceholder("Артуриус, Эльдория")
          .setValue(s.extraNames)
          .onChange(async (v) => {
            s.extraNames = v;
            await plugin.saveSettings();
          });
        a.inputEl.rows = 3;
      });
    form.row()
      .setName(t("ling.distance"))
      .setDesc(t("ling.distanceDesc"))
      .addSlider((sl) =>
        sl
          .setLimits(1, 2, 1)
          .setValue(s.maxDistance)
          .onChange(async (v) => {
            s.maxDistance = v;
            await plugin.saveSettings();
          }),
      );
    form.row()
      .setName(t("ling.capitalized"))
      .setDesc(t("ling.capitalizedDesc"))
      .addToggle((tg) =>
        tg.setValue(s.onlyCapitalized).onChange(async (v) => {
          s.onlyCapitalized = v;
          await plugin.saveSettings();
        }),
      );

    form.row()
      .setName(t("ling.yo"))
      .setDesc(t("ling.yoDesc"))
      .addDropdown((d) =>
        d
          .addOptions({ off: t("ling.yoOff"), auto: t("ling.yoAuto"), always: t("ling.yoAlways"), never: t("ling.yoNever") })
          .setValue(s.yo)
          .onChange(async (v) => {
            s.yo = v as typeof s.yo;
            await plugin.saveSettings();
          }),
      );
    form.row()
      .setName(t("ling.yoExtra"))
      .setDesc(t("ling.yoExtraDesc"))
      .addTextArea((a) => {
        a.setPlaceholder("Лёвушка, Алёнушка")
          .setValue(s.yoExtra)
          .onChange(async (v) => {
            s.yoExtra = v;
            await plugin.saveSettings();
          });
        a.inputEl.rows = 2;
      });

    form.row().setName(t("common.intensity")).addSlider((sl) =>
      sl
        .setLimits(0.1, 0.8, 0.05)
        .setValue(s.opacity)
        .onChange(async (v) => {
          s.opacity = v;
          await plugin.saveSettings();
        }),
    );
    const color = (name: string, key: "colorMixed" | "colorNames" | "colorYo") =>
      form.row().setName(name).addColorPicker((c) =>
        c.setValue(s[key]).onChange(async (v) => {
          s[key] = v;
          await plugin.saveSettings();
        }),
      );
    color(t("ling.colorMixed"), "colorMixed");
    color(t("ling.colorNames"), "colorNames");
    color(t("ling.colorYo"), "colorYo");

    form.row()
      .setName(t("ling.fixNow"))
      .setDesc(t("ling.fixNowDesc"))
      .addButton((b) =>
        b.setButtonText(t("ling.fixMixedBtn")).onClick(() => {
          const editor = this.app.workspace.activeEditor?.editor;
          if (editor) this.fixMixedIn(editor);
          else new Notice(`Authority: ${t("common.openNote")}`);
        }),
      )
      .addButton((b) =>
        b.setButtonText(t("ling.fixYoBtn")).onClick(() => {
          const editor = this.app.workspace.activeEditor?.editor;
          if (editor) this.fixYoIn(editor);
          else new Notice(`Authority: ${t("common.openNote")}`);
        }),
      );
  }
}
