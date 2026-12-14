import { Modal, Notice, Setting, TFile } from "obsidian";
import { t, tp } from "../i18n";
import type AuthorityPlugin from "../main";
import { isExcluded, stamp } from "./ui";

export interface BatchResult {
  text: string;
  count: number;
}

export interface BatchJob {
  /** Short id, e.g. "nbsp". */
  id: string;
  title: string;
  /** Names the kind of change: "replacements", "fixes"... as a plural form string. */
  unit: (n: number) => string;
  files: TFile[];
  transform: (text: string, file: TFile) => BatchResult;
  /** Ask for an extra tick before applying. */
  careful: boolean;
}

interface Row {
  file: TFile;
  count: number;
  on: boolean;
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/**
 * The safe way to change many notes: scan first, show exactly what would change,
 * let the user untick notes, keep a backup, and allow an undo.
 */
export async function runBatch(plugin: AuthorityPlugin, job: BatchJob): Promise<void> {
  const { app } = plugin;
  const files = job.files.filter((f) => !isExcluded(f.path, plugin.settings.batch.excluded));
  const notice = new Notice(t("batch.scanning", { n: files.length }), 0);

  const rows: Row[] = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const text = await app.vault.cachedRead(files[i]);
      const result = job.transform(text, files[i]);
      if (result.count > 0) rows.push({ file: files[i], count: result.count, on: true });
      // Give the phone a moment to breathe: scanning a big vault must not freeze the app.
      if (i % 40 === 39) await sleep(0);
    }
  } finally {
    notice.hide();
  }

  if (!rows.length) {
    new Notice(`Authority: ${t("batch.nothing", { n: files.length })}`);
    return;
  }

  new BatchModal(plugin, job, rows, files.length).open();
}

class BatchModal extends Modal {
  private backup: boolean;
  private understood = false;
  private applyButton: ((enabled: boolean) => void) | null = null;

  constructor(
    private readonly plugin: AuthorityPlugin,
    private readonly job: BatchJob,
    private readonly rows: Row[],
    private readonly scanned: number,
  ) {
    super(plugin.app);
    this.backup = plugin.settings.batch.backup;
  }

  onOpen(): void {
    const { contentEl, job, rows } = this;
    this.titleEl.setText(job.title);
    contentEl.addClass("authority-batch");

    const summary = contentEl.createEl("p", { cls: "authority-batch-summary" });
    const refresh = () => {
      const on = rows.filter((r) => r.on);
      const total = on.reduce((sum, r) => sum + r.count, 0);
      summary.setText(t("batch.summary", { changes: job.unit(total), notes: tp("unit.notes", on.length), scanned: this.scanned }));
      this.applyButton?.(on.length > 0 && (!job.careful || this.understood));
    };

    const tools = contentEl.createDiv({ cls: "authority-batch-tools" });
    const all = tools.createEl("a", { text: t("batch.selectAll") });
    const none = tools.createEl("a", { text: t("batch.selectNone") });

    const list = contentEl.createDiv({ cls: "authority-batch-list" });
    const boxes: HTMLInputElement[] = [];
    for (const row of rows) {
      const line = list.createEl("label", { cls: "authority-batch-row" });
      const box = line.createEl("input", { attr: { type: "checkbox" } });
      box.checked = row.on;
      box.addEventListener("change", () => {
        row.on = box.checked;
        refresh();
      });
      boxes.push(box);
      line.createSpan({ cls: "authority-batch-path", text: row.file.path });
      line.createSpan({ cls: "authority-batch-count", text: String(row.count) });
    }
    const setAll = (on: boolean) => {
      rows.forEach((r) => (r.on = on));
      boxes.forEach((b) => (b.checked = on));
      refresh();
    };
    all.addEventListener("click", () => setAll(true));
    none.addEventListener("click", () => setAll(false));

    new Setting(contentEl)
      .setName(t("batch.makeBackup"))
      .setDesc(t("batch.makeBackupDesc"))
      .addToggle((tg) => tg.setValue(this.backup).onChange((v) => (this.backup = v)));

    if (job.careful) {
      new Setting(contentEl).setName(t("batch.understand", { notes: tp("unit.notes", rows.length) })).addToggle((tg) =>
        tg.setValue(false).onChange((v) => {
          this.understood = v;
          refresh();
        }),
      );
    }

    new Setting(contentEl)
      .addButton((b) => b.setButtonText(t("common.cancel")).onClick(() => this.close()))
      .addButton((b) => {
        b.setButtonText(t("batch.apply")).setWarning();
        this.applyButton = (enabled) => b.setDisabled(!enabled);
        b.onClick(() => {
          const chosen = rows.filter((r) => r.on);
          this.close();
          void applyBatch(this.plugin, this.job, chosen, this.backup);
        });
      });

    refresh();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

async function applyBatch(plugin: AuthorityPlugin, job: BatchJob, rows: Row[], backup: boolean): Promise<void> {
  const { app } = plugin;
  const adapter = app.vault.adapter;
  const id = stamp();
  const dir = `${plugin.pluginDir}/backups/${id}`;
  const manifest: { path: string; name: string }[] = [];
  const progress = new Notice(t("batch.working", { done: 0, total: rows.length }), 0);
  let changes = 0;
  let notes = 0;
  let failed = 0;

  try {
    if (backup) await adapter.mkdir(dir);
    for (let i = 0; i < rows.length; i++) {
      const { file } = rows[i];
      try {
        const original = await app.vault.read(file);
        if (backup) {
          const name = `${i}.txt`;
          await adapter.write(`${dir}/${name}`, original);
          manifest.push({ path: file.path, name });
        }
        // An open editor may hold unsaved text. Save it first so nothing is lost.
        for (const leaf of app.workspace.getLeavesOfType("markdown")) {
          const view = leaf.view as { file?: TFile; save?: () => Promise<void> };
          if (view.file?.path === file.path && view.save) await view.save();
        }
        plugin.tracker?.suppress(file.path);
        let count = 0;
        await app.vault.process(file, (data) => {
          const result = job.transform(data, file);
          count = result.count;
          return result.count > 0 ? result.text : data;
        });
        if (count > 0) {
          changes += count;
          notes++;
        }
      } catch (error) {
        failed++;
        console.error(`Authority: could not change "${file.path}"`, error);
      }
      if (i % 10 === 9) {
        progress.setMessage(t("batch.working", { done: i + 1, total: rows.length }));
        await sleep(0);
      }
    }

    if (backup && manifest.length) {
      await adapter.write(`${dir}/manifest.json`, JSON.stringify({ label: job.title, files: manifest }));
      plugin.settings.lastBatch = { stamp: id, label: job.title, files: manifest.map((m) => m.path) };
      await prune(plugin);
    } else {
      plugin.settings.lastBatch = null;
    }
    await plugin.saveSettings();
  } finally {
    progress.hide();
  }

  const tail = failed ? ` ${t("batch.failed", { n: failed })}` : "";
  const undo = backup && manifest.length ? ` ${t("batch.undoHint")}` : "";
  new Notice(`Authority: ${t("batch.done", { changes: job.unit(changes), notes: tp("unit.notes", notes) })}${tail}${undo}`, 8000);
}

async function prune(plugin: AuthorityPlugin): Promise<void> {
  const adapter = plugin.app.vault.adapter;
  const root = `${plugin.pluginDir}/backups`;
  try {
    const listing = await adapter.list(root);
    const folders = listing.folders.map((f) => f.split("/").pop() ?? f).sort();
    const surplus = folders.slice(0, Math.max(0, folders.length - plugin.settings.batch.keep));
    for (const name of surplus) await adapter.rmdir(`${root}/${name}`, true);
  } catch {
    /* nothing to prune */
  }
}

/** Puts back the notes saved before the last batch run. */
export async function undoLastBatch(plugin: AuthorityPlugin): Promise<void> {
  const last = plugin.settings.lastBatch;
  const adapter = plugin.app.vault.adapter;
  if (!last) {
    new Notice(`Authority: ${t("batch.undoNone")}`);
    return;
  }
  const dir = `${plugin.pluginDir}/backups/${last.stamp}`;
  try {
    const manifest = JSON.parse(await adapter.read(`${dir}/manifest.json`)) as { files: { path: string; name: string }[] };
    let restored = 0;
    for (const entry of manifest.files) {
      const file = plugin.app.vault.getAbstractFileByPath(entry.path);
      if (!(file instanceof TFile)) continue;
      const original = await adapter.read(`${dir}/${entry.name}`);
      plugin.tracker?.suppress(file.path);
      await plugin.app.vault.modify(file, original);
      restored++;
    }
    plugin.settings.lastBatch = null;
    await plugin.saveSettings();
    new Notice(`Authority: ${t("batch.restored", { notes: tp("unit.notes", restored) })}`);
  } catch (error) {
    console.error("Authority: undo failed", error);
    new Notice(`Authority: ${t("batch.undoFailed")}`);
  }
}
