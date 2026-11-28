'use client';

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface SearchReplaceStorage {
  searchTerm: string;
  replaceTerm: string;
  results: { from: number; to: number }[];
  currentIndex: number;
  caseSensitive: boolean;
}

export interface SearchReplaceOptions {
  searchResultClass: string;
  currentResultClass: string;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    searchReplace: {
      setSearchTerm: (searchTerm: string) => ReturnType;
      setReplaceTerm: (replaceTerm: string) => ReturnType;
      setCaseSensitive: (caseSensitive: boolean) => ReturnType;
      findNext: () => ReturnType;
      findPrev: () => ReturnType;
      replaceCurrent: () => ReturnType;
      replaceAll: () => ReturnType;
      clearSearch: () => ReturnType;
    };
  }
}

const pluginKey = new PluginKey('searchReplace');

function escapeRegex(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMatches(
  doc: any,
  searchTerm: string,
  caseSensitive: boolean
): { from: number; to: number }[] {
  if (!searchTerm) return [];

  const results: { from: number; to: number }[] = [];
  const flags = caseSensitive ? 'g' : 'gi';
  const regex = new RegExp(escapeRegex(searchTerm), flags);

  doc.descendants((node: any, pos: number) => {
    if (!node.isText) return;

    const text = node.text || '';
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;
      results.push({ from, to });
    }
  });

  return results;
}

export const SearchReplace = Extension.create<SearchReplaceOptions, SearchReplaceStorage>({
  name: 'searchReplace',

  addOptions() {
    return {
      searchResultClass: 'search-result',
      currentResultClass: 'search-result-current',
    };
  },

  addStorage() {
    return {
      searchTerm: '',
      replaceTerm: '',
      results: [],
      currentIndex: 0,
      caseSensitive: false,
    };
  },

  addCommands() {
    return {
      setSearchTerm:
        (searchTerm: string) =>
        ({ editor, tr, dispatch }) => {
          this.storage.searchTerm = searchTerm;
          this.storage.results = findMatches(
            editor.state.doc,
            searchTerm,
            this.storage.caseSensitive
          );
          this.storage.currentIndex = 0;

          // Force view update using the provided transaction
          if (dispatch) dispatch(tr);
          return true;
        },

      setReplaceTerm:
        (replaceTerm: string) =>
        () => {
          this.storage.replaceTerm = replaceTerm;
          return true;
        },

      setCaseSensitive:
        (caseSensitive: boolean) =>
        ({ editor, tr, dispatch }) => {
          this.storage.caseSensitive = caseSensitive;
          this.storage.results = findMatches(
            editor.state.doc,
            this.storage.searchTerm,
            caseSensitive
          );
          this.storage.currentIndex = 0;
          if (dispatch) dispatch(tr);
          return true;
        },

      findNext:
        () =>
        ({ chain }) => {
          const { results, currentIndex } = this.storage;
          if (results.length === 0) return false;

          const nextIndex = (currentIndex + 1) % results.length;
          this.storage.currentIndex = nextIndex;

          const result = results[nextIndex];
          chain()
            .setTextSelection({ from: result.from, to: result.to })
            .scrollIntoView()
            .run();

          return true;
        },

      findPrev:
        () =>
        ({ chain }) => {
          const { results, currentIndex } = this.storage;
          if (results.length === 0) return false;

          const prevIndex = (currentIndex - 1 + results.length) % results.length;
          this.storage.currentIndex = prevIndex;

          const result = results[prevIndex];
          chain()
            .setTextSelection({ from: result.from, to: result.to })
            .scrollIntoView()
            .run();

          return true;
        },

      replaceCurrent:
        () =>
        ({ editor, chain }) => {
          const { results, currentIndex, replaceTerm } = this.storage;
          if (results.length === 0) return false;

          const result = results[currentIndex];

          // Replace the current match.
          chain()
            .setTextSelection({ from: result.from, to: result.to })
            .insertContent(replaceTerm)
            .run();

          // Re-scan the updated document. When the search and replace terms
          // differ in length, every later match shifts position — recomputing
          // keeps their ranges correct instead of pointing at stale offsets.
          this.storage.results = findMatches(
            editor.state.doc,
            this.storage.searchTerm,
            this.storage.caseSensitive
          );

          // The replaced slot is now occupied by the former "next" match; wrap
          // to the start if we just replaced the last one.
          if (this.storage.currentIndex >= this.storage.results.length) {
            this.storage.currentIndex = 0;
          }

          // Move the selection to the new current match. This dispatches a
          // transaction, which rebuilds the decoration set from the freshly
          // recomputed positions so the highlight follows the replacement
          // instead of lingering on a stale range. When no matches remain,
          // dispatch an empty transaction so the highlights clear.
          const next = this.storage.results[this.storage.currentIndex];
          if (next) {
            editor
              .chain()
              .setTextSelection({ from: next.from, to: next.to })
              .scrollIntoView()
              .run();
          } else {
            editor.view.dispatch(editor.state.tr);
          }

          return true;
        },

      replaceAll:
        () =>
        ({ editor, chain }) => {
          const { results, replaceTerm, searchTerm } = this.storage;
          if (results.length === 0 || !searchTerm) return false;

          // Replace from end to start to preserve positions
          const sortedResults = [...results].sort((a, b) => b.from - a.from);

          editor.view.dispatch(
            sortedResults.reduce((tr, result) => {
              return tr.replaceWith(result.from, result.to, editor.schema.text(replaceTerm));
            }, editor.state.tr)
          );

          // Clear results after replacing all
          this.storage.results = [];
          this.storage.currentIndex = 0;

          return true;
        },

      clearSearch:
        () =>
        ({ tr, dispatch }) => {
          this.storage.searchTerm = '';
          this.storage.replaceTerm = '';
          this.storage.results = [];
          this.storage.currentIndex = 0;
          if (dispatch) dispatch(tr);
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const { searchResultClass, currentResultClass } = this.options;
    const storage = this.storage;

    return [
      new Plugin({
        key: pluginKey,
        props: {
          decorations: (state) => {
            const { results, currentIndex } = storage;

            if (results.length === 0) {
              return DecorationSet.empty;
            }

            // A replacement dispatches its transaction before the results are
            // recomputed, so this can briefly run with positions from the old
            // doc. Skip any range that no longer fits the current document —
            // DecorationSet.create throws on out-of-range positions.
            const docSize = state.doc.content.size;
            const decorations = results.reduce<Decoration[]>((acc, result, index) => {
              if (result.from < 0 || result.to > docSize || result.from >= result.to) {
                return acc;
              }
              const className =
                index === currentIndex
                  ? `${searchResultClass} ${currentResultClass}`
                  : searchResultClass;
              acc.push(Decoration.inline(result.from, result.to, { class: className }));
              return acc;
            }, []);

            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});
