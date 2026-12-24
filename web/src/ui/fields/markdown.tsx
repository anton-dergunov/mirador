// The text editor: CodeMirror (MIT) with Markdown. What is stored is what was typed. Loaded when first needed.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useRef } from "react";

export type Format = "bold" | "list" | "heading" | "link";
/** What the buttons above the text can do to it. */
export interface Handle { format: (f: Format) => void; insert: (text: string) => void; focus: () => void }
export interface MarkdownProps { value: string; onChange: (text: string) => void; label: string; hint?: string; focus?: boolean; handle: { current: Handle | null } }

const look = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.strong, fontWeight: "700" }, { tag: tags.emphasis, fontStyle: "italic" }, { tag: tags.heading, fontWeight: "700" }, { tag: tags.link, color: "var(--link)" },
  { tag: [tags.url, tags.processingInstruction, tags.contentSeparator], color: "var(--ink-3)" }, { tag: tags.monospace, fontFamily: "ui-monospace, monospace", fontSize: ".9em" },
]));
const theme = EditorView.theme({
  "&": { color: "var(--ink)", backgroundColor: "transparent" }, "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--read)", fontSize: "var(--fs-read)", lineHeight: "var(--lh)", overflow: "auto", overscrollBehavior: "contain" },
  ".cm-content": { padding: "10px 0", caretColor: "var(--accent)" }, ".cm-line": { padding: "0 12px" }, ".cm-placeholder": { color: "var(--ink-3)" },
});

function bold(v: EditorView) {
  v.dispatch(v.state.changeByRange((r) => {
    const doc = v.state.doc, inside = doc.sliceString(r.from, r.to), around = doc.sliceString(r.from - 2, r.from) === "**" && doc.sliceString(r.to, r.to + 2) === "**";
    if (around) return { changes: [{ from: r.from - 2, to: r.from }, { from: r.to, to: r.to + 2 }], range: EditorSelection.range(r.from - 2, r.to - 2) };
    return { changes: { from: r.from, to: r.to, insert: `**${inside}**` }, range: EditorSelection.range(r.from + 2, r.to + 2) };
  }), { userEvent: "input" });
}
/** Puts a mark before every chosen line, or takes it away when all have it. */
function lines(v: EditorView, mark: string, present: RegExp) {
  const { from, to } = v.state.selection.main, doc = v.state.doc, all = Array.from({ length: doc.lineAt(to).number - doc.lineAt(from).number + 1 }, (_, i) => doc.line(doc.lineAt(from).number + i)), on = all.every((l) => present.test(l.text));
  const changes = all.map((l) => { const has = present.exec(l.text)?.[0].length ?? 0; return { from: l.from, to: l.from + has, insert: on ? "" : mark }; });
  const set = v.state.changes(changes); v.dispatch({ changes: set, selection: { anchor: set.mapPos(from, 1), head: set.mapPos(to, 1) }, userEvent: "input" });
}
function link(v: EditorView) {
  const { from, to } = v.state.selection.main, text = v.state.sliceDoc(from, to), address = /^https?:\/\/\S+$/.test(text), insert = address ? `[](${text})` : `[${text}](https://)`;
  v.dispatch({ changes: { from, to, insert }, selection: { anchor: address || !text ? from + 1 : from + insert.length - 1 }, userEvent: "input" });
}

export default function Markdown({ value, onChange, label, hint, focus, handle }: MarkdownProps) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView>(undefined), change = useRef(onChange); change.current = onChange;
  // Made once: making it again would lose the caret and what can be undone inside it.
  useEffect(() => {
    const v = (view.current = new EditorView({ parent: host.current!, state: EditorState.create({ doc: value, selection: { anchor: value.length }, extensions: [
      history(), keymap.of([{ key: "Mod-b", run: (x) => (bold(x), true) }, ...defaultKeymap.filter((k) => k.key !== "Mod-Enter"), ...historyKeymap]), markdown({ base: markdownLanguage }), look, theme, EditorView.lineWrapping, placeholder(hint ?? ""),
      EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }), EditorView.updateListener.of((u) => { if (u.docChanged) change.current(u.state.doc.toString()); }),
    ] }) }));
    handle.current = {
      format: (f) => { if (f === "bold") bold(v); else if (f === "link") link(v); else if (f === "list") lines(v, "- ", /^\s*[-*+] /); else lines(v, "## ", /^#{1,6} /); v.focus(); },
      insert: (text) => { v.dispatch(v.state.replaceSelection(text), { userEvent: "input" }); v.focus(); }, focus: () => v.focus(),
    };
    if (focus) v.focus();
    return () => { v.destroy(); handle.current = null; };
  }, []);
  useEffect(() => { const v = view.current; if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } }); }, [value]);
  return <div className="cm" ref={host} />;
}
