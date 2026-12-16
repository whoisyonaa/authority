import { Modal, Notice, Setting, TFile } from "obsidian";
import { t, tp } from "../i18n";
import type AuthorityPlugin from "../main";
import { validStamp, validNotePath } from "./preferences";
import { fingerprint, replaceIfCurrent } from "./checkpoint";
import { confirmDialog, isExcluded, labelControls, stamp } from "./ui";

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
  path: string;
  before: string;
  after: string;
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
      if (result.count > 0 && result.text !== text)
        rows.push({
          file: files[i],
          path: files[i].path,
          count: result.count,
          on: true,
          before: await fingerprint(text),
          after: await fingerprint(result.text),
        });
      // Give the phone a moment to breathe: scanning a big vault must not freeze the app.
      if (i % 40 === 39) await sleep(0);
    }
  } catch (error) {
    console.error("Authority: preview failed", error);
    new Notice(t("batch.scanFailure"));
    return;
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

    const summary = contentEl.createEl("p", { cls: "authority-batch-summary", attr: { "aria-live": "polite" } });
    const refresh = () => {
      const on = rows.filter((r) => r.on);
      const total = on.reduce((sum, r) => sum + r.count, 0);
      summary.setText(
        t("batch.summary", { changes: job.unit(total), notes: tp("unit.notes", on.length), scanned: this.scanned }),
      );
      this.applyButton?.(on.length > 0 && (!job.careful || this.understood));
    };

    const tools = contentEl.createDiv({ cls: "authority-batch-tools" });
    const all = tools.createEl("button", { text: t("batch.selectAll") });
    const none = tools.createEl("button", { text: t("batch.selectNone") });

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
        b.setButtonText(t("batch.apply")).setDestructive();
        this.applyButton = (enabled) => {
          b.setDisabled(!enabled);
        };
        b.onClick(() => {
          const chosen = rows.filter((r) => r.on);
          this.close();
          void exclusive(this.plugin, () => applyBatch(this.plugin, this.job, chosen, this.backup));
        });
      });

    labelControls(contentEl);
    refresh();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

const busy = new WeakSet<AuthorityPlugin>();

async function exclusive(plugin: AuthorityPlugin, run: () => Promise<void>): Promise<void> {
  if (busy.has(plugin)) {
    new Notice(t("batch.busy"));
    return;
  }
  busy.add(plugin);
  try {
    await run();
  } catch (error) {
    console.error("Authority: batch stopped", error);
    new Notice(t("batch.saveFailure"), 10000);
  } finally {
    busy.delete(plugin);
  }
}

async function saveOpen(plugin: AuthorityPlugin, path: string): Promise<void> {
  for (const leaf of plugin.app.workspace.getLeavesOfType("markdown")) {
    const view = leaf.view as { file?: TFile; save?: () => Promise<void> };
    if (view.file?.path === path && view.save) await view.save();
  }
}

interface BackupEntry {
  path: string;
  name: string;
  before: string;
  after: string;
}

async function applyBatch(plugin: AuthorityPlugin, job: BatchJob, rows: Row[], backup: boolean): Promise<void> {
  const { app } = plugin;
  const adapter = app.vault.adapter;
  const base = stamp();
  let id = base;
  const root = `${plugin.pluginDir}/backups`;
  const manifest: BackupEntry[] = [];
  const progress = new Notice(t("batch.working", { done: 0, total: rows.length }), 0);
  let changes = 0,
    notes = 0,
    failed = 0;

  try {
    if (backup) {
      if (!(await adapter.exists(root))) await adapter.mkdir(root);
      for (let n = 1; await adapter.exists(`${root}/${id}`); n++) id = `${base}-${n}`;
      await adapter.mkdir(`${root}/${id}`);
    }
    const dir = `${root}/${id}`;
    if (backup) {
      // A crash between changing the first note and writing the final manifest must not
      // orphan the numbered originals. Keep the plan if the run is interrupted.
      const plan = JSON.stringify({
        label: job.title,
        files: rows.map(({ path, before, after }, i) => ({ path, name: `${i}.txt`, before, after })),
      });
      await adapter.write(`${dir}/recovery.json`, plan);
      if ((await adapter.read(`${dir}/recovery.json`)) !== plan) throw new Error("Could not verify the recovery map");
    }
    for (let i = 0; i < rows.length; i++) {
      const { file, path, before, after } = rows[i];
      try {
        if (!validNotePath(path) || file.path !== path || isExcluded(path, plugin.settings.batch.excluded)) {
          failed++;
          continue;
        }
        // Flush the open editor BEFORE taking the backup, not after.
        await saveOpen(plugin, path);
        const original = await app.vault.read(file);
        const result = job.transform(original, file);
        if (
          !result.count ||
          result.count !== rows[i].count ||
          (await fingerprint(original)) !== before ||
          (await fingerprint(result.text)) !== after
        ) {
          failed++;
          continue;
        }
        const name = `${i}.txt`;
        if (backup) {
          await adapter.write(`${dir}/${name}`, original);
          if ((await adapter.read(`${dir}/${name}`)) !== original) {
            failed++;
            continue;
          }
        }
        if (file.path !== path || !(await replaceIfCurrent(app.vault, file, original, result.text))) {
          failed++;
          continue;
        }
        if (backup) manifest.push({ path, name, before, after });
        changes += result.count;
        notes++;
      } catch (error) {
        failed++;
        console.error("Authority: batch change failed", error);
      }
      if (i % 10 === 9) {
        progress.setMessage(t("batch.working", { done: i + 1, total: rows.length }));
        await sleep(0);
      }
    }
    if (backup && manifest.length) {
      const text = JSON.stringify({ label: job.title, files: manifest });
      await adapter.write(`${dir}/manifest.json`, text);
      if ((await adapter.read(`${dir}/manifest.json`)) !== text) throw new Error("Backup manifest could not be verified");
      if (manifest.length === rows.length) {
        // Never remove the map if a partial run could have extra numbered originals.
        try {
          await adapter.remove(`${dir}/recovery.json`);
        } catch {
          /* Retain it if the adapter is read-only. */
        }
      }
      plugin.settings.lastBatch = { stamp: id, label: job.title, files: manifest.map((m) => m.path) };
      await plugin.saveSettings();
      if (plugin.settingsPersisted) await prune(plugin);
    } else if (!backup && notes) {
      plugin.settings.lastBatch = null;
      await plugin.saveSettings();
    }
  } finally {
    progress.hide();
  }
  const tail = failed ? " " + t("batch.conflict", { n: failed }) : "";
  const undo = manifest.length ? " " + t("batch.undoHint") : "";
  new Notice(`Authority: ${t("batch.done", { changes: job.unit(changes), notes: tp("unit.notes", notes) })}${tail}${undo}`, 8000);
}

async function prune(plugin: AuthorityPlugin): Promise<void> {
  const adapter = plugin.app.vault.adapter;
  const root = `${plugin.pluginDir}/backups`;
  try {
    // Never delete unrelated folders, failed runs without a manifest or our current backup.
    const candidates = (await adapter.list(root)).folders
      .map((path) => path.split("/").pop() ?? "")
      .filter((id) => validStamp(id) && id !== plugin.settings.lastBatch?.stamp)
      .sort()
      .reverse();
    let keep = plugin.settings.batch.keep - 1;
    for (const id of candidates) {
      const path = `${root}/${id}`;
      if (!(await adapter.exists(`${path}/manifest.json`))) continue;
      const manifest = JSON.parse(await adapter.read(`${path}/manifest.json`)) as { files: BackupEntry[] };
      if (
        !Array.isArray(manifest.files) ||
        !manifest.files.every((e) => e.before && e.after && /^\d+\.txt$/.test(e.name) && validNotePath(e.path))
      )
        continue;
      const allowed = new Set(["manifest.json", ...manifest.files.map((e) => e.name)]);
      const listing = await adapter.list(path);
      if (listing.folders.length || listing.files.some((f) => !allowed.has(f.split("/").pop() ?? ""))) continue;
      if (keep-- > 0) continue;
      await adapter.rmdir(path, true);
    }
  } catch {
    /* If metadata cannot be verified, retain the backup. */
  }
}

export async function undoLastBatch(plugin: AuthorityPlugin): Promise<void> {
  await exclusive(plugin, async () => {
    const last = plugin.settings.lastBatch;
    if (!last || !validStamp(last.stamp)) {
      new Notice(t("batch.undoNone"));
      return;
    }
    const { vault } = plugin.app;
    const { adapter } = vault;
    const dir = `${plugin.pluginDir}/backups/${last.stamp}`;
    const info = JSON.parse(await adapter.read(`${dir}/manifest.json`)) as { files: BackupEntry[] };
    if (!Array.isArray(info.files)) throw new Error("Invalid backup");
    if (info.files.some((e) => !e.before || !e.after)) {
      new Notice(t("batch.undoOld", { path: dir }), 15000);
      return;
    }
    if (
      !(await confirmDialog(plugin.app, {
        title: t("batch.undoTitle"),
        message: t("batch.undoBody", { notes: tp("unit.notes", last.files.length) }),
        confirm: t("batch.undoBtn"),
        danger: true,
      }))
    )
      return;
    const remaining = new Set(last.files);
    let restored = 0;
    for (const entry of info.files) {
      if (!validNotePath(entry.path) || !remaining.has(entry.path) || !/^\d+\.txt$/.test(entry.name)) continue;
      const file = vault.getAbstractFileByPath(entry.path);
      if (!(file instanceof TFile) || file.path !== entry.path) continue;
      try {
        await saveOpen(plugin, entry.path);
        const original = await adapter.read(`${dir}/${entry.name}`);
        const current = await vault.read(file);
        if (
          (await fingerprint(original, entry.before)) !== entry.before ||
          (await fingerprint(current, entry.after)) !== entry.after ||
          file.path !== entry.path
        )
          continue;
        if (await replaceIfCurrent(vault, file, current, original)) {
          restored++;
          remaining.delete(entry.path);
        }
      } catch (error) {
        console.error("Authority: backup could not be restored", error);
      }
    }
    plugin.settings.lastBatch = remaining.size ? { ...last, files: [...remaining] } : null;
    await plugin.saveSettings();
    const tail = remaining.size ? " " + t("batch.conflict", { n: remaining.size }) : "";
    new Notice(t("batch.restored", { notes: tp("unit.notes", restored) }) + tail, 10000);
  });
}
