/**
 * Markdown on the clipboard (T1142). @tiptap/markdown parses and serializes
 * documents but leaves the clipboard alone; tiptap-markdown, which it
 * replaced, also did these two things, and notes rely on them:
 * - pasting plain text that is Markdown (from a chat, a .md file, an editor
 *   without rich text) inserts it formatted, not as literal `**` and `#`;
 * - copying puts Markdown on the clipboard's text/plain, so a paste into a
 *   plain-text field keeps headings, lists and links.
 * A paste that carries HTML (from a web page or another rich editor) is left
 * to TipTap, which reads the HTML.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

export const MarkdownClipboard = Extension.create({
  name: 'markdownClipboard',

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey('markdownClipboard'),
        props: {
          handlePaste(view, event) {
            const data = event.clipboardData;
            if (!data || !editor.markdown) return false;
            if (data.types.includes('text/html') || data.files.length) return false;
            const text = data.getData('text/plain');
            if (!text) return false;
            // Inside a code block, text is code: no Markdown parsing.
            if (view.state.selection.$from.parent.type.spec.code) return false;
            editor.commands.insertContent(text, { contentType: 'markdown' });
            return true;
          },
          clipboardTextSerializer(slice) {
            if (!editor.markdown) return slice.content.textBetween(0, slice.content.size, '\n\n');
            return editor.markdown.serialize({ type: 'doc', content: slice.content.toJSON() ?? [] });
          },
        },
      }),
    ];
  },
});
