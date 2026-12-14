import { EditorView, ViewUpdate } from "@codemirror/view";
import { Notice, Platform, Setting, TFile, editorInfoField } from "obsidian";
import { Module } from "../core/module";
import { DayStat, Metric, Summary, StreakResult, addDays, addMonths, computeStreak, dayKey, emptyDay, metricOf, summarize, weekday } from "../core/stats";
import { countChars, countWords, parseList } from "../core/text";
import { confirmDialog } from "../core/ui";
import { currentLang, t, tp } from "../i18n";
import type { ModuleId } from "../settings";
import { SummaryModal, TrackerView, VIEW_TYPE } from "./panel";

export interface StatsFile {
  v: 1;
  days: Record<string, DayStat>;
  /** Edit volume per hour of the day, all time. */
  hours: number[];
  /** Notes changed on the current day, so a restart does not count them twice. */
  files: { day: string; list: string[] };
  summary: { month: string; year: string };
}

const fresh = (): StatsFile => ({ v: 1, days: {}, hours: new Array<number>(24).fill(0), files: { day: "", list: [] }, summary: { month: "", year: "" } });
const COMMIT_DELAY = 2500;
const SAVE_DELAY = 20000;
/** Per-day hour charts are kept for this many days; older days keep only their totals. */
const KEEP_HOURLY_DAYS = 120;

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

  private readonly baseline = new Map<string, { w: number; c: number }>();
  private readonly timers = new Map<string, number>();
  private readonly views = new Map<string, EditorView>();
  private readonly suppressed = new Map<string, number>();
  private readonly pasted = new Set<string>();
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
    this.plugin.addLocalizedCommand("cmd.monthReport", {
      id: "month-report",
      checkCallback: (checking) => {
        if (!this.enabled) return false;
        if (!checking) new SummaryModal(this, "month", addMonths(this.todayKey().slice(0, 7), 0)).open();
        return true;
      },
    });
    this.plugin.addLocalizedCommand("cmd.yearReport", {
      id: "year-report",
      checkCallback: (checking) => {
        if (!this.enabled) return false;
        if (!checking) new SummaryModal(this, "year", this.todayKey().slice(0, 4)).open();
        return true;
      },
    });
  }

  protected onEnable(): void {
    void this.loadStats().then(() => {
      if (!this.enabled) return;
      this.ready = true;
      this.today();
      this.notify();
      this.checkSummaries();
    });

    this.app.workspace.onLayoutReady(() => {
      if (!this.enabled) return;
      this.track(this.app.vault.on("create", (file) => this.onCreate(file)), this.app.vault);
      this.track(this.app.vault.on("modify", (file) => void this.onModify(file)), this.app.vault);
      this.track(this.app.vault.on("rename", (file, old) => this.onRename(file.path, old)), this.app.vault);
      this.track(this.app.vault.on("delete", (file) => this.baseline.delete(file.path)), this.app.vault);
      this.track(this.app.workspace.on("file-open", (file) => void this.ensureBaseline(file)), this.app.workspace);
      void this.ensureBaseline(this.app.workspace.getActiveFile());
    });

    // Phones suspend the app without warning: save as soon as it goes to the background.
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void this.saveNow();
      else {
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
    this.timers.forEach((id) => window.clearTimeout(id));
    this.timers.clear();
    window.clearTimeout(this.saveTimer);
    window.clearTimeout(this.notifyTimer);
    this.ribbonEl?.remove();
    this.ribbonEl = null;
    this.statusEl?.remove();
    this.statusEl = null;
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
  }

  onSettingsChanged(): void {
    if (!this.enabled) return;
    this.syncStatusBar();
    this.notify();
  }

  async openPanel(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (existing) {
      await workspace.revealLeaf(existing);
      return;
    }
    const leaf = workspace.getRightLeaf(false) ?? workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
  }

  // ------------------------------------------------------------ day and storage

  get file(): string {
    return `${this.plugin.pluginDir}/stats.json`;
  }

  todayKey(): string {
    return dayKey(new Date(), this.plugin.settings.tracker.dayStartHour);
  }

  /** Today's record. Also notices when midnight has passed. */
  today(): DayStat {
    const key = this.todayKey();
    if (key !== this.currentDay) {
      this.currentDay = key;
      this.editedToday = new Set(this.stats.files.day === key ? this.stats.files.list : []);
      this.stats.files = { day: key, list: [] };
    }
    return (this.stats.days[key] ??= emptyDay());
  }

  private async loadStats(): Promise<void> {
    const adapter = this.app.vault.adapter;
    try {
      if (await adapter.exists(this.file)) {
        const parsed = JSON.parse(await adapter.read(this.file)) as Partial<StatsFile>;
        const base = fresh();
        this.stats = {
          ...base,
          ...parsed,
          days: parsed.days ?? {},
          hours: Array.isArray(parsed.hours) && parsed.hours.length === 24 ? parsed.hours : base.hours,
          files: parsed.files ?? base.files,
          summary: parsed.summary ?? base.summary,
        };
      }
    } catch (error) {
      console.error("Authority: could not read the statistics file, starting fresh", error);
      this.stats = fresh();
    }
    // Hour-by-hour detail is only useful for recent days. Older days keep their totals.
    const cutoff = addDays(this.todayKey(), -KEEP_HOURLY_DAYS);
    for (const key of Object.keys(this.stats.days)) if (key < cutoff) delete this.stats.days[key].h;
    this.currentDay = "";
  }

  private markDirty(): void {
    this.dirty = true;
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveNow(), SAVE_DELAY);
  }

  async saveNow(): Promise<void> {
    if (!this.dirty || !this.ready) return;
    this.dirty = false;
    this.stats.files = { day: this.currentDay, list: [...this.editedToday] };
    try {
      await this.app.vault.adapter.write(this.file, JSON.stringify(this.stats));
    } catch (error) {
      this.dirty = true;
      console.error("Authority: could not save statistics", error);
    }
  }

  async resetStats(): Promise<void> {
    this.stats = fresh();
    this.currentDay = "";
    this.editedToday = new Set();
    this.baseline.clear();
    this.dirty = true;
    this.today();
    await this.saveNow();
    this.notify();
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

  /** Marks a file as changed by something other than the user, so it is not counted as writing. */
  suppress(path: string): void {
    this.suppressed.set(path, Date.now() + 4000);
  }

  private onUpdate(update: ViewUpdate): void {
    if (!this.enabled || !this.ready || !update.docChanged) return;
    const file = update.state.field(editorInfoField, false)?.file;
    if (!file || file.extension !== "md") return;

    const threshold = this.plugin.settings.tracker.ignorePasteOver;
    let volume = 0;
    for (const tr of update.transactions) {
      if (!tr.docChanged) continue;
      const byUser = tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("paste") || tr.isUserEvent("drop") || tr.isUserEvent("move");
      tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        if (byUser) volume += toA - fromA + inserted.length;
        if (threshold > 0 && inserted.length > threshold) this.pasted.add(file.path);
      });
    }
    if (volume > 0) {
      const day = this.today();
      day.ev += volume;
      const hour = new Date().getHours();
      (day.h ??= new Array<number>(24).fill(0))[hour] += volume;
      this.stats.hours[hour] += volume;
      this.markEdited(file.path, day);
      this.markDirty();
    }

    this.views.set(file.path, update.view);
    window.clearTimeout(this.timers.get(file.path));
    this.timers.set(
      file.path,
      window.setTimeout(() => {
        this.timers.delete(file.path);
        const view = this.views.get(file.path);
        if (!view || !view.dom.isConnected) {
          this.views.delete(file.path);
          return;
        }
        this.account(file.path, view.state.doc.toString());
      }, COMMIT_DELAY),
    );
  }

  private markEdited(path: string, day: DayStat): void {
    if (this.editedToday.has(path)) return;
    this.editedToday.add(path);
    day.ed++;
  }

  /** Compares a note with how it looked last time and books the difference as writing or deleting. */
  private account(path: string, text: string): void {
    const words = countWords(text);
    const chars = countChars(text).all;
    const before = this.baseline.get(path);
    this.baseline.set(path, { w: words, c: chars });
    if (!before) return;

    if ((this.suppressed.get(path) ?? 0) > Date.now()) return;
    if (this.pasted.delete(path)) return; // a big paste is not writing

    const dw = words - before.w;
    const dc = chars - before.c;
    if (!dw && !dc) return;
    const day = this.today();
    if (dw > 0) day.w += dw;
    else day.wd -= dw;
    if (dc > 0) day.c += dc;
    else day.cd -= dc;
    this.markEdited(path, day);
    this.markDirty();
    this.notify();
  }

  private async ensureBaseline(file: TFile | null): Promise<void> {
    if (!file || file.extension !== "md" || this.baseline.has(file.path)) return;
    try {
      const text = await this.app.vault.cachedRead(file);
      if (!this.baseline.has(file.path)) this.baseline.set(file.path, { w: countWords(text), c: countChars(text).all });
    } catch {
      /* the file vanished */
    }
  }

  private onCreate(file: unknown): void {
    if (!this.ready || !(file instanceof TFile) || file.extension !== "md") return;
    const day = this.today();
    day.cr++;
    this.markDirty();
    this.notify();
    // Templates fill a new note at once. Take that text as the starting point, not as writing.
    window.setTimeout(() => void this.ensureBaseline(file), 1200);
  }

  /** A change from outside the editor (sync, another plugin) is not the author's work: just move the baseline. */
  private async onModify(file: unknown): Promise<void> {
    if (!this.ready || !(file instanceof TFile) || file.extension !== "md") return;
    if (!this.baseline.has(file.path) || this.timers.has(file.path)) return;
    try {
      const text = await this.app.vault.cachedRead(file);
      if (!this.timers.has(file.path)) this.baseline.set(file.path, { w: countWords(text), c: countChars(text).all });
    } catch {
      /* ignore */
    }
  }

  private onRename(path: string, old: string): void {
    const base = this.baseline.get(old);
    if (base) {
      this.baseline.delete(old);
      this.baseline.set(path, base);
    }
    if (this.editedToday.delete(old)) this.editedToday.add(path);
  }

  // ------------------------------------------------------------ derived values

  metric(): Metric {
    return this.plugin.settings.tracker.goalMetric;
  }

  isOff(key: string): boolean {
    const s = this.plugin.settings.tracker;
    if (s.daysOff.includes(weekday(key))) return true;
    for (const part of parseList(s.datesOff)) {
      const [from, to] = part.split("..").map((p) => p.trim());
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
    return computeStreak(this.stats.days, this.todayKey(), {
      threshold: this.threshold(),
      metric: this.metric(),
      isOff: (key) => this.isOff(key),
      freezeEvery: s.freezeEvery,
      maxFreezes: s.maxFreezes,
    });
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
      this.statusEl.addEventListener("click", () => void this.openPanel());
    } else if (!wanted && this.statusEl) {
      this.statusEl.remove();
      this.statusEl = null;
    }
    this.updateStatus();
  }

  private updateStatus(): void {
    if (!this.statusEl || !this.ready) return;
    const goal = this.plugin.settings.tracker.goals.daily;
    const value = this.todayValue().toLocaleString(currentLang());
    const unit = this.metric() === "words" ? t("tracker.unitWords") : t("tracker.unitChars");
    this.statusEl.setText(goal > 0 ? `✎ ${value} / ${goal.toLocaleString(currentLang())} ${unit}` : `✎ ${value} ${unit}`);
    this.statusEl.setAttr("aria-label", t("tracker.statusTip"));
  }

  /** Shows last month's report once the month is over, and last year's report when a new year starts. */
  checkSummaries(): void {
    const s = this.plugin.settings.tracker;
    if (!this.ready || !s.summaries) return;
    const today = this.todayKey();
    const previousMonth = addMonths(today.slice(0, 7), -1);
    const previousYear = String(Number(today.slice(0, 4)) - 1);

    // First run: do not bury the author in reports of months that were never tracked.
    if (!this.stats.summary.month) {
      this.stats.summary = { month: previousMonth, year: previousYear };
      this.markDirty();
      return;
    }
    const hasData = (from: string, to: string) => Object.keys(this.stats.days).some((k) => k >= from && k <= to && (this.stats.days[k].w > 0 || this.stats.days[k].ev > 0));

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
    containerEl.createEl("p", { cls: "setting-item-description", text: t("tracker.intro") });

    new Setting(containerEl).setName(t("tracker.open")).addButton((b) => b.setButtonText(t("tracker.openBtn")).setCta().onClick(() => void this.openPanel()));

    new Setting(containerEl)
      .setName(t("tracker.metric"))
      .setDesc(t("tracker.metricDesc"))
      .addDropdown((d) =>
        d.addOptions({ words: t("tracker.words"), chars: t("tracker.chars") }).setValue(s.goalMetric).onChange(async (v) => {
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
          tx.inputEl.min = "0";
          tx.setValue(String(get())).onChange(async (v) => {
            const n = Math.max(0, Math.floor(Number(v) || 0));
            set(n);
            await plugin.saveSettings();
          });
        });
    new Setting(containerEl).setName(t("tracker.goals")).setHeading();
    number(t("tracker.goalDaily"), t("tracker.goalDesc"), () => s.goals.daily, (n) => (s.goals.daily = n));
    number(t("tracker.goalWeekly"), "", () => s.goals.weekly, (n) => (s.goals.weekly = n));
    number(t("tracker.goalMonthly"), "", () => s.goals.monthly, (n) => (s.goals.monthly = n));
    number(t("tracker.goalYearly"), "", () => s.goals.yearly, (n) => (s.goals.yearly = n));

    new Setting(containerEl).setName(t("tracker.streakTitle")).setHeading();
    number(t("tracker.threshold"), t("tracker.thresholdDesc"), () => s.streakThreshold, (n) => (s.streakThreshold = Math.max(1, n)));

    const daysSetting = new Setting(containerEl).setName(t("tracker.daysOff")).setDesc(t("tracker.daysOffDesc"));
    const chips = daysSetting.controlEl.createDiv({ cls: "authority-chips" });
    const names = weekdayNames(s.weekStartsMonday);
    for (const day of s.weekStartsMonday ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6]) {
      const chip = chips.createDiv({ cls: "authority-chip", text: names[day] });
      chip.toggleClass("is-on", s.daysOff.includes(day));
      chip.addEventListener("click", async () => {
        s.daysOff = s.daysOff.includes(day) ? s.daysOff.filter((d) => d !== day) : [...s.daysOff, day];
        chip.toggleClass("is-on", s.daysOff.includes(day));
        await plugin.saveSettings();
      });
    }
    new Setting(containerEl)
      .setName(t("tracker.datesOff"))
      .setDesc(t("tracker.datesOffDesc"))
      .addTextArea((a) => {
        a.setPlaceholder("2026-12-31, 2027-01-01..2027-01-07").setValue(s.datesOff).onChange(async (v) => {
          s.datesOff = v;
          await plugin.saveSettings();
        });
        a.inputEl.rows = 2;
      });
    number(t("tracker.freezeEvery"), t("tracker.freezeEveryDesc"), () => s.freezeEvery, (n) => (s.freezeEvery = n));
    number(t("tracker.maxFreezes"), "", () => s.maxFreezes, (n) => (s.maxFreezes = n));

    new Setting(containerEl).setName(t("tracker.moreTitle")).setHeading();
    new Setting(containerEl).setName(t("tracker.dayStart")).setDesc(t("tracker.dayStartDesc")).addSlider((sl) =>
      sl.setLimits(0, 8, 1).setValue(s.dayStartHour).setDynamicTooltip().onChange(async (v) => {
        s.dayStartHour = v;
        await plugin.saveSettings();
      }),
    );
    new Setting(containerEl).setName(t("tracker.weekStart")).addDropdown((d) =>
      d.addOptions({ mon: t("tracker.monday"), sun: t("tracker.sunday") }).setValue(s.weekStartsMonday ? "mon" : "sun").onChange(async (v) => {
        s.weekStartsMonday = v === "mon";
        await plugin.saveSettings();
      }),
    );
    number(t("tracker.wpm"), t("tracker.wpmDesc"), () => s.readingWpm, (n) => (s.readingWpm = Math.max(60, n)));
    number(t("tracker.paste"), t("tracker.pasteDesc"), () => s.ignorePasteOver, (n) => (s.ignorePasteOver = n));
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
      .addButton((b) => b.setButtonText(t("tracker.monthBtn")).onClick(() => new SummaryModal(this, "month", this.todayKey().slice(0, 7)).open()))
      .addButton((b) => b.setButtonText(t("tracker.yearBtn")).onClick(() => new SummaryModal(this, "year", this.todayKey().slice(0, 4)).open()));

    new Setting(containerEl)
      .setName(t("tracker.reset"))
      .setDesc(t("tracker.resetDesc", { size: tp("unit.days", Object.keys(this.stats.days).length) }))
      .addButton((b) =>
        b
          .setButtonText(t("tracker.resetBtn"))
          .setWarning()
          .onClick(async () => {
            const ok = await confirmDialog(this.app, { title: t("mod.tracker.name"), message: t("tracker.resetConfirm"), confirm: t("tracker.resetBtn"), danger: true });
            if (!ok) return;
            await this.resetStats();
            new Notice(`Authority: ${t("tracker.resetDone")}`);
          }),
      );
  }
}

export function weekdayNames(mondayFirst: boolean): string[] {
  void mondayFirst;
  const lang = currentLang();
  const base = Date.UTC(2023, 0, 1); // a Sunday
  return Array.from({ length: 7 }, (_, i) => new Date(base + i * 86400000).toLocaleDateString(lang, { weekday: "short", timeZone: "UTC" }));
}
