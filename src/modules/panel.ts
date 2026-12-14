import { ItemView, MarkdownView, Modal, Setting, WorkspaceLeaf, setIcon } from "obsidian";
import { analyzeNote } from "../core/balance";
import { Summary, addDays, addMonths, daysInMonth, diffDays, level, startOfWeek } from "../core/stats";
import { currentLang, t, tp } from "../i18n";
import type { TrackerModule } from "./tracker";

export const VIEW_TYPE = "authority-panel";

const fmt = (n: number): string => Math.round(n).toLocaleString(currentLang());

function monthTitle(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(currentLang(), { month: "long", year: "numeric", timeZone: "UTC" });
}

function shortMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(currentLang(), { month: "short", timeZone: "UTC" });
}

function statCard(parent: HTMLElement, value: string, label: string, cls = ""): HTMLElement {
  const card = parent.createDiv({ cls: `authority-card ${cls}` });
  card.createDiv({ cls: "authority-card-value", text: value });
  card.createDiv({ cls: "authority-card-label", text: label });
  return card;
}

function progress(parent: HTMLElement, label: string, value: number, goal: number): void {
  const row = parent.createDiv({ cls: "authority-goal" });
  const head = row.createDiv({ cls: "authority-goal-head" });
  head.createSpan({ text: label });
  head.createSpan({ cls: "authority-goal-nums", text: `${fmt(value)} / ${fmt(goal)}` });
  const bar = row.createDiv({ cls: "authority-bar" });
  const fill = bar.createDiv({ cls: "authority-bar-fill" });
  fill.style.width = `${Math.min(100, (value / goal) * 100)}%`;
  if (value >= goal) fill.addClass("is-done");
}

/** The writing panel: today, goals, streak, heatmap, statistics and a summary of the open note. */
export class TrackerView extends ItemView {
  private unsubscribe: (() => void) | null = null;
  private heatYear = "last";
  private hoursRange: "30" | "90" | "all" = "30";
  private slowTimer = 0;
  private noteTimer = 0;
  private sections!: Record<"today" | "goals" | "heat" | "periods" | "hours" | "note", HTMLElement>;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly tracker: TrackerModule,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }
  getDisplayText(): string {
    return t("panel.title");
  }
  getIcon(): string {
    return "pen-line";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("authority-panel");
    this.build();
    this.renderAll();

    this.unsubscribe = this.tracker.subscribe(() => {
      this.renderToday();
      this.renderGoals();
      // The big charts change slowly. Redraw them now and then, not on every keystroke.
      if (!this.slowTimer) this.slowTimer = window.setTimeout(() => {
        this.slowTimer = 0;
        this.renderHeat();
        this.renderPeriods();
        this.renderHours();
      }, 8000);
    });
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.scheduleNote()));
    this.registerEvent(this.app.workspace.on("editor-change", () => this.scheduleNote()));
    this.registerEvent(this.tracker.host.bus.on("language", () => this.renderAll()));
  }

  async onClose(): Promise<void> {
    this.unsubscribe?.();
    window.clearTimeout(this.slowTimer);
    window.clearTimeout(this.noteTimer);
  }

  private build(): void {
    const root = this.contentEl;
    const head = root.createDiv({ cls: "authority-panel-head" });
    head.createEl("h3", { text: t("panel.title") });

    const make = (key: keyof typeof this.sections, title: () => string, collapsible: boolean) => {
      const wrap = collapsible ? root.createEl("details", { cls: "authority-section" }) : root.createDiv({ cls: "authority-section" });
      if (collapsible) {
        (wrap as HTMLDetailsElement).open = true;
        wrap.createEl("summary", { text: title() });
      }
      const body = wrap.createDiv({ cls: "authority-section-body" });
      this.sections = { ...(this.sections ?? {}), [key]: body } as typeof this.sections;
    };
    make("today", () => "", false);
    make("goals", () => "", false);
    make("heat", () => t("panel.heatmap"), true);
    make("periods", () => t("panel.periods"), true);
    make("hours", () => t("panel.hours"), true);
    make("note", () => t("panel.note"), true);
  }

  private renderAll(): void {
    // Section titles are fixed text, so a language change rebuilds the skeleton too.
    this.contentEl.empty();
    this.build();
    this.renderToday();
    this.renderGoals();
    this.renderHeat();
    this.renderPeriods();
    this.renderHours();
    this.renderNote();
  }

  // ------------------------------------------------------------ today

  private renderToday(): void {
    const el = this.sections.today;
    el.empty();
    if (!this.tracker.ready) {
      el.createDiv({ cls: "authority-empty", text: t("panel.loading") });
      return;
    }
    const key = this.tracker.todayKey();
    const day = this.tracker.stats.days[key] ?? { w: 0, wd: 0, c: 0, cd: 0, ev: 0, cr: 0, ed: 0 };
    const s = this.tracker.host.settings.tracker;
    const streak = this.tracker.streak();

    const chips = el.createDiv({ cls: "authority-chipsrow" });
    const streakChip = chips.createDiv({ cls: "authority-streak" });
    setIcon(streakChip.createSpan({ cls: "authority-streak-icon" }), "flame");
    streakChip.createSpan({ text: tp("unit.days", streak.streak) });
    streakChip.setAttr("aria-label", t("panel.streakTip", { best: streak.best }));
    if (s.maxFreezes > 0) {
      const freeze = chips.createDiv({ cls: "authority-freeze" });
      setIcon(freeze.createSpan({ cls: "authority-streak-icon" }), "snowflake");
      freeze.createSpan({ text: String(streak.freezes) });
      freeze.setAttr("aria-label", t("panel.freezeTip"));
    }
    if (this.tracker.isOff(key)) chips.createDiv({ cls: "authority-dayoff", text: t("panel.dayOff") });

    if (!streak.todayDone && streak.streak > 0 && !this.tracker.isOff(key)) {
      el.createDiv({ cls: "authority-hint", text: t("panel.keepStreak", { n: fmt(streak.remaining), unit: this.tracker.metric() === "words" ? t("tracker.unitWords") : t("tracker.unitChars") }) });
    }

    const cards = el.createDiv({ cls: "authority-cards" });
    statCard(cards, fmt(day.w), t("panel.wordsWritten"));
    statCard(cards, (day.w - day.wd >= 0 ? "+" : "") + fmt(day.w - day.wd), t("panel.netWords"));
    statCard(cards, fmt(day.c), t("panel.charsWritten"));
    statCard(cards, fmt(day.ev), t("panel.editVolume"));
    statCard(cards, fmt(day.ed), t("panel.notesChanged"));
    statCard(cards, fmt(day.cr), t("panel.notesCreated"));
  }

  // ------------------------------------------------------------ goals

  private renderGoals(): void {
    const el = this.sections.goals;
    el.empty();
    if (!this.tracker.ready) return;
    const s = this.tracker.host.settings.tracker;
    const metric = this.tracker.metric();
    const today = this.tracker.todayKey();
    const value = (from: string, to: string) => {
      const sum = this.tracker.summary(from, to);
      return metric === "words" ? sum.w : sum.c;
    };
    const ym = today.slice(0, 7);
    const weekStart = startOfWeek(today, s.weekStartsMonday);

    const rows: [string, number, number][] = [];
    if (s.goals.daily > 0) rows.push([t("panel.goalToday"), this.tracker.todayValue(), s.goals.daily]);
    if (s.goals.weekly > 0) rows.push([t("panel.goalWeek"), value(weekStart, addDays(weekStart, 6)), s.goals.weekly]);
    if (s.goals.monthly > 0) rows.push([t("panel.goalMonth"), value(`${ym}-01`, `${ym}-31`), s.goals.monthly]);
    if (s.goals.yearly > 0) rows.push([t("panel.goalYear"), value(`${today.slice(0, 4)}-01-01`, `${today.slice(0, 4)}-12-31`), s.goals.yearly]);

    if (!rows.length) {
      el.createDiv({ cls: "authority-hint", text: t("panel.noGoals") });
      return;
    }
    for (const [label, v, goal] of rows) progress(el, label, v, goal);
  }

  // ------------------------------------------------------------ heatmap

  private renderHeat(): void {
    const el = this.sections.heat;
    el.empty();
    if (!this.tracker.ready) return;
    const s = this.tracker.host.settings.tracker;
    const days = this.tracker.stats.days;
    const today = this.tracker.todayKey();

    const years = [...new Set(Object.keys(days).map((k) => k.slice(0, 4)))].sort().reverse();
    if (years.length > 1 || this.heatYear !== "last") {
      new Setting(el).setName(t("panel.period")).addDropdown((d) => {
        d.addOption("last", t("panel.last12"));
        years.forEach((y) => d.addOption(y, y));
        d.setValue(this.heatYear).onChange((v) => {
          this.heatYear = v;
          this.renderHeat();
        });
      });
    }

    const last = this.heatYear === "last";
    const end = last ? today : `${this.heatYear}-12-31`;
    const start = startOfWeek(last ? addDays(today, -364) : `${this.heatYear}-01-01`, s.weekStartsMonday);
    const weeks = Math.ceil((diffDays(start, end) + 1) / 7);

    const metric = this.tracker.metric();
    let max = 0;
    for (const key of Object.keys(days)) if (key >= start && key <= end) max = Math.max(max, metric === "words" ? days[key].w : days[key].c);

    const scroller = el.createDiv({ cls: "authority-heat-scroll" });
    const grid = scroller.createDiv({ cls: "authority-heat" });
    grid.style.setProperty("--weeks", String(weeks));

    // Month labels on top
    const labels = grid.createDiv({ cls: "authority-heat-months" });
    let previousMonth = "";
    for (let w = 0; w < weeks; w++) {
      const first = addDays(start, w * 7);
      const month = first.slice(0, 7);
      const label = labels.createDiv({ cls: "authority-heat-month" });
      if (month !== previousMonth && first <= end) {
        label.setText(shortMonth(month));
        previousMonth = month;
      }
    }

    const body = grid.createDiv({ cls: "authority-heat-body" });
    for (let w = 0; w < weeks; w++) {
      const column = body.createDiv({ cls: "authority-heat-col" });
      for (let d = 0; d < 7; d++) {
        const key = addDays(start, w * 7 + d);
        const cell = column.createDiv({ cls: "authority-heat-cell" });
        if (key > end || (last && key < addDays(today, -364))) {
          cell.addClass("is-blank");
          continue;
        }
        const stat = days[key];
        const value = stat ? (metric === "words" ? stat.w : stat.c) : 0;
        cell.addClass(`l${level(value, s.goals.daily, max)}`);
        if (key === today) cell.addClass("is-today");
        if (this.tracker.isOff(key)) cell.addClass("is-off");
        cell.setAttr("aria-label", `${key}: ${fmt(value)} ${metric === "words" ? t("tracker.unitWords") : t("tracker.unitChars")}`);
        cell.setAttr("title", `${key}: ${fmt(value)}`);
      }
    }
    if (last) window.requestAnimationFrame(() => (scroller.scrollLeft = scroller.scrollWidth));

    const legend = el.createDiv({ cls: "authority-heat-legend" });
    legend.createSpan({ text: t("panel.less") });
    for (let l = 0; l <= 4; l++) legend.createDiv({ cls: `authority-heat-cell l${l}` });
    legend.createSpan({ text: t("panel.more") });
  }

  // ------------------------------------------------------------ periods

  private renderPeriods(): void {
    const el = this.sections.periods;
    el.empty();
    if (!this.tracker.ready) return;
    const s = this.tracker.host.settings.tracker;
    const today = this.tracker.todayKey();
    const weekStart = startOfWeek(today, s.weekStartsMonday);
    const year = today.slice(0, 4);
    const ym = today.slice(0, 7);

    const rows: [string, Summary][] = [
      [t("panel.today"), this.tracker.summary(today, today)],
      [t("panel.thisWeek"), this.tracker.summary(weekStart, addDays(weekStart, 6))],
      [t("panel.thisMonth"), this.tracker.summary(`${ym}-01`, `${ym}-31`)],
      [t("panel.thisYear"), this.tracker.summary(`${year}-01-01`, `${year}-12-31`)],
      [t("panel.allTime"), this.tracker.summary("0000-01-01", "9999-12-31")],
    ];

    const wrap = el.createDiv({ cls: "authority-table-wrap" });
    const table = wrap.createEl("table", { cls: "authority-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const title of ["", t("panel.colWords"), t("panel.colNet"), t("panel.colChars"), t("panel.colChanged"), t("panel.colCreated"), t("panel.colDays")]) head.createEl("th", { text: title });
    const body = table.createEl("tbody");
    for (const [label, sum] of rows) {
      const tr = body.createEl("tr");
      tr.createEl("td", { text: label });
      [sum.w, sum.w - sum.wd, sum.c, sum.ed, sum.cr, sum.activeDays].forEach((v, i) => tr.createEl("td", { text: i === 1 && v > 0 ? `+${fmt(v)}` : fmt(v) }));
    }

    // Averages
    const last30 = this.tracker.summary(addDays(today, -29), today);
    const all = rows[4][1];
    const cards = el.createDiv({ cls: "authority-cards" });
    statCard(cards, fmt(last30.activeDays ? last30.w / last30.activeDays : 0), t("panel.avgActive"));
    statCard(cards, fmt(last30.w / 30), t("panel.avgDay"));
    statCard(cards, all.bestDay ? fmt(all.bestDay.value) : "0", all.bestDay ? t("panel.bestDay", { date: all.bestDay.key }) : t("panel.bestDayNone"));
    statCard(cards, fmt(this.tracker.streak().best), t("panel.bestStreak"));
  }

  // ------------------------------------------------------------ hours of the day

  private renderHours(): void {
    const el = this.sections.hours;
    el.empty();
    if (!this.tracker.ready) return;
    new Setting(el).setName(t("panel.period")).addDropdown((d) =>
      d
        .addOptions({ "30": t("panel.days30"), "90": t("panel.days90"), all: t("panel.allTime") })
        .setValue(this.hoursRange)
        .onChange((v) => {
          this.hoursRange = v as typeof this.hoursRange;
          this.renderHours();
        }),
    );

    const today = this.tracker.todayKey();
    const hours = this.hoursRange === "all" ? this.tracker.stats.hours : this.tracker.summary(addDays(today, -(Number(this.hoursRange) - 1)), today).hours;
    const max = Math.max(...hours);
    if (max <= 0) {
      el.createDiv({ cls: "authority-hint", text: t("panel.hoursEmpty") });
      return;
    }
    const peak = hours.indexOf(max);
    const chart = el.createDiv({ cls: "authority-hours" });
    hours.forEach((value, hour) => {
      const col = chart.createDiv({ cls: "authority-hour" });
      const bar = col.createDiv({ cls: "authority-hour-bar" });
      bar.style.height = `${Math.max(2, (value / max) * 100)}%`;
      if (hour === peak) bar.addClass("is-peak");
      col.createDiv({ cls: "authority-hour-label", text: hour % 3 === 0 ? String(hour) : "" });
      col.setAttr("title", `${String(hour).padStart(2, "0")}:00 — ${fmt(value)}`);
    });
    const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;
    el.createDiv({ cls: "authority-hint", text: t("panel.peak", { from: pad(peak), to: pad((peak + 1) % 24) }) });
  }

  // ------------------------------------------------------------ the open note

  private scheduleNote(): void {
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.renderNote(), 700);
  }

  private renderNote(): void {
    const el = this.sections.note;
    el.empty();
    const leaf = this.app.workspace.getMostRecentLeaf();
    const view = leaf?.view instanceof MarkdownView ? leaf.view : null;
    if (!view?.file) {
      el.createDiv({ cls: "authority-hint", text: t("panel.noteNone") });
      return;
    }
    const s = this.tracker.host.settings.tracker;
    const note = analyzeNote(view.getViewData(), { wpm: s.readingWpm, hyphenIsDialogue: s.dashIsDialogue });
    el.createDiv({ cls: "authority-note-title", text: view.file.basename });

    const cards = el.createDiv({ cls: "authority-cards" });
    statCard(cards, fmt(note.words), t("panel.noteWords"));
    statCard(cards, fmt(note.charsAll), t("panel.noteChars"));
    statCard(cards, fmt(note.charsNoSpaces), t("panel.noteCharsNoSpaces"));
    statCard(cards, note.readingMinutes < 1 ? t("panel.lessMinute") : t("panel.minutes", { n: Math.max(1, Math.round(note.readingMinutes)) }), t("panel.readingTime"));

    // Dialogue against description
    const total = note.dialogueWords + note.descriptionWords;
    if (total > 0) {
      const dialoguePct = (note.dialogueWords / total) * 100;
      const balance = el.createDiv({ cls: "authority-balance" });
      const head = balance.createDiv({ cls: "authority-balance-head" });
      head.createSpan({ text: t("panel.dialogue", { pct: Math.round(dialoguePct) }) });
      head.createSpan({ text: t("panel.description", { pct: Math.round(100 - dialoguePct) }) });
      const bar = balance.createDiv({ cls: "authority-balance-bar" });
      const left = bar.createDiv({ cls: "authority-balance-dialogue" });
      left.style.width = `${dialoguePct}%`;
      bar.createDiv({ cls: "authority-balance-description" }).style.width = `${100 - dialoguePct}%`;
      balance.createDiv({ cls: "authority-hint", text: t("panel.balanceLines", { d: note.dialogueLines, p: note.descriptionLines }) });
    }
    if (note.sentences) el.createDiv({ cls: "authority-hint", text: t("panel.sentences", { n: note.sentences, avg: note.avgSentence.toFixed(1), max: note.longestSentence }) });
  }
}

/** The report of a finished month or year. */
export class SummaryModal extends Modal {
  constructor(
    private readonly tracker: TrackerModule,
    private readonly kind: "month" | "year",
    private readonly key: string,
  ) {
    super(tracker.host.app);
  }

  onOpen(): void {
    const { contentEl, tracker } = this;
    contentEl.addClass("authority-summary");
    const month = this.kind === "month";
    const from = month ? `${this.key}-01` : `${this.key}-01-01`;
    const to = month ? `${this.key}-${String(daysInMonth(this.key)).padStart(2, "0")}` : `${this.key}-12-31`;
    this.titleEl.setText(month ? t("summary.monthTitle", { month: monthTitle(this.key) }) : t("summary.yearTitle", { year: this.key }));

    const sum = tracker.summary(from, to);
    const goal = tracker.host.settings.tracker.goals.daily;
    if (sum.activeDays === 0 && sum.w === 0) {
      contentEl.createDiv({ cls: "authority-hint", text: t("summary.empty") });
      return;
    }

    const cards = contentEl.createDiv({ cls: "authority-cards" });
    statCard(cards, fmt(sum.w), t("panel.wordsWritten"));
    statCard(cards, (sum.w - sum.wd >= 0 ? "+" : "") + fmt(sum.w - sum.wd), t("panel.netWords"));
    statCard(cards, fmt(sum.c), t("panel.charsWritten"));
    statCard(cards, fmt(sum.activeDays), t("summary.activeDays"));
    statCard(cards, fmt(sum.activeDays ? sum.w / sum.activeDays : 0), t("panel.avgActive"));
    statCard(cards, fmt(sum.ed), t("panel.notesChanged"));
    statCard(cards, fmt(sum.cr), t("panel.notesCreated"));
    if (goal > 0) statCard(cards, `${sum.goalDays}`, t("summary.goalDays", { goal: fmt(goal) }));

    if (sum.bestDay && sum.bestDay.value > 0) contentEl.createDiv({ cls: "authority-hint", text: t("summary.best", { date: sum.bestDay.key, n: fmt(sum.bestDay.value) }) });

    // Compared with the period before
    const previousFrom = month ? `${addMonths(this.key, -1)}-01` : `${Number(this.key) - 1}-01-01`;
    const previousTo = month ? `${addMonths(this.key, -1)}-31` : `${Number(this.key) - 1}-12-31`;
    const before = tracker.summary(previousFrom, previousTo);
    if (before.w > 0) {
      const delta = ((sum.w - before.w) / before.w) * 100;
      contentEl.createDiv({ cls: "authority-hint", text: t(delta >= 0 ? "summary.up" : "summary.down", { pct: Math.abs(Math.round(delta)) }) });
    }

    const peak = sum.hours.indexOf(Math.max(...sum.hours));
    if (Math.max(...sum.hours) > 0) contentEl.createDiv({ cls: "authority-hint", text: t("summary.peak", { hour: `${String(peak).padStart(2, "0")}:00` }) });

    if (!month) {
      const chart = contentEl.createDiv({ cls: "authority-months" });
      const values = Array.from({ length: 12 }, (_, i) => sum.months[`${this.key}-${String(i + 1).padStart(2, "0")}`] ?? 0);
      const max = Math.max(...values, 1);
      values.forEach((v, i) => {
        const col = chart.createDiv({ cls: "authority-hour" });
        col.createDiv({ cls: "authority-hour-bar" }).style.height = `${Math.max(2, (v / max) * 100)}%`;
        col.createDiv({ cls: "authority-hour-label", text: shortMonth(`${this.key}-${String(i + 1).padStart(2, "0")}`) });
        col.setAttr("title", `${shortMonth(`${this.key}-${String(i + 1).padStart(2, "0")}`)}: ${fmt(v)}`);
      });
    }

    new Setting(contentEl).addButton((b) => b.setButtonText(t("common.close")).setCta().onClick(() => this.close()));
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
