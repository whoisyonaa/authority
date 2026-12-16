import type { Plugin } from "obsidian";

type Effect = (doc: Document) => () => void;

interface DocumentEffect {
  install: Effect;
  cleanups: Map<Document, () => void>;
}

/** Track document-bound styling and events without leaking popout windows. */
export class WorkspaceDocuments {
  private readonly documents = new Set<Document>();
  private readonly effects = new Map<string, DocumentEffect>();
  private running = false;

  start(plugin: Plugin): void {
    this.running = true;
    const workspace = plugin.app.workspace;
    this.add(workspace.containerEl.ownerDocument);
    plugin.registerEvent(workspace.on("window-open", (_, win) => this.add(win.document)));
    plugin.registerEvent(workspace.on("window-close", (_, win) => this.removeDocument(win.document)));
    workspace.onLayoutReady(() => {
      if (this.running) workspace.iterateAllLeaves((leaf) => this.add(leaf.view.containerEl.ownerDocument));
    });
  }

  private add(doc: Document): void {
    if (this.documents.has(doc) || !doc.body) return;
    this.documents.add(doc);
    for (const effect of this.effects.values()) effect.cleanups.set(doc, effect.install(doc));
  }

  private removeDocument(doc: Document): void {
    if (!this.documents.delete(doc)) return;
    for (const effect of this.effects.values()) {
      effect.cleanups.get(doc)?.();
      effect.cleanups.delete(doc);
    }
  }

  effect(key: string, install: Effect): void {
    this.clear(key);
    const cleanups = new Map<Document, () => void>();
    for (const doc of this.documents) cleanups.set(doc, install(doc));
    this.effects.set(key, { install, cleanups });
  }

  clear(key: string): void {
    const effect = this.effects.get(key);
    if (!effect) return;
    this.effects.delete(key);
    for (const cleanup of effect.cleanups.values()) cleanup();
  }

  stop(): void {
    this.running = false;
    for (const key of this.effects.keys()) this.clear(key);
    this.documents.clear();
  }
}
