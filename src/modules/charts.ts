import { currentLang, t, tp } from "../i18n";
import { Metric } from "../core/stats";

export const fmt = (value: number) => Math.round(value).toLocaleString(currentLang());
export const signed = (value: number) => (value > 0 ? "+" : "") + fmt(value);
export const quantity = (metric: Metric, value: number) => tp(metric === "words" ? "unit.words" : "unit.chars", value);
export const labelDate = (key: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  new Date(key + "T12:00:00Z").toLocaleDateString(currentLang(), { ...options, timeZone: "UTC" });

export function line(root: HTMLElement, name: string, value: string): HTMLElement {
  const row = root.createDiv({ cls: "authority-line" });
  row.createSpan({ text: name });
  return row.createSpan({ cls: "authority-value", text: value });
}

export function figure(root: HTMLElement, metric: Metric, value: number, goal = 0): void {
  const el = root.createDiv({ cls: "authority-figure" });
  const unit = quantity(metric, goal || value);
  el.createSpan({ cls: "authority-count", text: fmt(value) });
  el.createSpan({ cls: "authority-unit", text: goal ? "/ " + unit : unit.slice(fmt(value).length).trim() });
  if (goal > 0) progress(root, t("panel.daily"), value, goal);
}

export function progress(root: HTMLElement, name: string, value: number, goal: number): void {
  const p = root.createEl("progress", { cls: "authority-progress", attr: { "aria-label": name } });
  p.max = goal;
  p.value = Math.min(value, goal);
}

export function choice(
  root: HTMLElement,
  label: string,
  values: [string, string][],
  initial: string,
  change: (v: string) => void,
): void {
  const field = root.createEl("label", { cls: "authority-choice" });
  field.createSpan({ text: label });
  const select = field.createEl("select", { cls: "dropdown" });
  for (const [value, name] of values) select.createEl("option", { text: name, value });
  select.value = initial;
  select.addEventListener("change", () => change(select.value));
}

export interface Mark {
  label: string;
  title: string;
  value: number;
}

/**
 * A continuous touch target covers narrow marks. Native range behaviour gives
 * keyboard steps, scrubbing, Home/End and an accessible exact value. No hover dependency.
 */
export function bars(root: HTMLElement, marks: Mark[], label: string, format: (n: number) => string, start?: number): void {
  if (!marks.length) return;
  const max = Math.max(...marks.map((m) => m.value));
  const initial = start ?? marks.findIndex((m) => m.value === max);
  const chart = root.createDiv({ cls: "authority-bars" });
  const plot = chart.createDiv({ cls: "authority-plot", attr: { "aria-hidden": "true" } });
  const cells = marks.map((m) => {
    const col = plot.createDiv({ cls: "authority-column" });
    const fill = col.createDiv({ cls: "authority-stick" });
    fill.style.setProperty("--authority-height", (max ? (100 * m.value) / max : 0) + "%");
    if (!m.value) fill.addClass("is-empty");
    return col;
  });
  const axis = chart.createDiv({
    cls: marks.length > 7 ? "authority-axis is-dense" : "authority-axis",
    attr: { "aria-hidden": "true" },
  });
  marks.forEach((m) => axis.createSpan({ text: m.label }));
  const input = chart.createEl("input", {
    cls: "authority-scrubber",
    attr: { type: "range", min: "0", max: String(marks.length - 1), step: "1", "aria-label": label },
  });
  input.value = String(initial);
  const output = chart.createEl("output", { cls: "authority-reading" });
  const title = output.createSpan();
  const count = output.createSpan({ cls: "authority-value" });
  let active = -1;
  const update = () => {
    const n = Number(input.value);
    if (active === n) return;
    if (active !== -1) cells[active].removeClass("is-current");
    cells[n].addClass("is-current");
    active = n;
    const m = marks[n];
    title.setText(m.title);
    count.setText(format(m.value));
    input.setAttr("aria-valuetext", m.title + ": " + format(m.value));
  };
  input.addEventListener("input", update);
  update();
}
