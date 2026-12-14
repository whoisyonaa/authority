import { App, Editor, Modal, Setting, TFile, setIcon } from "obsidian";
import { t } from "../i18n";
import { parseList } from "./text";

/** A yes/no dialog. Resolves true only when the user presses the confirm button. */
export function confirmDialog(app: App, opts: { title: string; message: string; confirm: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    new (class extends Modal {
      private answered = false;
      onOpen(): void {
        this.titleEl.setText(opts.title);
        this.contentEl.createEl("p", { text: opts.message });
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText(t("common.cancel")).onClick(() => this.close()))
          .addButton((b) => {
            b.setButtonText(opts.confirm).onClick(() => {
              this.answered = true;
              this.close();
            });
            if (opts.danger) b.setWarning();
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
  const folders = app.vault.getAllFolders(false).map((f) => f.path).sort((a, b) => a.localeCompare(b));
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

/** Round, theme-proof button (a div, so themes can't restyle it). */
export function iconButton(parent: HTMLElement, cls: string, icon: string, label: string, onClick: () => void): HTMLElement {
  const el = parent.createDiv({ cls: `authority-icon-btn ${cls}`, attr: { role: "button", tabindex: "0", "aria-label": label } });
  setIcon(el, icon);
  el.addEventListener("click", (event) => {
    event.stopPropagation();
    onClick();
  });
  el.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick();
    }
  });
  return el;
}
