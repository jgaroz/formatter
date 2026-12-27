import { useEffect, useRef } from 'react';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, placeholder as placeholderExtension } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { indentWithTab } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { setDiagnostics } from '@codemirror/lint';
import { tags as t } from '@lezer/highlight';
import { html } from '@codemirror/lang-html';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';
import type { Diagnostic } from '../core/model';

const LANGUAGES: Record<string, () => Extension> = {
  json: () => json(),
  jsonl: () => json(),
  xml: () => xml(),
  yaml: () => yaml(),
  markdown: () => markdown(),
  html: () => html(),
};

// Los colores son variables CSS: el tema claro/oscuro no requiere reconfigurar el editor.
const highlight = HighlightStyle.define([
  { tag: [t.propertyName, t.attributeName, t.definition(t.propertyName)], color: 'var(--syn-key)' },
  { tag: [t.string, t.attributeValue], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--syn-number)' },
  { tag: [t.tagName, t.keyword, t.typeName], color: 'var(--syn-tag)' },
  { tag: [t.comment, t.meta, t.processingInstruction], color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: t.heading, color: 'var(--syn-tag)', fontWeight: '700' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: [t.link, t.url], color: 'var(--syn-string)', textDecoration: 'underline' },
  { tag: t.invalid, color: 'var(--danger)' },
]);

interface Props {
  value: string;
  onChange?: (value: string) => void;
  language?: string;
  readOnly?: boolean;
  placeholder?: string;
  diagnostics?: Diagnostic[];
  label: string;
}

export function CodeEditor({ value, onChange, language = 'text', readOnly = false, placeholder, diagnostics, label }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const change = useRef(onChange);
  const external = useRef(false);
  const languageSlot = useRef(new Compartment());
  const readOnlySlot = useRef(new Compartment());
  change.current = onChange;

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          syntaxHighlighting(highlight),
          EditorView.contentAttributes.of({ 'aria-label': label }),
          languageSlot.current.of(LANGUAGES[language]?.() ?? []),
          readOnlySlot.current.of(EditorState.readOnly.of(readOnly)),
          ...(placeholder ? [placeholderExtension(placeholder)] : []),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !external.current) change.current?.(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
    // El editor se crea una sola vez; los cambios posteriores se aplican en los efectos siguientes.
  }, []);

  useEffect(() => {
    const editor = view.current!;
    const current = editor.state.doc.toString();
    if (current === value) return;
    external.current = true;
    editor.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    external.current = false;
  }, [value]);

  useEffect(() => {
    view.current!.dispatch({ effects: languageSlot.current.reconfigure(LANGUAGES[language]?.() ?? []) });
  }, [language]);

  useEffect(() => {
    view.current!.dispatch({ effects: readOnlySlot.current.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly]);

  useEffect(() => {
    const editor = view.current!;
    const { doc } = editor.state;
    const marks = (diagnostics ?? [])
      .filter((d) => d.line !== undefined && d.line <= doc.lines)
      .map((d) => {
        const line = doc.line(Math.max(1, d.line!));
        const from = Math.min(line.to, line.from + Math.max(0, (d.column ?? 1) - 1));
        return { from, to: Math.max(from, line.to), severity: d.severity, message: d.message };
      });
    editor.dispatch(setDiagnostics(editor.state, marks));
  }, [diagnostics, value]);

  return <div className="editor" ref={host} />;
}
