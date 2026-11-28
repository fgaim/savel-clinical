'use client';

import { useMemo, useState } from 'react';
import { Search, Replace, ChevronUp, ChevronDown, X } from 'lucide-react';

interface SearchReplaceToolbarProps {
  text: string;
  onTextChange: (text: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onClose: () => void;
  /** If true, only show search functionality without replace */
  searchOnly?: boolean;
}

export function SearchReplaceToolbar({
  text,
  onTextChange,
  textareaRef,
  onClose,
  searchOnly = false,
}: SearchReplaceToolbarProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [replaceTerm, setReplaceTerm] = useState('');
  const [current, setCurrent] = useState(0);
  const [showReplace, setShowReplace] = useState(false);
  // Matches are derived from the text, never stored: they follow every edit (erena, E207).
  const matches = useMemo(() => findAll(text, searchTerm), [text, searchTerm]);
  const matchCount = matches.length;
  const currentMatch = matchCount ? Math.min(current, matchCount - 1) : 0;

  // Select a match in the textarea and scroll it into view. `inText` is the text after a replace,
  // which the textarea shows only once the parent has re-rendered (hence the next frame).
  function navigateToMatch(index: number, inText = text) {
    const all = inText === text ? matches : findAll(inText, searchTerm);
    const match = all[index];
    const textarea = textareaRef.current;
    if (!match || match.index === undefined || !textarea) return;
    textarea.focus();
    textarea.setSelectionRange(match.index, match.index + match[0].length);
    const linesBefore = inText.slice(0, match.index).split('\n').length;
    const lineHeight = textarea.scrollHeight / inText.split('\n').length;
    textarea.scrollTop = Math.max(0, (linesBefore - 3) * lineHeight);
  }

  const findNext = () => {
    if (matchCount === 0) return;
    const next = (currentMatch + 1) % matchCount;
    setCurrent(next);
    navigateToMatch(next);
  };

  const findPrev = () => {
    if (matchCount === 0) return;
    const prev = (currentMatch - 1 + matchCount) % matchCount;
    setCurrent(prev);
    navigateToMatch(prev);
  };

  const replaceCurrent = () => {
    const match = matches[currentMatch];
    if (!match || match.index === undefined) return;
    const newText = text.slice(0, match.index) + replaceTerm + text.slice(match.index + match[0].length);
    // One fewer match now: stay on the one that took this slot, wrapping after the last.
    const remaining = matchCount - 1;
    const nextIndex = remaining > 0 ? currentMatch % remaining : 0;
    setCurrent(nextIndex);
    onTextChange(newText);
    if (remaining > 0) requestAnimationFrame(() => navigateToMatch(nextIndex, newText));
  };

  const replaceAll = () => {
    if (!searchTerm || matchCount === 0) return;
    onTextChange(text.replace(new RegExp(escapeRegex(searchTerm), 'gi'), () => replaceTerm));
    setCurrent(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        findPrev();
      } else {
        findNext();
      }
    }
  };

  return (
    <div className="flex flex-col gap-2 border-b border-border bg-card px-3 py-2">
      {/* Search row */}
      <div className="flex items-center gap-2">
        <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
        <input
          autoFocus
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Find..."
          className="flex-1 px-2 py-1 text-sm border border-input rounded bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
        />
        <span className="text-xs text-muted-foreground whitespace-nowrap min-w-[4rem] text-center">
          {searchTerm ? `${matchCount > 0 ? currentMatch + 1 : 0}/${matchCount}` : ''}
        </span>
        <button type="button"
          onClick={findPrev}
          disabled={matchCount === 0}
          className="p-1 hover:bg-muted rounded disabled:opacity-30"
          title="Previous (Shift+Enter)"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <button type="button"
          onClick={findNext}
          disabled={matchCount === 0}
          className="p-1 hover:bg-muted rounded disabled:opacity-30"
          title="Next (Enter)"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
        {!searchOnly && (
          <button type="button"
            onClick={() => setShowReplace(!showReplace)}
            className={`p-1 rounded ${showReplace ? 'bg-muted' : 'hover:bg-muted'}`}
            title="Toggle replace"
          >
            <Replace className="w-4 h-4" />
          </button>
        )}
        <button type="button"
          onClick={onClose}
          className="p-1 hover:bg-muted rounded"
          title="Close (Esc)"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Replace row */}
      {!searchOnly && showReplace && (
        <div className="flex items-center gap-2">
          <Replace className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          <input
            type="text"
            value={replaceTerm}
            onChange={(e) => setReplaceTerm(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Replace..."
            className="flex-1 px-2 py-1 text-sm border border-input rounded bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <button type="button"
            onClick={replaceCurrent}
            disabled={matchCount === 0}
            className="px-2 py-1 text-xs font-medium border border-input rounded hover:bg-muted disabled:opacity-30"
          >
            Replace
          </button>
          <button type="button"
            onClick={replaceAll}
            disabled={matchCount === 0}
            className="px-2 py-1 text-xs font-medium border border-input rounded hover:bg-muted disabled:opacity-30"
          >
            All
          </button>
        </div>
      )}
    </div>
  );
}

function findAll(text: string, term: string): RegExpExecArray[] {
  return term ? [...text.matchAll(new RegExp(escapeRegex(term), 'gi'))] : [];
}

function escapeRegex(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
