'use client';

import type { Editor } from '@tiptap/react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Minus,
  Link,
  Table,
  Undo2,
  Redo2,
  FileCode,
  Pilcrow,
  RemoveFormatting,
  Search,
} from 'lucide-react';

interface EditorToolbarProps {
  editor: Editor;
  sourceMode: boolean;
  onToggleSource: () => void;
  onToggleSearch: () => void;
  searchActive: boolean;
  /** A whole document (a brief): H1, highlight, underline, task lists and tables. A draft is posted as text, so it keeps to what survives that. */
  document?: boolean;
  /** Buttons at the right end, e.g. Save and Cancel. */
  actions?: React.ReactNode;
}

function ToolbarButton({
  onClick,
  isActive = false,
  disabled = false,
  title,
  children,
}: {
  onClick: () => void;
  isActive?: boolean;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => { e.preventDefault(); onClick(); }}
      disabled={disabled}
      className={`p-1.5 rounded-md transition-colors ${
        isActive
          ? 'bg-primary/10 text-primary'
          : 'text-muted-foreground hover:text-foreground hover:bg-muted'
      } disabled:opacity-30 disabled:cursor-not-allowed`}
      title={title}
    >
      {children}
    </button>
  );
}

function Separator() {
  return <div className="w-px h-5 bg-border mx-0.5" />;
}

export function EditorToolbar({ editor, sourceMode, onToggleSource, onToggleSearch, searchActive, document = false, actions }: EditorToolbarProps) {
  const iconSize = 'w-4 h-4';

  const insertTable = () => {
    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  };

  const setLink = () => {
    const previousUrl = editor.getAttributes('link').href;
    const url = window.prompt('URL', previousUrl || 'https://');
    if (url === null) return;
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };

  return (
    <div className="flex items-center gap-0.5 px-3 py-1.5 border-b border-border bg-muted/30 flex-wrap">
      {/* Block type */}
      <ToolbarButton
        onClick={() => editor.chain().focus().setParagraph().run()}
        isActive={editor.isActive('paragraph') && !editor.isActive('heading')}
        disabled={sourceMode}
        title="Paragraph"
      >
        <Pilcrow className={iconSize} />
      </ToolbarButton>
      {document && (
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          isActive={editor.isActive('heading', { level: 1 })}
          disabled={sourceMode}
          title="Heading 1"
        >
          <Heading1 className={iconSize} />
        </ToolbarButton>
      )}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        isActive={editor.isActive('heading', { level: 2 })}
        disabled={sourceMode}
        title="Heading 2"
      >
        <Heading2 className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        isActive={editor.isActive('heading', { level: 3 })}
        disabled={sourceMode}
        title="Heading 3"
      >
        <Heading3 className={iconSize} />
      </ToolbarButton>

      <Separator />

      {/* Marks */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBold().run()}
        isActive={editor.isActive('bold')}
        disabled={sourceMode}
        title="Bold (Ctrl+B)"
      >
        <Bold className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleItalic().run()}
        isActive={editor.isActive('italic')}
        disabled={sourceMode}
        title="Italic (Ctrl+I)"
      >
        <Italic className={iconSize} />
      </ToolbarButton>
      {document && (
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          isActive={editor.isActive('underline')}
          disabled={sourceMode}
          title="Underline (Ctrl+U)"
        >
          <Underline className={iconSize} />
        </ToolbarButton>
      )}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleStrike().run()}
        isActive={editor.isActive('strike')}
        disabled={sourceMode}
        title="Strikethrough"
      >
        <Strikethrough className={iconSize} />
      </ToolbarButton>
      {document && (
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleHighlight().run()}
          isActive={editor.isActive('highlight')}
          disabled={sourceMode}
          title="Highlight"
        >
          <Highlighter className={iconSize} />
        </ToolbarButton>
      )}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleCode().run()}
        isActive={editor.isActive('code')}
        disabled={sourceMode}
        title="Inline Code"
      >
        <Code className={iconSize} />
      </ToolbarButton>

      <Separator />

      {/* Lists */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        isActive={editor.isActive('bulletList')}
        disabled={sourceMode}
        title="Bullet List"
      >
        <List className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        isActive={editor.isActive('orderedList')}
        disabled={sourceMode}
        title="Ordered List"
      >
        <ListOrdered className={iconSize} />
      </ToolbarButton>
      {document && (
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleTaskList().run()}
          isActive={editor.isActive('taskList')}
          disabled={sourceMode}
          title="Task List"
        >
          <ListChecks className={iconSize} />
        </ToolbarButton>
      )}

      <Separator />

      {/* Insert */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
        isActive={editor.isActive('blockquote')}
        disabled={sourceMode}
        title="Blockquote"
      >
        <Quote className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().setHorizontalRule().run()}
        disabled={sourceMode}
        title="Horizontal Rule"
      >
        <Minus className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleCodeBlock().run()}
        isActive={editor.isActive('codeBlock')}
        disabled={sourceMode}
        title="Code Block"
      >
        <FileCode className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={setLink}
        isActive={editor.isActive('link')}
        disabled={sourceMode}
        title="Link (Ctrl+K)"
      >
        <Link className={iconSize} />
      </ToolbarButton>
      {document && (
        <ToolbarButton
          onClick={insertTable}
          disabled={sourceMode}
          title="Insert Table"
        >
          <Table className={iconSize} />
        </ToolbarButton>
      )}

      <Separator />

      {/* History */}
      <ToolbarButton
        onClick={() => editor.chain().focus().undo().run()}
        disabled={sourceMode || !editor.can().undo()}
        title="Undo (Ctrl+Z)"
      >
        <Undo2 className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().redo().run()}
        disabled={sourceMode || !editor.can().redo()}
        title="Redo (Ctrl+Shift+Z)"
      >
        <Redo2 className={iconSize} />
      </ToolbarButton>

      <ToolbarButton
        onClick={() => editor.chain().focus().clearNodes().unsetAllMarks().run()}
        disabled={sourceMode}
        title="Clear Formatting"
      >
        <RemoveFormatting className={iconSize} />
      </ToolbarButton>

      <Separator />

      <ToolbarButton
        onClick={onToggleSearch}
        isActive={searchActive}
        title="Find & Replace (Ctrl+F)"
      >
        <Search className={iconSize} />
      </ToolbarButton>

      {/* Spacer + Source toggle */}
      <div className="flex-1" />
      <button
        type="button"
        onClick={onToggleSource}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
          sourceMode
            ? 'bg-primary/10 text-primary'
            : 'text-muted-foreground hover:text-foreground hover:bg-muted'
        }`}
        title="Toggle markdown source"
      >
        <Code className="w-3.5 h-3.5" />
        Source
      </button>
      {actions && <><Separator /><div className="flex items-center gap-1">{actions}</div></>}
    </div>
  );
}
