/**
 * Citations by reference. Models never see or write URLs: every input item gets a short
 * ref (R1, R2, ...), the model cites `[anchor](R12)`, and `resolve` swaps in the real URL.
 * Links to anything else are removed, so invented, transposed or truncated links cannot
 * reach the output. (Pattern from the tech-foresight design review; implementation ours.)
 */
const LINK_RE = /(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g;
const REF_RE = /^R\d+$/;

export class Citations {
  private urlForRef = new Map<string, string>();
  private refForUrl = new Map<string, string>();
  private labelForRef = new Map<string, string>();

  /** The refs so far, to keep with a conversation and restore on its next turn (the assistant). */
  entries(): { ref: string; url: string; label: string }[] {
    return [...this.urlForRef.entries()].map(([ref, url]) => ({ ref, url, label: this.labelForRef.get(ref) ?? 'source' }));
  }

  static from(entries: { ref: string; url: string; label: string }[]): Citations {
    const c = new Citations();
    for (const e of [...entries].sort((a, b) => Number(a.ref.slice(1)) - Number(b.ref.slice(1)))) c.ref(e.url, e.label);
    return c;
  }

  /** Whether a URL has a ref: a link the model may cite. */
  has(url: string): boolean {
    return this.refForUrl.has(url);
  }

  ref(url: string, label = 'source'): string {
    const existing = this.refForUrl.get(url);
    if (existing) return existing;
    const r = `R${this.urlForRef.size + 1}`;
    this.refForUrl.set(url, r);
    this.urlForRef.set(r, url);
    this.labelForRef.set(r, label);
    return r;
  }

  /**
   * The reverse, for text a model is asked to revise (a redraft): links to known URLs become
   * refs again, any other link becomes its text, so the model still never sees a URL.
   */
  toRefs(md: string): string {
    return md.replace(LINK_RE, (_m, anchor: string, target: string) => {
      const r = this.refForUrl.get(target);
      return r ? `[${anchor}](${r})` : anchor;
    });
  }

  /** Replace `(R12)` targets with URLs; unlink anything that is not a known ref. */
  resolve(md: string): { markdown: string; rejected: string[] } {
    const rejected: string[] = [];
    let out = md.replace(LINK_RE, (_m, anchor: string, target: string) => {
      const url = this.urlForRef.get(target);
      if (!url) {
        rejected.push(target);
        return anchor;
      }
      const text = REF_RE.test(anchor.trim()) ? (this.labelForRef.get(target) ?? 'source') : anchor;
      return `[${text}](${url})`;
    });
    // Bare refs left outside link syntax ("[R12]", "[R3, R7]", "(R3, R7)") become proper links
    // when known; unknown ones are dropped.
    const link = (r: string) => {
      const url = this.urlForRef.get(r);
      if (!url) rejected.push(r);
      return url ? `[${this.labelForRef.get(r) ?? 'source'}](${url})` : '';
    };
    out = out
      .replace(/\[(R\d+)\](?!\()/g, (_m, r: string) => link(r))
      .replace(/\[(R\d+(?:,\s*R\d+)+)\](?!\()/g, (_m, list: string) => `(${list})`)
      .replace(/\((R\d+(?:,\s*R\d+)*)\)/g, (_m, list: string) => {
        const links = list.split(/,\s*/).map(link).filter(Boolean);
        return links.length ? `(${links.join(', ')})` : '';
      })
      .replace(/\(\s*(?:,\s*)*\)/g, '') // empty "( , )" left by unknown refs
      // Citations written back to back would render as one run of text: separate them.
      .replace(/(\]\([^)\s]+\))(?=\[[^\]]+\]\()/g, '$1, ');
    return { markdown: out, rejected };
  }
}

export const CITATION_RULE =
  'Cite with Markdown links whose target is the source ref, e.g. [EULAR 2022 recommendations](R12) or [DAS28-CRP 4.1, 3 March](R3). ' +
  'Link text is always words (the source or subject), never the ref itself. ' +
  'Use only refs that appear in the input; never write URLs.';
