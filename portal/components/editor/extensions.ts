import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Highlight from '@tiptap/extension-highlight';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { CharacterCount } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import { SearchReplace } from './SearchReplaceExtension';
import { MarkdownClipboard } from './MarkdownClipboard';

/**
 * The editor's extensions (E207), shared by MarkdownEditor and its round-trip test. `document`: a
 * brief, with its title (H1), highlight, underline, task lists and tables. A draft is posted as
 * text, so it keeps to what survives that: no underline (HTML in Markdown), no highlight or tables.
 */
export function editorExtensions({ document, placeholder }: { document: boolean; placeholder?: string }) {
  return [
    StarterKit.configure({
      heading: { levels: document ? [1, 2, 3] : [2, 3] },
      link: { openOnClick: false, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } },
      ...(document ? {} : { underline: false as const }),
    }),
    Placeholder.configure({ placeholder: placeholder ?? 'Write the draft…' }),
    Markdown,
    MarkdownClipboard,
    CharacterCount,
    SearchReplace,
    ...(document ? [Highlight, TaskList, TaskItem.configure({ nested: true }), TableKit.configure({ table: { resizable: false } })] : []),
  ];
}

/** The editor's Markdown. The empty paragraph TipTap keeps after a closing list or table is not content. */
export function markdownOf(editor: { getMarkdown: () => string }): string {
  return editor.getMarkdown().replace(/\n+$/, '');
}
