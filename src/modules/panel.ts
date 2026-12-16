import { ItemView, MarkdownView, Modal, Setting, WorkspaceLeaf } from "obsidian";
import { analyzeDeferred, analyzeNote, NoteStats } from "../core/balance";
import { addDays, addMonths, daysInMonth, emptyDay, level, metricOf, startOfWeek, weekday } from "../core/stats";
import { iconButton, labelControls } from "../core/ui";
import { currentLang, t, tp } from "../i18n";
import { bars, choice, figure, fmt, labelDate, line, progress, quantity, signed } from "./charts";
import type { TrackerModule } from "./tracker";
import type { TrackerGoals } from "../settings";

export const VIEW_TYPE = "authority-panel";
const tabs = ["today", "history", "note"] as const;
type Tab = (typeof tabs)[number];
const monthTitle = (ym: string) => labelDate(ym + "-01", { month: "long", year: "numeric" });
const monthShort = (ym: string) => labelDate(ym + "-01", { month: "short" });
const clock = (hour: number) => String(hour).padStart(2, "0") + ":00";
const monthEnd = (ym: string) => ym + "-" + daysInMonth(ym);
const dayLabel = (date: string) => labelDate(date, { weekday: "short", day: "numeric", month: "long" });

function action(root: HTMLElement, label: string, click: () => void, cls = "authority-link"): HTMLButtonElement {
  const button = root.createEl("button", { text: label, cls, attr: { type: "button" } });
  button.addEventListener("click", click);
  return button;
}

function noteContent(root: HTMLElement, note: NoteStats): void {
  if (!note.charsNoSpaces) {
    root.createEl("p", { text: t("panel.noText"), cls: "authority-muted" });
    return;
  }
  figure(root, "words", note.words);
  line(
    root,
    t("panel.readingTime"),
    note.readingMinutes < 1 ? t("panel.lessMinute") : t("panel.minutes", { n: fmt(note.readingMinutes) }),
  );
  line(root, t("panel.noteChars"), fmt(note.charsAll));
  line(root, t("panel.noteCharsNoSpaces"), fmt(note.charsNoSpaces));
  const total = note.dialogueWords + note.descriptionWords;
  if (total) {
    root.createEl("h3", { text: t("panel.rhythm") });
    const pct = Math.round((100 * note.dialogueWords) / total);
    const head = root.createDiv({ cls: "authority-pair" });
    head.createSpan({ text: t("panel.dialogue", { pct }) });
    head.createSpan({ text: t("panel.description", { pct: 100 - pct }) });
    const bar = root.createDiv({ cls: "authority-balance", attr: { "aria-hidden": "true" } });
    bar.createDiv().style.setProperty("--authority-width", pct + "%");
    root.createEl("p", {
      cls: "authority-muted",
      text: t("panel.balanceLines", { d: note.dialogueLines, p: note.descriptionLines }),
    });
  }
  if (note.sentences) {
    root.createEl("h3", { text: t("panel.prose") });
    line(root, t("panel.sentenceCount"), fmt(note.sentences));
    line(root, t("panel.sentenceAvg"), note.avgSentence.toLocaleString(currentLang(), { maximumFractionDigits: 1 }));
    line(root, t("panel.sentenceMax"), fmt(note.longestSentence));
  }
}

function showNote(root: HTMLElement, tracker: TrackerModule, body: string): void {
  const s = tracker.host.settings.tracker;
  const options = { wpm: s.readingWpm, hyphenIsDialogue: s.dashIsDialogue };
  if (body.length < 65536) {
    noteContent(root, analyzeNote(body, options));
    return;
  }
  const pending = root.createEl("p", { cls: "authority-muted", text: t("panel.loading"), attr: { role: "status" } });
  const ownerWindow = root.ownerDocument.defaultView ?? window;
  void analyzeDeferred(
    body,
    options,
    () => pending.isConnected && root.contains(pending) && tracker.enabled,
    () => new Promise<void>((resolve) => ownerWindow.setTimeout(resolve, 0)),
  ).then((stats) => {
    if (!stats || !pending.isConnected || !root.contains(pending)) return;
    pending.remove();
    noteContent(root, stats);
  });
}

export class PassageModal extends Modal {
  constructor(
    private tracker: TrackerModule,
    private source: string,
    private selection: boolean,
  ) {
    super(tracker.host.app);
  }
  onOpen(): void {
    this.titleEl.setText(t(this.selection ? "panel.selection" : "panel.fullNote"));
    this.contentEl.addClass("authority-dialog", "authority-reader");
    showNote(this.contentEl, this.tracker, this.source);
    this.source = "";
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

class GoalsModal extends Modal {
  constructor(private tracker: TrackerModule) {
    super(tracker.host.app);
  }
  onOpen(): void {
    const { contentEl, tracker } = this;
    this.titleEl.setText(t("panel.goals"));
    contentEl.addClass("authority-dialog", "authority-goals");
    const goal = tracker.host.settings.tracker.goals;
    const fields = new Map<keyof TrackerGoals, HTMLInputElement>();
    for (const [key, name] of [
      ["daily", "tracker.goalDaily"],
      ["weekly", "tracker.goalWeekly"],
      ["monthly", "tracker.goalMonthly"],
      ["yearly", "tracker.goalYearly"],
    ] as const) {
      new Setting(contentEl).setName(t(name)).addText((text) => {
        const input = text.inputEl;
        input.type = "number";
        input.inputMode = "numeric";
        input.min = "0";
        input.step = "1";
        input.value = String(goal[key]);
        fields.set(key, input);
      });
    }
    const help = contentEl.createEl("p", { cls: "authority-muted", text: t("tracker.goalDesc"), attr: { role: "status" } });
    const save = async () => {
      const next = { ...goal };
      for (const [key, input] of fields) {
        const num = input.valueAsNumber;
        if (!Number.isSafeInteger(num) || num < 0) {
          help.setText(t("panel.goalInvalid"));
          input.focus();
          return;
        }
        next[key] = num;
      }
      // Preserve references held by native settings controls.
      Object.assign(goal, next);
      await tracker.host.saveSettings();
      this.close();
    };
    new Setting(contentEl)
      .addButton((b) => b.setButtonText(t("common.cancel")).onClick(() => this.close()))
      .addButton((b) => b.setButtonText(t("common.save")).setCta().onClick(save));
    for (const input of fields.values())
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          void save();
        }
      });
    labelControls(contentEl);
    fields.get("daily")?.select();
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

let viewId = 0;
export class TrackerView extends ItemView {
  private readonly uid = `authority-${++viewId}`;
  private active: Tab = "today";
  private detailsOpen = false;
  private period = "month";
  private calendar = "last";
  private range = "30";
  private body!: HTMLElement;
  private unsubscribe?: () => void;
  private timer = 0;
  private noteTimer = 0;
  private nav!: HTMLElement;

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
    this.contentEl.addClass("authority-panel", "authority-reader");
    this.build();
    this.unsubscribe = this.tracker.subscribe(() => {
      if (this.timer || this.active === "note") return;
      const delay = this.active === "history" && !this.body.querySelector(".authority-muted") ? 2500 : 0;
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        this.paint();
      }, delay);
    });
    this.registerEvent(this.app.workspace.on("file-open", () => this.scheduleNote()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.scheduleNote()));
    this.registerEvent(this.app.workspace.on("editor-change", () => this.scheduleNote()));
    this.registerEvent(this.tracker.host.bus.on("language", () => this.build()));
    this.registerEvent(this.tracker.host.bus.on("selection", () => this.scheduleNote()));
    this.registerEvent(this.tracker.host.bus.on("reading", () => this.scheduleNote()));
  }

  async onClose(): Promise<void> {
    this.unsubscribe?.();
    window.clearTimeout(this.timer);
    window.clearTimeout(this.noteTimer);
    this.contentEl.empty();
  }

  private build(): void {
    this.contentEl.empty();
    this.nav = this.contentEl.createDiv({ cls: "authority-tabs", attr: { role: "tablist", "aria-label": t("panel.title") } });
    for (const id of tabs) {
      const button = action(this.nav, t(`panel.${id}`), () => this.show(id), "authority-tab");
      button.id = this.uid + "-" + id;
      button.setAttr("role", "tab");
      button.setAttr("aria-controls", this.uid);
      button.addEventListener("keydown", (event) => {
        const n = tabs.indexOf(id);
        const index = ({ ArrowRight: (n + 1) % 3, ArrowLeft: (n + 2) % 3, Home: 0, End: 2 } as Record<string, number>)[event.key];
        if (index === undefined) return;
        event.preventDefault();
        this.show(tabs[index]);
        this.nav.querySelectorAll("button")[index].focus();
      });
    }
    this.body = this.contentEl.createDiv({ cls: "authority-page", attr: { role: "tabpanel", id: this.uid, tabindex: "0" } });
    this.show(this.active);
  }

  private show(id: Tab): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.active = id;
    this.nav.querySelectorAll("button").forEach((button, i) => {
      button.setAttr("aria-selected", String(tabs[i] === id));
      button.tabIndex = tabs[i] === id ? 0 : -1;
    });
    this.body.setAttr("aria-labelledby", this.uid + "-" + id);
    this.paint();
    this.contentEl.scrollTop = 0;
  }

  private paint(): void {
    const { body, tracker } = this;
    // Keep focus and scrubbed values when an editor event refreshes the data.
    const controls = "button,select,input,summary";
    const focused = Array.from(body.querySelectorAll(controls)).indexOf(body.ownerDocument.activeElement as Element);
    const indices = Array.from(body.querySelectorAll<HTMLInputElement>("input[type=range]"), (x) => x.value);
    const scroll = this.contentEl.scrollTop;
    body.empty();
    if (this.active === "note") {
      this.renderNote();
      return;
    }
    if (!tracker.ready) {
      body.createEl("p", { cls: "authority-muted", text: t(tracker.loadFailed ? "tracker.invalid" : "panel.loading") });
      return;
    }
    if (tracker.saveFailed) {
      body.createEl("p", { cls: "authority-warning", text: t("tracker.saveFailed"), attr: { role: "alert" } });
      action(body, t("tracker.retry"), () => void tracker.saveNow());
    }
    if (this.active === "today") this.renderToday();
    else this.renderHistory();
    if (focused >= 0) {
      const next = body.querySelectorAll<HTMLElement>(controls)[focused];
      if (next?.classList.contains("authority-scrubber")) {
        body.querySelectorAll<HTMLInputElement>("input[type=range]").forEach((input, i) => {
          if (indices[i] !== undefined) {
            input.value = indices[i];
            input.dispatchEvent(new Event("input"));
          }
        });
      }
      next?.focus({ preventScroll: true });
    }
    this.contentEl.scrollTop = scroll;
  }

  private renderToday(): void {
    const { body, tracker } = this;
    const today = tracker.todayKey();
    const stat = tracker.stats.days[today] ?? emptyDay();
    const metric = tracker.metric();
    const options = tracker.host.settings.tracker;
    const { goals } = options;
    const top = body.createDiv({ cls: "authority-pair authority-top" });
    top.createSpan({ text: dayLabel(today) });
    action(top, t(goals.daily ? "panel.goalEdit" : "panel.goalSet"), () => new GoalsModal(tracker).open());
    figure(body, metric, tracker.todayValue(), goals.daily);
    const streak = tracker.streak();
    const ribbon = body.createDiv({ cls: "authority-pair authority-streak" });
    ribbon.createSpan({ text: t("panel.streak") + ": " + tp("unit.days", streak.streak) });
    if (tracker.isOff(today)) ribbon.createSpan({ text: t("panel.dayOff") });
    else if (options.maxFreezes && options.freezeEvery)
      ribbon.createSpan({ text: t("panel.freezes") + ": " + fmt(streak.freezes) });
    const week = Array.from({ length: 7 }, (_, i) => {
      const key = addDays(today, i - 6);
      return {
        label: labelDate(key, { weekday: "short" }),
        title: dayLabel(key),
        value: metricOf(tracker.stats.days[key], metric),
      };
    });
    if (week.some((m) => m.value)) {
      const head = body.createDiv({ cls: "authority-pair authority-subtitle" });
      head.createEl("h3", { text: t("panel.last7") });
      head.createSpan({
        cls: "authority-value",
        text: quantity(
          metric,
          week.reduce((sum, m) => sum + m.value, 0),
        ),
      });
      bars(body, week, t("panel.last7"), (n) => quantity(metric, n));
    } else body.createEl("p", { cls: "authority-muted", text: t("panel.noActivity") });

    if (goals.weekly || goals.monthly || goals.yearly) {
      body.createEl("h3", { text: t("panel.goals") });
      const start = startOfWeek(today, options.weekStartsMonday);
      const year = today.slice(0, 4),
        month = today.slice(0, 7);
      for (const [key, label, from, to] of [
        ["weekly", "panel.goalWeek", start, addDays(start, 6)],
        ["monthly", "panel.goalMonth", month + "-01", monthEnd(month)],
        ["yearly", "panel.goalYear", year + "-01-01", year + "-12-31"],
      ] as const) {
        if (!goals[key]) continue;
        const value = metricOf(tracker.summary(from, to), metric);
        const goal = goals[key];
        const row = body.createDiv({ cls: "authority-goal" });
        line(row, t(label), fmt(value) + " / " + fmt(goal));
        progress(row, t(label), value, goal);
      }
    }
    const details = body.createEl("details", { cls: "authority-details" });
    details.open = this.detailsOpen;
    details.createEl("summary", { text: t("panel.moreNumbers") });
    details.addEventListener("toggle", () => {
      if (details.isConnected) this.detailsOpen = details.open;
    });
    line(details, t("panel.wordsWritten"), fmt(stat.w));
    line(details, t("panel.netWords"), signed(stat.w - stat.wd));
    line(details, t("panel.charsWritten"), fmt(stat.c));
    line(details, t("panel.netChars"), signed(stat.c - stat.cd));
    line(details, t("panel.editVolume"), fmt(stat.ev));
    line(details, t("panel.notesChanged"), fmt(stat.ed));
    line(details, t("panel.notesCreated"), fmt(stat.cr));
    line(details, t("panel.bestStreak"), tp("unit.days", streak.best));
  }

  private renderHistory(): void {
    const { body, tracker } = this;
    const today = tracker.todayKey(),
      month = today.slice(0, 7),
      year = today.slice(0, 4);
    const monday = tracker.host.settings.tracker.weekStartsMonday;
    const metric = tracker.metric(),
      days = tracker.stats.days;
    const periods: [string, string, string][] = [
      ["day", t("panel.today"), today],
      ["week", t("panel.thisWeek"), startOfWeek(today, monday)],
      ["month", t("panel.thisMonth"), month + "-01"],
      ["year", t("panel.thisYear"), year + "-01-01"],
      ["all", t("panel.allTime"), "0000-01-01"],
    ];
    choice(
      body,
      t("panel.periods"),
      periods.map(([id, name]) => [id, name]),
      this.period,
      (v) => {
        this.period = v;
        this.paint();
      },
    );
    const start = periods.find((p) => p[0] === this.period)![2];
    const sum = tracker.summary(start, today);
    figure(body, metric, metricOf(sum, metric));
    line(
      body,
      t(metric === "words" ? "panel.netWords" : "panel.netChars"),
      signed(metric === "words" ? sum.w - sum.wd : sum.c - sum.cd),
    );
    line(body, t(metric === "words" ? "panel.charsWritten" : "panel.wordsWritten"), fmt(metric === "words" ? sum.c : sum.w));
    line(body, t("summary.activeDays"), fmt(sum.activeDays));
    line(body, t("panel.notesChanged"), fmt(sum.ed));
    line(body, t("panel.notesCreated"), fmt(sum.cr));
    if (sum.activeDays) line(body, t("panel.avgActive"), quantity(metric, Math.round(metricOf(sum, metric) / sum.activeDays)));
    if (sum.bestDay)
      line(
        body,
        t("panel.bestDay", { date: labelDate(sum.bestDay.key, { day: "numeric", month: "short", year: "numeric" }) }),
        quantity(metric, sum.bestDay.value),
      );
    if (this.period === "all") {
      const last30 = tracker.summary(addDays(today, -29), today);
      line(body, t("panel.avgDay"), quantity(metric, Math.round(metricOf(last30, metric) / 30)));
    }

    const reports = body.createDiv({ cls: "authority-actions" });
    action(reports, t("tracker.monthBtn"), () => new SummaryModal(tracker, "month", month).open(), "authority-action");
    action(reports, t("tracker.yearBtn"), () => new SummaryModal(tracker, "year", year).open(), "authority-action");

    const years = Array.from(new Set([...Object.keys(days).map((key) => key.slice(0, 4)), year]))
      .sort()
      .reverse();
    if (!years.includes(this.calendar)) this.calendar = "last";
    choice(
      body,
      t("panel.heatmap"),
      [["last", t("panel.last12")], ...years.map((y) => [y, y] as [string, string])],
      this.calendar,
      (v) => {
        this.calendar = v;
        this.paint();
      },
    );
    const months = body.createDiv({ cls: "authority-calendar" });
    const first = this.calendar === "last" ? addMonths(month, -11) : this.calendar + "-01";
    const total = tracker.summary(first + "-01", monthEnd(addMonths(first, 11)));
    const ceiling = total.bestDay?.value ?? 0;
    for (let i = 0; i < 12; i++) {
      const key = addMonths(first, i);
      const name = monthTitle(key) + ": " + quantity(metric, total.months[key] ?? 0);
      const tile = action(months, "", () => new SummaryModal(tracker, "month", key).open(), "authority-month");
      tile.setAttr("aria-label", name);
      tile.title = name;
      tile.disabled = key > month;
      tile.createSpan({ text: monthShort(key) });
      const grid = tile.createDiv({ cls: "authority-month-grid", attr: { "aria-hidden": "true" } });
      const start = (weekday(key + "-01") + (monday ? 6 : 0)) % 7;
      for (let day = 1; day <= daysInMonth(key); day++) {
        const date = key + "-" + String(day).padStart(2, "0");
        const value = metricOf(days[date], metric);
        const cell = grid.createDiv({
          cls: date > today ? "is-blank" : "level-" + level(value, tracker.host.settings.tracker.goals.daily, ceiling),
        });
        if (day === 1) cell.style.gridColumnStart = String(start + 1);
      }
    }
    choice(
      body,
      t("panel.peakHour"),
      [
        ["30", t("panel.days30")],
        ["90", t("panel.days90")],
        ["all", t("panel.allTime")],
      ],
      this.range,
      (v) => {
        this.range = v;
        this.paint();
      },
    );
    const hours =
      this.range === "all" ? tracker.stats.hours : tracker.summary(addDays(today, 1 - Number(this.range)), today).hours;
    if (!hours.some(Boolean)) {
      body.createEl("p", { text: t("panel.hoursEmpty"), cls: "authority-muted" });
      return;
    }
    bars(
      body,
      hours.map((value, h) => ({ label: h % 4 ? "" : String(h), title: clock(h) + "–" + clock((h + 1) % 24), value })),
      t("panel.peakHour"),
      (v) => quantity("chars", v),
    );
  }

  private scheduleNote(): void {
    if (this.active !== "note") return;
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => {
      if (this.active === "note") this.renderNote();
    }, 600);
  }

  private renderNote(): void {
    const { body } = this;
    body.empty();
    const view = this.app.workspace.getMostRecentLeaf()?.view;
    if (!(view instanceof MarkdownView) || !view.file) {
      body.createEl("p", { cls: "authority-muted", text: t("panel.noteNone") });
      return;
    }
    const selected = view.editor?.getSelection();
    body.createEl("h2", { text: selected ? t("panel.selection") : view.file.basename });
    showNote(body, this.tracker, selected || view.getViewData());
  }
}

export class SummaryModal extends Modal {
  constructor(
    private readonly tracker: TrackerModule,
    private readonly kind: "month" | "year",
    private key: string,
  ) {
    super(tracker.host.app);
  }
  onOpen(): void {
    this.contentEl.addClass("authority-dialog", "authority-reader", "authority-summary");
    this.draw();
  }
  private draw(): void {
    const { contentEl: root, tracker, kind, key } = this;
    root.empty();
    const isMonth = kind === "month";
    const current = tracker.todayKey().slice(0, isMonth ? 7 : 4);
    const move = (step: number) => (isMonth ? addMonths(key, step) : String(Number(key) + step));
    const title = isMonth ? t("summary.monthTitle", { month: monthTitle(key) }) : t("summary.yearTitle", { year: key });
    this.titleEl.setText(t("tracker.reports"));
    const nav = root.createDiv({ cls: "authority-report-nav" });
    const jump = (step: number) => {
      this.key = move(step);
      this.draw();
      const buttons = root.querySelectorAll<HTMLButtonElement>(".authority-report-nav button");
      const button = buttons[step > 0 ? 1 : 0];
      (button.disabled ? buttons[0] : button).focus();
    };
    iconButton(nav, "", "chevron-left", t("panel.previous"), () => jump(-1)).disabled = key.slice(0, 4) <= "1000";
    nav.createEl("h2", { text: title, attr: { "aria-live": "polite" } });
    iconButton(nav, "", "chevron-right", t("panel.next"), () => jump(1)).disabled = key >= current;
    const from = isMonth ? key + "-01" : key + "-01-01";
    const to = isMonth ? monthEnd(key) : key + "-12-31";
    const sum = tracker.summary(from, to);
    const metric = tracker.metric();
    const goal = tracker.host.settings.tracker.goals.daily;
    if (sum.activeDays === 0 && !sum.cr && !sum.ed) root.createEl("p", { text: t("summary.empty"), cls: "authority-muted" });
    else {
      figure(root, metric, metricOf(sum, metric));
      const visible =
        key === current ? Number(tracker.todayKey().slice(isMonth ? 8 : 5, isMonth ? 10 : 7)) : isMonth ? daysInMonth(key) : 12;
      const marks = Array.from({ length: visible }, (_, n) => {
        const date = key + "-" + String(n + 1).padStart(2, "0");
        return {
          title: isMonth ? dayLabel(date) : monthTitle(date),
          label: isMonth
            ? n % (visible <= 7 ? 1 : visible <= 20 ? 3 : 5) === 0
              ? String(n + 1)
              : ""
            : n % 2 === 0
              ? monthShort(date)
              : "",
          value: isMonth ? metricOf(tracker.stats.days[date], metric) : (sum.months[date] ?? 0),
        };
      });
      bars(root, marks, title, (v) => quantity(metric, v));
      line(
        root,
        t(metric === "words" ? "panel.netWords" : "panel.netChars"),
        signed(metric === "words" ? sum.w - sum.wd : sum.c - sum.cd),
      );
      line(root, t(metric === "words" ? "panel.charsWritten" : "panel.wordsWritten"), fmt(metric === "words" ? sum.c : sum.w));
      line(root, t("summary.activeDays"), fmt(sum.activeDays));
      if (sum.activeDays) line(root, t("panel.avgActive"), quantity(metric, Math.round(metricOf(sum, metric) / sum.activeDays)));
      if (goal > 0) line(root, t("summary.goalDays", { goal: fmt(goal) }), fmt(sum.goalDays));
      line(root, t("panel.notesChanged"), fmt(sum.ed));
      line(root, t("panel.notesCreated"), fmt(sum.cr));
      if (key < current) {
        const prev = move(-1);
        const previous = metricOf(
          tracker.summary(isMonth ? prev + "-01" : prev + "-01-01", isMonth ? monthEnd(prev) : prev + "-12-31"),
          metric,
        );
        if (previous) {
          const delta = Math.round(((metricOf(sum, metric) - previous) / previous) * 100);
          if (delta)
            root.createEl("p", {
              cls: "authority-muted",
              text: t(delta > 0 ? "summary.up" : "summary.down", { pct: Math.abs(delta) }),
            });
        }
      }
    }
    new Setting(root).addButton((b) =>
      b
        .setButtonText(t("common.close"))
        .setCta()
        .onClick(() => this.close()),
    );
  }
  onClose(): void {
    this.contentEl.empty();
  }
}
