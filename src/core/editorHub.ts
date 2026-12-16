import { Extension, Range, StateEffect } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { LETTERS_RE } from "./text";
import { mergeRanges } from "./protect";
import { bodyStart } from "./editing";

/** Dispatched to every editor to make the hub rebuild its decorations. */
export const refreshEffect = StateEffect.define<null>();

export interface Token {
  from: number;
  to: number;
  text: string;
}

export interface WindowContext {
  view: EditorView;
  /** The part of the document being decorated, with some margin around the screen. */
  from: number;
  to: number;
  text: string;
  livePreview: boolean;
  /** True if an absolute position lies in code, frontmatter, a URL, math or a comment. */
  isProtected(pos: number): boolean;
  /** Letter-only words of the window, with absolute offsets. Computed once and shared. */
  tokens(): Token[];
}

export interface Decorator {
  build(ctx: WindowContext, out: Range<Decoration>[]): void;
}

const MARGIN = 1200;
const MAX_WINDOW = 60000;
const MAX_DECORATIONS = 4000;
const PROTECTED_NODE = /code|frontmatter|math|url|comment|hmd-escape/i;

/**
 * One editor plugin for all highlight-style features. Every module that wants to colour or
 * decorate text registers a Decorator here, so the document is read and analysed only once.
 */
export class EditorHub {
  private readonly decorators = new Map<string, Decorator>();
  private readonly views = new Set<EditorView>();

  set(id: string, decorator: Decorator | null): void {
    if (decorator) this.decorators.set(id, decorator);
    else this.decorators.delete(id);
    this.refresh();
  }

  private scheduled = false;

  // Several modules can change in a single turn (language, settings, startup).
  refresh(): void {
    if (this.scheduled || !this.views.size) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.flush();
    });
  }

  private flush(): void {
    for (const view of this.views) {
      try {
        view.dispatch({ effects: refreshEffect.of(null) });
      } catch {
        this.views.delete(view);
      }
    }
  }

  extension(): Extension {
    const { views, decorators } = this;
    return ViewPlugin.fromClass(
      class {
        decorations: DecorationSet = Decoration.none;
        private readonly view: EditorView;

        constructor(view: EditorView) {
          this.view = view;
          views.add(view);
          this.decorations = this.compute(view);
        }

        update(update: ViewUpdate): void {
          const forced = update.transactions.some((tr) => tr.effects.some((e) => e.is(refreshEffect)));
          if (update.docChanged || update.viewportChanged || forced) this.decorations = this.compute(update.view);
        }

        destroy(): void {
          views.delete(this.view);
        }

        compute(view: EditorView): DecorationSet {
          if (!decorators.size) return Decoration.none;
          const ctx = buildContext(view);
          const out: Range<Decoration>[] = [];
          for (const decorator of decorators.values()) {
            try {
              decorator.build(ctx, out);
            } catch (error) {
              console.error("Authority: a decorator failed", error);
            }
            if (out.length > MAX_DECORATIONS) break;
          }
          return Decoration.set(out.slice(0, MAX_DECORATIONS), true);
        }
      },
      { decorations: (plugin) => plugin.decorations },
    );
  }
}

function buildContext(view: EditorView): WindowContext {
  const { state } = view;
  const doc = state.doc;
  // A single unwrapped paragraph or a large fold may span the entire book.
  // Never undo the cap when aligning the editor window to line boundaries.
  const visible = view.visibleRanges[0] ?? view.viewport;
  let from = Math.max(0, visible.from - MARGIN);
  let to = Math.min(doc.length, view.viewport.to + MARGIN);
  if (to - from > MAX_WINDOW) {
    to = Math.min(doc.length, from + MAX_WINDOW);
  }
  // Align in the margin instead of materialising the entire surrounding lines.
  if (from) from += doc.sliceString(from, visible.from).indexOf("\n") + 1;
  if (to < doc.length) {
    const end = Math.max(from, to - MARGIN);
    const last = doc.sliceString(end, to).lastIndexOf("\n");
    if (last >= 0) to = end + last;
  }
  const text = doc.sliceString(from, to);

  // Protected ranges from the editor's own syntax tree, plus the frontmatter found by hand.
  const ranges: [number, number][] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (PROTECTED_NODE.test(node.name)) {
        ranges.push([node.from, node.to]);
        return false;
      }
      return undefined;
    },
  });
  const yaml = bodyStart(doc);
  if (yaml > 0) ranges.push([0, yaml]);
  const protectedRanges = mergeRanges(ranges);

  let tokens: Token[] | null = null;
  return {
    view,
    from,
    to,
    text,
    livePreview: state.field(editorLivePreviewField, false) ?? false,
    isProtected(pos: number): boolean {
      let lo = 0;
      let hi = protectedRanges.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const [a, b] = protectedRanges[mid];
        if (pos < a) hi = mid;
        else if (pos >= b) lo = mid + 1;
        else return true;
      }
      return false;
    },
    tokens(): Token[] {
      if (tokens) return tokens;
      tokens = [];
      LETTERS_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = LETTERS_RE.exec(text)) !== null) {
        tokens.push({ from: from + m.index, to: from + m.index + m[0].length, text: m[0] });
      }
      return tokens;
    },
  };
}
