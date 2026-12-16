import { App, Editor, Modal, Notice, Setting, TFile, setIcon } from "obsidian";
import { ProtectOptions, splitsProtected } from "./protect";
import { t } from "../i18n";
import { parseList } from "./text";

/** A yes/no dialog. Resolves true only when the user presses the confirm button. */
export function confirmDialog(
  app: App,
  opts: { title: string; message: string; confirm: string; danger?: boolean },
): Promise<boolean> {
  return new Promise((resolve) => {
    new (class extends Modal {
      private answered = false;
      onOpen(): void {
        this.contentEl.addClass("authority-dialog");
        this.titleEl.setText(opts.title);
        this.contentEl.createEl("p", { text: opts.message });
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText(t("common.cancel")).onClick(() => this.close()))
          .addButton((b) => {
            b.setButtonText(opts.confirm).onClick(() => {
              this.answered = true;
              this.close();
            });
            if (opts.danger) b.setDestructive();
            else b.setCta();
          });
      }
      onClose(): void {
        this.contentEl.empty();
        resolve(this.answered);
      }
    })(app).open();
  });
}

export function isExcluded(path: string, excludedList: string): boolean {
  const lower = path.toLowerCase();
  return parseList(excludedList).some((folder) => {
    const f = folder.replace(/^\/+|\/+$/g, "").toLowerCase();
    return f !== "" && (lower === f || lower.startsWith(`${f}/`));
  });
}

/** Replaces the text of an editor with `next`, changing only the part that differs, so the cursor and undo history stay sane. */
export function applyTextToEditor(editor: Editor, next: string): void {
  const current = editor.getValue();
  if (current === next) return;
  let start = 0;
  const maxStart = Math.min(current.length, next.length);
  while (start < maxStart && current[start] === next[start]) start++;
  let endCurrent = current.length;
  let endNext = next.length;
  while (endCurrent > start && endNext > start && current[endCurrent - 1] === next[endNext - 1]) {
    endCurrent--;
    endNext--;
  }
  editor.replaceRange(next.slice(start, endNext), editor.offsetToPos(start), editor.offsetToPos(endCurrent));
}

export function stamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

export function folderOptions(app: App): Record<string, string> {
  const out: Record<string, string> = { "": t("scope.wholeVault") };
  // Called only when the author opens the bulk-edit scope picker.
  const entries = app.vault.getAllFolders(false);
  const folders = entries.map((f) => f.path).sort((a, b) => a.localeCompare(b));
  for (const path of folders) out[path] = path;
  return out;
}

export function filesInFolder(app: App, folder: string, deep: boolean): TFile[] {
  const prefix = folder ? `${folder}/` : "";
  return app.vault.getMarkdownFiles().filter((file) => {
    if (prefix && !file.path.startsWith(prefix)) return false;
    return deep || !file.path.slice(prefix.length).includes("/");
  });
}

export function iconButton(
  parent: HTMLElement,
  cls: string,
  icon: string,
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const el = parent.createEl("button", {
    cls: `authority-icon-btn ${cls}`,
    attr: { type: "button", "aria-label": label, title: label },
  });
  setIcon(el, icon);
  el.addEventListener("click", onClick);
  return el;
}

let labelId = 0;

/** Keep the native Obsidian controls. Associate their visible labels across host versions. */
export function labelControls(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(".setting-item").forEach(labelSetting);
}

export function labelSetting(row: HTMLElement): void {
  const controls = row.querySelector<HTMLElement>(".setting-item-control");
  row.toggleClass("authority-compact-row", Boolean(controls?.querySelector(".checkbox-container,input[type=number]")));
  controls?.toggleClass(
    "authority-stacked-controls",
    Boolean(controls.querySelector("textarea,select,input[type=text],.authority-chips,button + button")),
  );
  const name = row.querySelector<HTMLElement>(".setting-item-name");
  if (!name?.textContent) return;
  if (!name.id) name.id = `authority-label-${++labelId}`;
  const desc = row.querySelector<HTMLElement>(".setting-item-description");
  if (desc?.textContent && !desc.id) desc.id = `authority-desc-${++labelId}`;
  row.querySelectorAll<HTMLElement>("select,input,textarea,[role=switch],.checkbox-container").forEach((control) => {
    if (!control.hasAttribute("aria-label") && !control.hasAttribute("aria-labelledby")) control.setAttr("aria-labelledby", name.id);
    if (desc?.id && !control.hasAttribute("aria-describedby")) control.setAttr("aria-describedby", desc.id);
  });
}

/** Guard commands that would otherwise miss fences or URL delimiters outside the selection. */
export function protectedSelection(editor: Editor, options: ProtectOptions): boolean {
  if (!editor.somethingSelected()) return false;
  const from = editor.posToOffset(editor.getCursor("from"));
  const to = editor.posToOffset(editor.getCursor("to"));
  if (!splitsProtected(editor.getValue(), from, to, options)) return false;
  new Notice(`Authority: ${t("protect.selection")}`);
  return true;
}
