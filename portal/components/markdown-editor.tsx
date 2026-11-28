'use client';

import { useRef, useState } from 'react';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import { EditorToolbar } from '@/components/editor/EditorToolbar';
import { SearchReplaceBar } from '@/components/editor/SearchReplaceBar';
import { SearchReplaceToolbar } from '@/components/editor/SearchReplaceToolbar';
import { editorExtensions, markdownOf } from '@/components/editor/extensions';
import '@/components/editor/editor-styles.css';

/**
 * Markdown editor for briefs and drafts: Savel's notebook editor (E207). Its toolbar, find and
 * replace (Ctrl+F, in the rich view and the source), source view and word count, on TipTap's own
 * Markdown extension. `document`: a whole document such as a brief, with its title (a level-1
 * heading), highlight, underline, task lists and GitHub-style tables (the weekly digest has one);
 * a draft is posted as text and keeps to what survives that. The value travels in a hidden input,
 * so it works inside a server-action form, and Ctrl+S submits that form. `actions` (e.g. Save
 * and Cancel) sit at the right end of the toolbar.
 */
export function MarkdownEditor({ name, initial, placeholder, autofocus = false, actions, document = false, label = 'Draft text', minHeight = 'min-h-48' }: { name: string; initial: string; placeholder?: string; autofocus?: boolean; actions?: React.ReactNode; document?: boolean; label?: string; minHeight?: string }) {
  const [value, setValue] = useState(initial);
  const [source, setSource] = useState(false);
  const [search, setSearch] = useState(false);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: editorExtensions({ document, placeholder }),
    content: initial,
    contentType: 'markdown',
    autofocus: autofocus ? 'end' : false,
    editorProps: { attributes: { class: `tiptap-editor ${minHeight} ${document ? 'px-6 py-4 sm:px-10' : 'px-3 py-2 text-sm'}`, 'aria-label': label } },
    onUpdate: ({ editor: e }) => setValue(markdownOf(e)),
  });
  // The toolbar's active states and the counts follow every change and selection move.
  const counts = useEditorState({
    editor,
    selector: ({ editor: e, transactionNumber }) => e ? { tx: transactionNumber, words: e.storage.characterCount.words() as number, chars: e.storage.characterCount.characters() as number } : null,
  });

  function toggleSource() {
    if (source && editor) editor.commands.setContent(value, { contentType: 'markdown' }); // back to rich view with the edited source
    setSource(!source);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!(e.metaKey || e.ctrlKey)) return;
    if (e.key === 'f') { e.preventDefault(); setSearch(true); }
    if (e.key === 's') { e.preventDefault(); e.currentTarget.closest('form')?.requestSubmit(); }
  }

  return (
    <div className="overflow-hidden rounded-lg border border-input bg-background focus-within:ring-2 focus-within:ring-ring/40" onKeyDown={onKeyDown}>
      <input type="hidden" name={name} value={value} />
      {editor && <EditorToolbar editor={editor} sourceMode={source} onToggleSource={toggleSource} onToggleSearch={() => setSearch(!search)} searchActive={search} document={document} actions={actions} />}
      {search && editor && !source && <SearchReplaceBar editor={editor} onClose={() => setSearch(false)} />}
      {search && source && <SearchReplaceToolbar text={value} onTextChange={setValue} textareaRef={sourceRef} onClose={() => setSearch(false)} />}
      {source
        ? <textarea ref={sourceRef} className={`block ${minHeight} w-full resize-y bg-transparent px-4 py-3 font-mono text-sm leading-relaxed focus:outline-none`} value={value} onChange={(e) => setValue(e.target.value)} spellCheck={false} aria-label={`${label} (Markdown)`} />
        : <EditorContent editor={editor} />}
      {counts && (
        <div className="flex items-center justify-end gap-3 border-t border-border px-3 py-1 text-xs text-muted-foreground tabular-nums">
          <span>{counts.words} word{counts.words === 1 ? '' : 's'}</span>
          <span>{counts.chars} character{counts.chars === 1 ? '' : 's'}</span>
        </div>
      )}
    </div>
  );
}
