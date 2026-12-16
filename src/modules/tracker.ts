import { EditorView, ViewUpdate } from "@codemirror/view";
import { Notice, Platform, Setting, TFile, editorInfoField } from "obsidian";
import { Module } from "../core/module";
import {
  DayStat,
  Metric,
  Summary,
  StreakResult,
  addDays,
  addMonths,
  computeStreak,
  dayKey,
  emptyDay,
  metricOf,
  summarize,
  weekday,
} from "../core/stats";
import { parseList } from "../core/text";
import { confirmDialog } from "../core/ui";
import { currentLang, t, tp } from "../i18n";
import type { ModuleId } from "../settings";
import { fresh, StatsFile, StatsStorage } from "../core/storage";
import { writingDelta, WritingDelta } from "../core/editing";
import { SummaryModal, TrackerView, PassageModal, VIEW_TYPE } from "./panel";

const SAVE_DELAY = 12000;
const KEEP_HOURLY_DAYS = 120;
type Edit = { path: string; date: Date; delta: WritingDelta };

export class TrackerModule extends Module {
  readonly id: ModuleId = "tracker";
  get name() {
    return t("mod.tracker.name");
  }
  get description() {
    return t("mod.tracker.desc");
  }

  stats: StatsFile = fresh();
  ready = false;

  private readonly storage = new StatsStorage(this.app.vault.adapter, this.file);
  private startup: Promise<void> | null = null;
  private pending: Edit[] = [];
  private resetting: Array<() => void> | null = null;
  loadFailed = false;
  saveFailed = false;
  private cachedStreak: { key: string; result: StreakResult } | null = null;
  private offDates = "";
  private offRanges: string[][] = [];
  private epoch = 0;
  private editedToday = new Set<string>();
  private currentDay = "";
  private saveTimer = 0;
  private notifyTimer = 0;
  private dirty = false;
  private readonly listeners = new Set<() => void>();
  private statusEl: HTMLElement | null = null;
  private ribbonEl: HTMLElement | null = null;

  // ------------------------------------------------------------ setup

  load(): void {
    this.plugin.registerView(VIEW_TYPE, (leaf) => new TrackerView(leaf, this));
    this.plugin.registerEditorExtension(EditorView.updateListener.of((update) => this.onUpdate(update)));

    this.plugin.addLocalizedCommand("cmd.openPanel", {
      id: "open-panel",
      checkCallback: (checking) => {
        if (!this.enabled) return false;
        if (!checking) void this.openPanel();
        return true;
      },
    });
    this.plugin.addLocalizedCommand("cmd.passage", {
      id: "analyze-passage",
      editorCheckCallback: (checking, editor) => {
        if (!this.enabled) return false;
        if (!checking) {
          const selection = editor.getSelection();
          new PassageModal(this, selection || editor.getValue(), Boolean(selection)).open();
        }
        return true;
      },
    });
    this.plugin.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        if (!this.enabled || !editor.somethingSelected()) return;
        menu.addItem((item) =>
          item
            .setTitle(t("cmd.passage"))
            .setIcon("text-select")
            .onClick(() => {
              const selection = editor.getSelection();
              if (selection) new PassageModal(this, selection, true).open();
            }),
        );
      }),
    );
    this.plugin.addLocalizedCommand("cmd.monthReport", {
      id: "month-report",
      checkCallback: (checking) => {
        if (!this.enabled) return false;
        if (!this.ready) return false;
        if (!checking) new SummaryModal(this, "month", addMonths(this.todayKey().slice(0, 7), 0)).open();
        return true;
      },
    });
    this.plugin.addLocalizedCommand("cmd.yearReport", {
      id: "year-report",
      checkCallback: (checking) => {
        if (!this.enabled) return false;
        if (!this.ready) return false;
        if (!checking) new SummaryModal(this, "year", this.todayKey().slice(0, 4)).open();
        return true;
      },
    });
  }

  protected onEnable(): void {
    const epoch = ++this.epoch;
    if (!this.startup) this.startup = this.loadStats();
    void this.startup.then(() => {
      if (!this.enabled || this.epoch !== epoch) return;
      this.ready = !this.loadFailed;
      if (this.ready) {
        for (const edit of this.pending) this.record(edit);
        this.today();
        this.checkSummaries();
      }
      this.pending = [];
      this.notify();
    });

    this.app.workspace.onLayoutReady(() => {
      if (!this.enabled || this.epoch !== epoch) return;
      this.track(
        this.app.vault.on("create", (file) => this.onCreate(file)),
        this.app.vault,
      );
      this.track(
        this.app.vault.on("rename", (file, old) => this.onRename(file.path, old)),
        this.app.vault,
      );
    });

    // Phones suspend the app without warning: save as soon as it goes to the background.
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void this.saveNow();
      else if (this.ready) {
        this.today();
        this.notify();
        this.checkSummaries();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.cleanup(() => document.removeEventListener("visibilitychange", onVisibility));

    const interval = window.setInterval(() => {
      if (!this.ready) return;
      this.today();
      this.updateStatus();
      this.checkSummaries();
    }, 60000);
    this.cleanup(() => window.clearInterval(interval));

    this.ribbonEl = this.plugin.addRibbonIcon("pen-line", t("cmd.openPanel"), () => void this.openPanel());
    this.syncStatusBar();
  }

  protected onDisable(): void {
    void this.saveNow();
    this.ready = false;
    this.epoch++;
    this.pending = [];
    window.clearTimeout(this.saveTimer);
    window.clearTimeout(this.notifyTimer);
    this.saveTimer = this.notifyTimer = 0;
    this.ribbonEl?.remove();
    this.ribbonEl = null;
    this.statusEl?.remove();
    this.statusEl = null;
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
  }

  onSettingsChanged(): void {
    if (!this.enabled) return;
    this.plugin.bus.trigger("reading");
    this.ribbonEl?.setAttr("aria-label", t("cmd.openPanel"));
    this.cachedStreak = null;
    if (this.ready) this.today();
    this.syncStatusBar();
    this.notify();
  }

  async openPanel(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (existing) {
      if (workspace.revealLeaf) await workspace.revealLeaf(existing);
      else workspace.setActiveLeaf(existing, { focus: true });
      return;
    }
    const leaf = workspace.getRightLeaf(false) ?? workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    if (workspace.revealLeaf) await workspace.revealLeaf(leaf);
    else workspace.setActiveLeaf(leaf, { focus: true });
  }

  // ------------------------------------------------------------ day and storage

  get file(): string {
    return `${this.plugin.pluginDir}/stats.json`;
  }

  todayKey(): string {
    return dayKey(new Date(), this.plugin.settings.tracker.dayStartHour);
  }

  /** Today's record. Also notices when midnight has passed. */
  today(key = this.todayKey()): DayStat {
    if (key !== this.currentDay) {
      this.currentDay = key;
      this.editedToday = new Set(this.stats.files.day === key ? this.stats.files.list : []);
      this.stats.files = { ...this.stats.files, day: key, list: [...this.editedToday] };
      this.cachedStreak = null;
      this.notify();
    }
    return (this.stats.days[key] ??= emptyDay());
  }

  private async loadStats(): Promise<void> {
    try {
      this.stats = await this.storage.read();
      const cutoff = addDays(this.todayKey(), -KEEP_HOURLY_DAYS);
      for (const key of Object.keys(this.stats.days)) if (key < cutoff) delete this.stats.days[key].h;
    } catch (error) {
      this.loadFailed = true;
      console.error("Authority: statistics left untouched", error);
      new Notice(`Authority: ${t("tracker.invalid")}`, 15000);
    }
  }

  private markDirty(): void {
    this.dirty = true;
    // A steady stream of typing must not postpone the save indefinitely.
    if (!this.saveTimer) this.saveTimer = window.setTimeout(() => void this.saveNow(), SAVE_DELAY);
  }

  async saveNow(): Promise<boolean> {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    if (!this.ready && !this.dirty) return false;
    if (!this.dirty) return !this.saveFailed;
    this.dirty = false;
    this.stats.files = { ...this.stats.files, day: this.currentDay, list: [...this.editedToday] };
    try {
      await this.storage.save(this.stats);
      if (this.saveFailed) {
        this.saveFailed = false;
        this.notify();
      }
      return true;
    } catch (error) {
      this.dirty = true;
      if (!this.saveFailed) new Notice(`Authority: ${t("tracker.saveFailed")}`, 12000);
      this.saveFailed = true;
      console.error("Authority: could not save statistics", error);
      if (this.enabled) this.notify();
      return false;
    }
  }

  async resetStats(): Promise<boolean> {
    if (!this.ready || this.resetting) return false;
    // An interrupted reset must never leave an empty in-memory tracker queued for a later save.
    // Hold only counting events, not the note text, until the new snapshot is durable.
    const replay: Array<() => void> = [];
    this.resetting = replay;
    try {
      if (!(await this.saveNow())) return false;
      const clear = fresh();
      await this.storage.save(clear);
      this.stats = clear;
      this.currentDay = "";
      this.editedToday = new Set();
      this.cachedStreak = null;
      this.saveFailed = false;
      this.today();
      return true;
    } catch (error) {
      this.saveFailed = true;
      this.dirty = true;
      new Notice(`Authority: ${t("tracker.saveFailed")}`, 12000);
      console.error("Authority: reset failed; retained statistics", error);
      return false;
    } finally {
      this.resetting = null;
      for (const run of replay) run();
      this.notify();
      if (this.dirty && (!this.enabled || document.visibilityState === "hidden")) {
        // The plugin can be disabled before the adapter settles. Persist deferred edits, too.
        void this.saveNow();
      }
    }
  }

  // ------------------------------------------------------------ listeners

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Tells the panel and the status bar that numbers changed, at most once in a while. */
  notify(): void {
    if (this.notifyTimer) return;
    this.notifyTimer = window.setTimeout(() => {
      this.notifyTimer = 0;
      this.updateStatus();
      this.listeners.forEach((fn) => fn());
    }, 400);
  }

  // ------------------------------------------------------------ counting

  private onUpdate(update: ViewUpdate): void {
    if (!this.enabled) return;
    if (update.selectionSet && (!update.startState.selection.main.empty || !update.state.selection.main.empty)) {
      this.plugin.bus.trigger("selection");
    }
    if (this.loadFailed || !update.docChanged) return;
    const file = update.state.field(editorInfoField, false)?.file;
    if (!file || file.extension !== "md") return;
    const date = new Date();
    for (const tr of update.transactions) {
      const delta = writingDelta(tr, this.plugin.settings.tracker.ignorePasteOver);
      if (!delta) continue;
      const edit = { path: file.path, date, delta };
      if (this.ready) this.record(edit);
      else this.pending.push(edit); // no note content or editor reference
    }
  }

  private record(edit: Edit): void {
    if (this.resetting) {
      this.resetting.push(() => this.record(edit));
      return;
    }
    const { path, date, delta } = edit;
    const day = this.today(dayKey(date, this.plugin.settings.tracker.dayStartHour));
    const hour = date.getHours();
    day.ev += delta.volume;
    (day.h ??= new Array<number>(24).fill(0))[hour] += delta.volume;
    this.stats.hours[hour] += delta.volume;
    day.w += Math.max(0, delta.words);
    day.wd += Math.max(0, -delta.words);
    day.c += Math.max(0, delta.chars);
    day.cd += Math.max(0, -delta.chars);
    if (!this.editedToday.has(path)) {
      this.editedToday.add(path);
      day.ed++;
    }
    this.markDirty();
    this.notify();
  }

  private onCreate(file: unknown): void {
    if (!this.ready || !(file instanceof TFile) || file.extension !== "md") return;
    if (this.resetting) {
      this.resetting.push(() => this.countCreation());
      return;
    }
    this.countCreation();
  }

  private countCreation(): void {
    this.today().cr++;
    this.markDirty();
    this.notify();
  }

  private onRename(path: string, old: string): void {
    if (!this.ready) return;
    if (this.resetting) {
      this.resetting.push(() => this.recordRename(path, old));
      return;
    }
    this.recordRename(path, old);
  }

  private recordRename(path: string, old: string): void {
    if (this.editedToday.delete(old)) {
      this.editedToday.add(path);
      this.markDirty();
    }
  }

  // ------------------------------------------------------------ derived values

  metric(): Metric {
    return this.plugin.settings.tracker.goalMetric;
  }

  isOff(key: string): boolean {
    const s = this.plugin.settings.tracker;
    if (s.daysOff.includes(weekday(key))) return true;
    if (s.datesOff !== this.offDates) {
      this.offDates = s.datesOff;
      this.offRanges = parseList(s.datesOff).map((part) => part.split("..").map((p) => p.trim()));
    }
    for (const [from, to] of this.offRanges) {
      if (to ? key >= from && key <= to : key === from) return true;
    }
    return false;
  }

  threshold(): number {
    const s = this.plugin.settings.tracker;
    return s.goals.daily > 0 ? s.goals.daily : s.streakThreshold;
  }

  streak(): StreakResult {
    const s = this.plugin.settings.tracker;
    const today = this.todayKey();
    const remaining = Math.max(0, this.threshold() - this.todayValue());
    const key = `${today}:${remaining === 0}`;
    if (this.cachedStreak?.key === key) return { ...this.cachedStreak.result, remaining };
    const result = computeStreak(this.stats.days, today, {
      threshold: this.threshold(),
      metric: this.metric(),
      isOff: (key) => this.isOff(key),
      freezeEvery: s.freezeEvery,
      maxFreezes: s.maxFreezes,
    });
    this.cachedStreak = { key, result };
    return result;
  }

  summary(from: string, to: string): Summary {
    return summarize(this.stats.days, from, to, this.metric(), this.plugin.settings.tracker.goals.daily);
  }

  todayValue(): number {
    return metricOf(this.stats.days[this.todayKey()], this.metric());
  }

  // ------------------------------------------------------------ status bar and reports

  private syncStatusBar(): void {
    const wanted = Platform.isDesktop && this.plugin.settings.tracker.statusBar;
    if (wanted && !this.statusEl) {
      this.statusEl = this.plugin.addStatusBarItem();
      this.statusEl.addClass("authority-status");
      this.statusEl.setAttr("role", "button");
      this.statusEl.tabIndex = 0;
      this.statusEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          void this.openPanel();
        }
      });
      this.statusEl.addEventListener("click", () => void this.openPanel());
    } else if (!wanted && this.statusEl) {
      this.statusEl.remove();
      this.statusEl = null;
    }
    this.updateStatus();
  }

  private updateStatus(): void {
    if (!this.statusEl) return;
    if (!this.ready) {
      this.statusEl.setText(this.loadFailed ? t("tracker.paused") : "");
      return;
    }
    const goal = this.plugin.settings.tracker.goals.daily;
    const value = this.todayValue();
    const text = goal
      ? `${value.toLocaleString(currentLang())} / ${tp(this.metric() === "words" ? "unit.words" : "unit.chars", goal)}`
      : tp(this.metric() === "words" ? "unit.words" : "unit.chars", value);
    this.statusEl.setText(text);
    this.statusEl.setAttr("aria-label", `${t("cmd.openPanel")}: ${text}`);
  }

  /** Shows last month's report once the month is over, and last year's report when a new year starts. */
  checkSummaries(): void {
    const s = this.plugin.settings.tracker;
    if (!this.ready || !s.summaries || this.resetting) return;
    const today = this.todayKey();
    const previousMonth = addMonths(today.slice(0, 7), -1);
    const previousYear = String(Number(today.slice(0, 4)) - 1);

    // First run: do not bury the author in reports of months that were never tracked.
    if (!this.stats.summary.month) {
      this.stats.summary = { ...this.stats.summary, month: previousMonth, year: previousYear };
      this.markDirty();
      return;
    }
    const hasData = (from: string, to: string) =>
      Object.keys(this.stats.days).some((k) => k >= from && k <= to && (this.stats.days[k].w > 0 || this.stats.days[k].ev > 0));

    if (this.stats.summary.month < previousMonth) {
      this.stats.summary.month = previousMonth;
      this.markDirty();
      if (hasData(`${previousMonth}-01`, `${previousMonth}-31`)) new SummaryModal(this, "month", previousMonth).open();
    }
    if (this.stats.summary.year < previousYear) {
      this.stats.summary.year = previousYear;
      this.markDirty();
      if (hasData(`${previousYear}-01-01`, `${previousYear}-12-31`)) new SummaryModal(this, "year", previousYear).open();
    }
  }

  // ------------------------------------------------------------ settings

  renderSettings(containerEl: HTMLElement): void {
    const { plugin } = this;
    const s = plugin.settings.tracker;

    new Setting(containerEl).setName(t("tracker.open")).addButton((b) =>
      b
        .setButtonText(t("tracker.openBtn"))
        .setCta()
        .onClick(() => void this.openPanel()),
    );

    new Setting(containerEl)
      .setName(t("tracker.metric"))
      .setDesc(t("tracker.metricDesc"))
      .addDropdown((d) =>
        d
          .addOptions({ words: t("tracker.words"), chars: t("tracker.chars") })
          .setValue(s.goalMetric)
          .onChange(async (v) => {
            s.goalMetric = v as Metric;
            await plugin.saveSettings();
          }),
      );

    const number = (name: string, desc: string, get: () => number, set: (n: number) => void) =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addText((tx) => {
          tx.inputEl.type = "number";
          tx.inputEl.min = String(name === t("tracker.wpm") ? 60 : name === t("tracker.threshold") ? 1 : 0);
          tx.inputEl.addEventListener("blur", () => {
            tx.inputEl.value = String(get());
          });
          tx.setValue(String(get())).onChange(async (v) => {
            if (!v.trim() || !Number.isSafeInteger(Number(v))) return;
            const n = Math.max(0, Number(v));
            set(n);
            await plugin.saveSettings();
          });
        });
    new Setting(containerEl).setName(t("tracker.goals")).setHeading();
    number(
      t("tracker.goalDaily"),
      t("tracker.goalDesc"),
      () => s.goals.daily,
      (n) => (s.goals.daily = n),
    );
    number(
      t("tracker.goalWeekly"),
      "",
      () => s.goals.weekly,
      (n) => (s.goals.weekly = n),
    );
    number(
      t("tracker.goalMonthly"),
      "",
      () => s.goals.monthly,
      (n) => (s.goals.monthly = n),
    );
    number(
      t("tracker.goalYearly"),
      "",
      () => s.goals.yearly,
      (n) => (s.goals.yearly = n),
    );

    new Setting(containerEl).setName(t("tracker.streakTitle")).setHeading();
    number(
      t("tracker.threshold"),
      t("tracker.thresholdDesc"),
      () => s.streakThreshold,
      (n) => (s.streakThreshold = Math.max(1, n)),
    );

    const daysSetting = new Setting(containerEl).setName(t("tracker.daysOff")).setDesc(t("tracker.daysOffDesc"));
    const chips = daysSetting.controlEl.createDiv({ cls: "authority-chips" });
    const names = weekdayNames();
    for (const day of s.weekStartsMonday ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6]) {
      const chip = chips.createEl("button", {
        cls: "authority-chip",
        text: names[day],
        attr: { type: "button", "aria-pressed": String(s.daysOff.includes(day)) },
      });
      chip.toggleClass("is-on", s.daysOff.includes(day));
      chip.addEventListener("click", async () => {
        s.daysOff = s.daysOff.includes(day) ? s.daysOff.filter((d) => d !== day) : [...s.daysOff, day];
        chip.toggleClass("is-on", s.daysOff.includes(day));
        chip.setAttr("aria-pressed", String(s.daysOff.includes(day)));
        await plugin.saveSettings();
      });
    }
    new Setting(containerEl)
      .setName(t("tracker.datesOff"))
      .setDesc(t("tracker.datesOffDesc"))
      .addTextArea((a) => {
        a.setPlaceholder("2026-12-31, 2027-01-01..2027-01-07")
          .setValue(s.datesOff)
          .onChange(async (v) => {
            s.datesOff = v;
            await plugin.saveSettings();
          });
        a.inputEl.rows = 2;
      });
    number(
      t("tracker.freezeEvery"),
      t("tracker.freezeEveryDesc"),
      () => s.freezeEvery,
      (n) => (s.freezeEvery = n),
    );
    number(
      t("tracker.maxFreezes"),
      "",
      () => s.maxFreezes,
      (n) => (s.maxFreezes = n),
    );

    new Setting(containerEl).setName(t("tracker.moreTitle")).setHeading();
    new Setting(containerEl)
      .setName(t("tracker.dayStart"))
      .setDesc(t("tracker.dayStartDesc"))
      .addSlider((sl) =>
        sl
          .setLimits(0, 8, 1)
          .setValue(s.dayStartHour)
          .setDynamicTooltip()
          .onChange(async (v) => {
            s.dayStartHour = v;
            await plugin.saveSettings();
          }),
      );
    new Setting(containerEl).setName(t("tracker.weekStart")).addDropdown((d) =>
      d
        .addOptions({ mon: t("tracker.monday"), sun: t("tracker.sunday") })
        .setValue(s.weekStartsMonday ? "mon" : "sun")
        .onChange(async (v) => {
          s.weekStartsMonday = v === "mon";
          await plugin.saveSettings();
        }),
    );
    number(
      t("tracker.wpm"),
      t("tracker.wpmDesc"),
      () => s.readingWpm,
      (n) => (s.readingWpm = Math.max(60, n)),
    );
    number(
      t("tracker.paste"),
      t("tracker.pasteDesc"),
      () => s.ignorePasteOver,
      (n) => (s.ignorePasteOver = n),
    );
    const toggle = (name: string, desc: string, key: "dashIsDialogue" | "statusBar" | "summaries") =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addToggle((tg) =>
          tg.setValue(s[key]).onChange(async (v) => {
            s[key] = v;
            await plugin.saveSettings();
          }),
        );
    toggle(t("tracker.hyphen"), t("tracker.hyphenDesc"), "dashIsDialogue");
    if (Platform.isDesktop) toggle(t("tracker.statusBar"), t("tracker.statusBarDesc"), "statusBar");
    toggle(t("tracker.summaries"), t("tracker.summariesDesc"), "summaries");

    new Setting(containerEl)
      .setName(t("tracker.reports"))
      .addButton((b) =>
        b.setButtonText(t("tracker.monthBtn")).onClick(() => new SummaryModal(this, "month", this.todayKey().slice(0, 7)).open()),
      )
      .addButton((b) =>
        b.setButtonText(t("tracker.yearBtn")).onClick(() => new SummaryModal(this, "year", this.todayKey().slice(0, 4)).open()),
      );

    new Setting(containerEl)
      .setName(t("tracker.reset"))
      .setDesc(t("tracker.resetDesc", { size: tp("unit.days", Object.keys(this.stats.days).length) }))
      .addButton((b) =>
        b
          .setButtonText(t("tracker.resetBtn"))
          .setWarning()
          .setDisabled(!this.ready)
          .onClick(async () => {
            const ok = await confirmDialog(this.app, {
              title: t("mod.tracker.name"),
              message: t("tracker.resetConfirm"),
              confirm: t("tracker.resetBtn"),
              danger: true,
            });
            if (!ok) return;
            if (await this.resetStats()) new Notice(`Authority: ${t("tracker.resetDone")}`);
          }),
      );
  }
}

export function weekdayNames(): string[] {
  const lang = currentLang();
  const base = Date.UTC(2023, 0, 1); // a Sunday
  return Array.from({ length: 7 }, (_, i) =>
    new Date(base + i * 86400000).toLocaleDateString(lang, { weekday: "short", timeZone: "UTC" }),
  );
}
