'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import type { Editor } from '@tiptap/react';
import { Search, Replace, ChevronUp, ChevronDown, X, CaseSensitive } from 'lucide-react';
import type { SearchReplaceStorage } from './SearchReplaceExtension';

interface SearchReplaceBarProps {
  editor: Editor;
  onClose: () => void;
}

export function SearchReplaceBar({ editor, onClose }: SearchReplaceBarProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [replaceTerm, setReplaceTerm] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [, forceUpdate] = useState(0);

  // Get results from extension storage
  const storage = (editor.storage as any).searchReplace as SearchReplaceStorage | undefined;
  const results = storage?.results || [];
  const currentIndex = storage?.currentIndex ?? 0;
  const matchCount = results.length;

  // Focus search input on mount
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  // Update search when term changes
  useEffect(() => {
    editor.commands.setSearchTerm(searchTerm);
  }, [searchTerm, editor]);

  // Update replace term in storage
  useEffect(() => {
    editor.commands.setReplaceTerm(replaceTerm);
  }, [replaceTerm, editor]);

  // Update case sensitivity
  useEffect(() => {
    editor.commands.setCaseSensitive(caseSensitive);
  }, [caseSensitive, editor]);

  // Clear search on unmount
  useEffect(() => {
    return () => {
      editor.commands.clearSearch();
    };
  }, [editor]);

  const findNext = useCallback(() => {
    editor.commands.findNext();
    forceUpdate((n) => n + 1);
  }, [editor]);

  const findPrev = useCallback(() => {
    editor.commands.findPrev();
    forceUpdate((n) => n + 1);
  }, [editor]);

  const handleReplace = useCallback(() => {
    editor.commands.replaceCurrent();
    forceUpdate((n) => n + 1);
  }, [editor]);

  const handleReplaceAll = useCallback(() => {
    editor.commands.replaceAll();
    forceUpdate((n) => n + 1);
  }, [editor]);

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
    <div className="flex flex-col gap-2 p-2 bg-muted/30 border-b border-border">
      {/* Search row */}
      <div className="flex items-center gap-2">
        <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
        <input
          ref={searchInputRef}
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Find..."
          className="flex-1 px-2 py-1 text-sm border border-input rounded bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary min-w-0"
        />
        <span className="text-xs text-muted-foreground whitespace-nowrap min-w-[3.5rem] text-center">
          {searchTerm ? `${matchCount > 0 ? currentIndex + 1 : 0}/${matchCount}` : ''}
        </span>
        <button type="button"
          onClick={() => setCaseSensitive(!caseSensitive)}
          className={`p-1 rounded transition-colors ${
            caseSensitive
              ? 'bg-primary/10 text-primary'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted'
          }`}
          title="Match case"
        >
          <CaseSensitive className="w-4 h-4" />
        </button>
        <button type="button"
          onClick={findPrev}
          disabled={matchCount === 0}
          className="p-1 hover:bg-muted rounded disabled:opacity-30 text-muted-foreground hover:text-foreground"
          title="Previous (Shift+Enter)"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <button type="button"
          onClick={findNext}
          disabled={matchCount === 0}
          className="p-1 hover:bg-muted rounded disabled:opacity-30 text-muted-foreground hover:text-foreground"
          title="Next (Enter)"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
        <button type="button"
          onClick={() => setShowReplace(!showReplace)}
          className={`p-1 rounded transition-colors ${
            showReplace
              ? 'bg-primary/10 text-primary'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted'
          }`}
          title="Toggle replace"
        >
          <Replace className="w-4 h-4" />
        </button>
        <button type="button"
          onClick={onClose}
          className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground"
          title="Close (Esc)"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Replace row */}
      {showReplace && (
        <div className="flex items-center gap-2">
          <Replace className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          <input
            type="text"
            value={replaceTerm}
            onChange={(e) => setReplaceTerm(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Replace..."
            className="flex-1 px-2 py-1 text-sm border border-input rounded bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary min-w-0"
          />
          <button type="button"
            onClick={handleReplace}
            disabled={matchCount === 0}
            className="px-2 py-1 text-xs font-medium border border-input rounded hover:bg-muted disabled:opacity-30"
          >
            Replace
          </button>
          <button type="button"
            onClick={handleReplaceAll}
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
