import type { SettingsForm } from "../core/settingDefinitions";
import { Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { FuzzySuggestModal, Modal, Notice, Setting, TFile } from "obsidian";
import { Module } from "../core/module";
import type { Decorator, WindowContext } from "../core/editorHub";
import { escapeRegExp, isWordChar, parseList } from "../core/text";
import { confirmDialog, labelControls } from "../core/ui";
import { t } from "../i18n";
import type { ModuleId, SymbolEntry } from "../settings";

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|avif|bmp|ico)(\?.*)?$/i;

interface Icon {
  src: string | null;
  text: string;
}

interface Compiled {
  re: RegExp;
  exact: Map<string, SymbolEntry>;
  stems: { stem: string; entry: SymbolEntry }[];
  caseSensitive: boolean;
}

interface Match {
  from: number;
  to: number;
  entry: SymbolEntry;
}

/** The little picture shown next to a word. It is a widget: it never becomes part of the note's text. */
class SymbolWidget extends WidgetType {
  constructor(
    private readonly icon: Icon,
    private readonly size: number,
    private readonly side: "before" | "after",
  ) {
    super();
  }

  eq(other: SymbolWidget): boolean {
    return (
      other.icon.src === this.icon.src &&
      other.icon.text === this.icon.text &&
      other.size === this.size &&
      other.side === this.side
    );
  }

  toDOM(view: EditorView): HTMLElement {
    return makeSymbolElement(view.dom.ownerDocument, this.icon, this.size, this.side);
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function makeSymbolElement(doc: Document, icon: Icon, size: number, side: "before" | "after"): HTMLElement {
  const span = doc.adoptNode(createSpan({ cls: `authority-sym is-${side}`, attr: { "aria-hidden": "true" } }));
  span.style.setProperty("--authority-size", String(size));
  if (icon.src) {
    const img = span.createEl("img", { attr: { alt: "" } });
    img.referrerPolicy = "no-referrer";
    img.src = icon.src;
    img.draggable = false;
  } else {
    span.classList.add("is-text");
    span.textContent = icon.text;
  }
  return span;
}

export class SymbolsModule extends Module {
  readonly id: ModuleId = "symbols";
  get name() {
    return t("mod.symbols.name");
  }
  get description() {
    return t("mod.symbols.desc");
  }

  private compiled: Compiled | null = null;
  private icons = new Map<string, Icon>();
  private timer = 0;
  private readonly onceSeen = new WeakMap<Element, Set<string>>();

  load(): void {
    this.plugin.registerMarkdownPostProcessor((el) => {
      if (this.enabled && this.plugin.settings.symbols.showInReading) this.decorateElement(el);
    });
  }

  protected onEnable(): void {
    this.rebuild();
    const refresh = () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.rebuild(), 300);
    };
    // Icons come from vault files, so a rename or a new file may change what an entry shows.
    this.track(this.app.vault.on("create", refresh), this.app.vault);
    this.track(this.app.vault.on("rename", refresh), this.app.vault);
    this.track(this.app.vault.on("delete", refresh), this.app.vault);
    this.cleanup(() => window.clearTimeout(this.timer));
    this.cleanup(() => {
      this.plugin.hub.set("symbols", null);
      this.plugin.documents.clear(this.id);
    });
  }

  onSettingsChanged(): void {
    if (this.enabled) this.rebuild();
  }

  // ------------------------------------------------------------ dictionary

  private rebuild(): void {
    const s = this.plugin.settings.symbols;
    this.plugin.documents.effect(this.id, (doc) => {
      const style = doc.body.style;
      style.setProperty("--authority-sym-gap", `${s.gap}em`);
      style.setProperty("--authority-sym-lift", `${s.lift}em`);
      return () => {
        style.removeProperty("--authority-sym-gap");
        style.removeProperty("--authority-sym-lift");
      };
    });
    this.icons = new Map();
    const exact = new Map<string, SymbolEntry>();
    const stems: Compiled["stems"] = [];
    const patterns: { text: string; len: number }[] = [];
    const norm = (value: string) => value.trim().replace(/\s+/g, " ");

    for (const entry of s.entries) {
      this.icons.set(entry.id, this.resolveIcon(entry));
      for (const raw of entry.terms) {
        const term = norm(raw);
        if (!term) continue;
        const wildcard = term.endsWith("*");
        const body = wildcard ? term.slice(0, -1) : term;
        if (!body) continue;
        const key = s.caseSensitive ? body : body.toLowerCase();
        if (wildcard) stems.push({ stem: key, entry });
        else exact.set(key, entry);
        patterns.push({
          text: escapeRegExp(body).replace(/ /g, "\\s+") + (wildcard ? "[\\p{L}\\p{N}_]*" : ""),
          len: body.length,
        });
      }
    }

    if (!patterns.length) {
      this.compiled = null;
      this.plugin.hub.set("symbols", null);
      return;
    }
    patterns.sort((a, b) => b.len - a.len);
    const re = new RegExp(`(?:${patterns.map((p) => p.text).join("|")})(?![\\p{L}\\p{N}_])`, s.caseSensitive ? "gu" : "giu");
    this.compiled = { re, exact, stems, caseSensitive: s.caseSensitive };
    this.plugin.hub.set("symbols", this.decorator);
  }

  private resolveIcon(entry: SymbolEntry): Icon {
    const raw = entry.icon.trim();
    if (/^https?:\/\//i.test(raw) && IMAGE_EXT.test(raw)) return { src: raw, text: "" };
    if (IMAGE_EXT.test(raw) || raw.includes("/")) {
      const file = this.app.vault.getAbstractFileByPath(raw) ?? this.app.metadataCache.getFirstLinkpathDest(raw, "");
      if (file instanceof TFile) return { src: this.app.vault.getResourcePath(file), text: "" };
    }
    return { src: null, text: raw };
  }

  /** Finds every dictionary word in `text`. Positions are relative to `text`. */
  private find(text: string): Match[] {
    const c = this.compiled;
    if (!c) return [];
    const found: Match[] = [];
    c.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = c.re.exec(text)) !== null) {
      if (isWordChar(text[m.index - 1])) {
        c.re.lastIndex = m.index + ((m[0].codePointAt(0) ?? 0) > 0xffff ? 2 : 1); // starts in the middle of a word
        continue;
      }
      const key = (c.caseSensitive ? m[0] : m[0].toLowerCase()).replace(/\s+/g, " ");
      const entry = c.exact.get(key) ?? c.stems.find((s) => key.startsWith(s.stem))?.entry;
      if (entry) found.push({ from: m.index, to: m.index + m[0].length, entry });
    }
    return found;
  }

  private sideOf(entry: SymbolEntry): "before" | "after" {
    return entry.position ?? this.plugin.settings.symbols.position;
  }

  private sizeOf(entry: SymbolEntry): number {
    return entry.size ?? this.plugin.settings.symbols.size;
  }

  // ------------------------------------------------------------ editor (source and live preview)

  private readonly decorator: Decorator = {
    build: (ctx: WindowContext, out: Range<Decoration>[]) => {
      const s = this.plugin.settings.symbols;
      if (!ctx.livePreview && !s.showInSource) return;
      const matches = this.find(ctx.text);
      let seen = new Set<string>();
      let lineStart = -1;

      for (const match of matches) {
        const start = ctx.from + match.from;
        if (ctx.isProtected(start)) continue;
        const lineFrom = ctx.text.lastIndexOf("\n", match.from - 1) + 1;
        const lineEnd = ctx.text.indexOf("\n", match.from);
        const line = ctx.text.slice(lineFrom, lineEnd < 0 ? undefined : lineEnd);
        if (s.skipHeadings && /^\s{0,3}#{1,6}\s/.test(line)) continue;
        if (insideLinkTarget(line, match.from - lineFrom)) continue;

        if (lineFrom !== lineStart) {
          lineStart = lineFrom;
          seen = new Set();
        }
        if (s.once) {
          if (seen.has(match.entry.id)) continue;
          seen.add(match.entry.id);
        }
        const icon = this.icons.get(match.entry.id);
        if (!icon) continue;
        const side = this.sideOf(match.entry);
        const widget = new SymbolWidget(icon, this.sizeOf(match.entry), side);
        const at = side === "before" ? start : ctx.from + match.to;
        out.push(Decoration.widget({ widget, side: side === "before" ? -1 : 1 }).range(at));
      }
    },
  };

  // ------------------------------------------------------------ reading view

  private decorateElement(root: HTMLElement): void {
    if (!this.compiled) return;
    const s = this.plugin.settings.symbols;
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const parent = node.parentElement;
        if (!parent || node.nodeValue === null || node.nodeValue.trim().length < 2) return NodeFilter.FILTER_REJECT;
        if (parent.closest("code, pre, script, style, .authority-sym, .math, .frontmatter, .metadata-container"))
          return NodeFilter.FILTER_REJECT;
        if (s.skipHeadings && parent.closest("h1, h2, h3, h4, h5, h6")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);

    for (const node of nodes) {
      const matches = this.find(node.data);
      if (!matches.length) continue;
      const block = node.parentElement?.closest("p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote, div") ?? root;
      let seen = this.onceSeen.get(block);
      if (!seen) this.onceSeen.set(block, (seen = new Set()));

      const fragment = root.ownerDocument.adoptNode(createFragment());
      let last = 0;
      for (const match of matches) {
        const icon = this.icons.get(match.entry.id);
        if (!icon || (s.once && seen.has(match.entry.id))) continue;
        seen.add(match.entry.id);
        const side = this.sideOf(match.entry);
        const element = makeSymbolElement(root.ownerDocument, icon, this.sizeOf(match.entry), side);
        const cut = side === "before" ? match.from : match.to;
        fragment.append(node.data.slice(last, cut), element);
        last = cut;
      }
      if (last === 0 && !fragment.childNodes.length) continue;
      fragment.append(node.data.slice(last));
      node.replaceWith(fragment);
    }
  }

  // ------------------------------------------------------------ settings

  defineSettings(form: SettingsForm, redraw: () => void): void {
    const { plugin } = this;
    const s = plugin.settings.symbols;

    form.row()
      .setName(t("sym.dictionary"))
      .setDesc(t("sym.dictionaryDesc"))
      .addButton((b) =>
        b
          .setButtonText(t("sym.add"))
          .setCta()
          .onClick(() => new EntryModal(this, null, redraw).open()),
      )
      .addButton((b) => b.setButtonText(t("sym.editText")).onClick(() => new TextModal(this, redraw).open()));

    form.row(t("sym.entries")).use((setting) => {
      setting.settingEl.addClass("authority-full-row");
      const list = setting.controlEl.createDiv({ cls: "authority-sym-list" });
      if (!s.entries.length) list.createDiv({ cls: "authority-empty", text: t("sym.empty") });
      for (const entry of s.entries) {
        const row = list.createDiv({ cls: "authority-sym-row" });
        const preview = row.createDiv({ cls: "authority-sym-preview" });
        const icon = this.resolveIcon(entry);
        preview.appendChild(makeSymbolElement(preview.ownerDocument, icon, 1.4, "before"));
        row.createDiv({ cls: "authority-sym-terms", text: entry.terms.join(", ") });
        const edit = row.createEl("button", {
          text: t("common.edit"),
          attr: { type: "button", "aria-label": t("common.edit") + ": " + entry.terms.join(", ") },
        });
        edit.addEventListener("click", () => new EntryModal(this, entry, redraw).open());
        const del = row.createEl("button", {
          text: t("common.delete"),
          attr: { type: "button", "aria-label": t("common.delete") + ": " + entry.terms.join(", ") },
        });
        const remove = async () => {
          if (
            !(await confirmDialog(this.app, {
              title: t("sym.dictionary"),
              message: t("sym.deletePrompt", { terms: entry.terms.join(", ") }),
              confirm: t("common.delete"),
              danger: true,
            }))
          )
            return;
          s.entries = s.entries.filter((e) => e.id !== entry.id);
          await plugin.saveSettings();
          redraw();
        };
        del.addEventListener("click", () => void remove());
      }
    });

    form.row().setName(t("sym.position")).addDropdown((d) =>
      d
        .addOptions({ before: t("sym.before"), after: t("sym.after") })
        .setValue(s.position)
        .onChange(async (v) => {
          s.position = v as "before" | "after";
          await plugin.saveSettings();
        }),
    );
    form.row()
      .setName(t("sym.size"))
      .setDesc(t("sym.sizeDesc"))
      .addSlider((sl) =>
        sl
          .setLimits(0.6, 3, 0.05)
          .setValue(s.size)
          .onChange(async (v) => {
            s.size = v;
            await plugin.saveSettings();
          }),
      );
    form.row()
      .setName(t("sym.gap"))
      .setDesc(t("sym.gapDesc"))
      .addSlider((sl) =>
        sl
          .setLimits(0, 1, 0.05)
          .setValue(s.gap)
          .onChange(async (v) => {
            s.gap = v;
            await plugin.saveSettings();
          }),
      );
    form.row()
      .setName(t("sym.lift"))
      .setDesc(t("sym.liftDesc"))
      .addSlider((sl) =>
        sl
          .setLimits(-0.4, 0.5, 0.02)
          .setValue(s.lift)
          .onChange(async (v) => {
            s.lift = v;
            await plugin.saveSettings();
          }),
      );

    const toggle = (
      name: string,
      desc: string,
      key: "once" | "caseSensitive" | "skipHeadings" | "showInSource" | "showInReading",
    ) =>
      form.row()
        .setName(name)
        .setDesc(desc)
        .addToggle((tg) =>
          tg.setValue(s[key]).onChange(async (v) => {
            s[key] = v;
            await plugin.saveSettings();
          }),
        );
    toggle(t("sym.once"), t("sym.onceDesc"), "once");
    toggle(t("sym.case"), t("sym.caseDesc"), "caseSensitive");
    toggle(t("sym.headings"), t("sym.headingsDesc"), "skipHeadings");
    toggle(t("sym.source"), t("sym.sourceDesc"), "showInSource");
    toggle(t("sym.reading"), t("sym.readingDesc"), "showInReading");
  }

  /** Terms usable by other modules (names for Linguo), without wildcards. */
  plainTerms(): string[] {
    return this.plugin.settings.symbols.entries.flatMap((e) => e.terms.filter((term) => !term.endsWith("*")));
  }
}

/** True when `index` is in the address part of [[address|alias]], which Live Preview hides. */
function insideLinkTarget(line: string, index: number): boolean {
  const open = line.lastIndexOf("[[", index);
  if (open < 0) return false;
  const close = line.indexOf("]]", open);
  if (close < 0 || close < index) return false;
  const pipe = line.indexOf("|", open);
  return pipe >= 0 && pipe >= index && pipe < close;
}

// ---------------------------------------------------------------- dictionary editing

function newId(): string {
  return `s${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

class ImagePicker extends FuzzySuggestModal<TFile> {
  constructor(
    app: SymbolsModule["app"],
    private readonly onPick: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder(t("sym.pickImage"));
  }
  getItems(): TFile[] {
    return this.app.vault.getFiles().filter((f) => IMAGE_EXT.test(f.name));
  }
  getItemText(file: TFile): string {
    return file.path;
  }
  onChooseItem(file: TFile): void {
    this.onPick(file);
  }
}

class EntryModal extends Modal {
  private terms: string;
  private icon: string;
  private position: "default" | "before" | "after";
  private size: number | null;

  constructor(
    private readonly module: SymbolsModule,
    private readonly entry: SymbolEntry | null,
    private readonly done: () => void,
  ) {
    super(module.host.app);
    this.terms = entry?.terms.join(", ") ?? "";
    this.icon = entry?.icon ?? "";
    this.position = entry?.position ?? "default";
    this.size = entry?.size ?? null;
  }

  onOpen(): void {
    const { contentEl } = this;
    this.contentEl.addClass("authority-dialog");
    this.titleEl.setText(this.entry ? t("sym.editEntry") : t("sym.newEntry"));

    new Setting(contentEl)
      .setName(t("sym.terms"))
      .setDesc(t("sym.termsDesc"))
      .addTextArea((a) => {
        a.setPlaceholder("Россия, РФ, Росси*")
          .setValue(this.terms)
          .onChange((v) => (this.terms = v));
        a.inputEl.rows = 2;
      });

    let iconInput: HTMLInputElement | null = null;
    new Setting(contentEl)
      .setName(t("sym.icon"))
      .setDesc(t("sym.iconDesc"))
      .addText((tx) => {
        iconInput = tx.inputEl;
        tx.setPlaceholder("🇷🇺  /  Flags/ru.svg")
          .setValue(this.icon)
          .onChange((v) => (this.icon = v));
      })
      .addButton((b) =>
        b.setButtonText(t("sym.pick")).onClick(() =>
          new ImagePicker(this.app, (file) => {
            this.icon = file.path;
            if (iconInput) iconInput.value = file.path;
          }).open(),
        ),
      );

    new Setting(contentEl).setName(t("sym.entryPosition")).addDropdown((d) =>
      d
        .addOptions({ default: t("sym.useDefault"), before: t("sym.before"), after: t("sym.after") })
        .setValue(this.position)
        .onChange((v) => (this.position = v as typeof this.position)),
    );
    new Setting(contentEl)
      .setName(t("sym.entrySize"))
      .setDesc(t("sym.entrySizeDesc"))
      .addText((tx) =>
        tx
          .setPlaceholder("1.15")
          .setValue(this.size ? String(this.size) : "")
          .onChange((v) => {
            const n = parseFloat(v.replace(",", "."));
            this.size = Number.isFinite(n) && n > 0 ? n : null;
          }),
      );

    new Setting(contentEl)
      .addButton((b) => b.setButtonText(t("common.cancel")).onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(t("common.save"))
          .setCta()
          .onClick(async () => {
            const terms = parseList(this.terms);
            if (!terms.length || !this.icon.trim()) {
              new Notice(`Authority: ${t("sym.needBoth")}`);
              return;
            }
            const s = this.module.host.settings.symbols;
            const next: SymbolEntry = {
              ...this.entry,
              id: this.entry?.id ?? newId(),
              terms,
              icon: this.icon.trim(),
              position: this.position === "default" ? undefined : this.position,
              size: this.size ?? undefined,
            };
            s.entries = this.entry ? s.entries.map((e) => (e.id === next.id ? next : e)) : [...s.entries, next];
            await this.module.host.saveSettings();
            this.close();
            this.done();
          }),
      );
    labelControls(this.contentEl);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** The whole dictionary as text, one entry per line: `terms = icon ; before ; 1.4`. Handy on a phone. */
class TextModal extends Modal {
  private text: string;

  constructor(
    private readonly module: SymbolsModule,
    private readonly done: () => void,
  ) {
    super(module.host.app);
    this.text = module["plugin"].settings.symbols.entries
      .map((e) => `${e.terms.join(", ")} = ${e.icon}${e.position ? ` ; ${e.position}` : ""}${e.size ? ` ; ${e.size}` : ""}`)
      .join("\n");
  }

  onOpen(): void {
    this.contentEl.addClass("authority-dialog");
    this.titleEl.setText(t("sym.textTitle"));
    const label = this.contentEl.createEl("label", { cls: "setting-item-description", text: t("sym.textHelp") });
    const area = label.createEl("textarea", { cls: "authority-sym-text" });
    area.value = this.text;
    area.rows = 12;
    area.addEventListener("input", () => (this.text = area.value));

    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(t("common.cancel")).onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(t("common.save"))
          .setCta()
          .onClick(async () => {
            const previous = this.module.host.settings.symbols.entries;
            const entries: SymbolEntry[] = [];
            const badLine = (n: number) => {
              new Notice(`Authority: ${t("sym.lineInvalid", { n })}`);
              area.focus();
            };
            const used = new Set<string>();
            let n = 0;
            for (const line of this.text.split("\n")) {
              n++;
              if (!line.trim()) continue;
              const eq = line.indexOf("=");
              if (eq < 0) return badLine(n);
              const terms = parseList(line.slice(0, eq).replace(/,/g, "\n"));
              const [icon, ...options] = line
                .slice(eq + 1)
                .split(";")
                .map((p) => p.trim());
              if (!terms.length || !icon) return badLine(n);
              const entry: SymbolEntry = { id: newId(), terms, icon };
              for (const option of options) {
                if (option === "before" || option === "after") entry.position = option;
                else if (Number.isFinite(Number(option)) && Number(option) > 0) entry.size = Number(option);
                else return badLine(n);
              }
              // Keep the id of an unchanged entry, so nothing else depends on a new one.
              const same = previous.find((p) => !used.has(p.id) && JSON.stringify(p.terms) === JSON.stringify(terms));
              if (same) {
                entry.id = same.id;
                used.add(same.id);
              }
              entries.push({ ...same, ...entry, position: entry.position, size: entry.size });
            }
            if (
              !entries.length &&
              previous.length &&
              !(await confirmDialog(this.app, {
                title: t("sym.dictionary"),
                message: t("sym.clear"),
                confirm: t("common.delete"),
                danger: true,
              }))
            )
              return;
            this.module.host.settings.symbols.entries = entries;
            await this.module.host.saveSettings();
            this.close();
            this.done();
          }),
      );
    labelControls(this.contentEl);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
