import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Children, isValidElement, type ReactNode } from 'react';

/** Heading slug shared by the rendered ids and `outline()`, so table-of-contents links match. */
export function slugify(text: string): string {
  return text.toLowerCase().replace(/[–—]/g, '-').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-');
}

function textOf(node: ReactNode): string {
  return Children.toArray(node).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : isValidElement<{ children?: ReactNode }>(c) ? textOf(c.props.children) : '')).join('');
}

/** `##` and `###` headings of a Markdown document, for an "On this page" outline. */
export function outline(md: string): { depth: 2 | 3; text: string; id: string }[] {
  return [...md.matchAll(/^(##|###) (.+)$/gm)].map((m) => {
    const text = m[2].replace(/[*_`]/g, '').trim();
    return { depth: m[1].length as 2 | 3, text, id: slugify(text) };
  });
}

/** An article's figure (E209): the image, then its caption (the alt text). Inline-level, as Markdown puts images inside paragraphs. */
function Figure({ src, alt }: { src?: string | Blob; alt?: string }) {
  if (typeof src !== 'string') return null;
  return (
    <span className="not-prose my-5 block">
      {/* eslint-disable-next-line @next/next/no-img-element -- the article's own figure, served by the app */}
      <img src={src} alt={alt ?? ''} loading="lazy" className="mx-auto max-h-[36rem] w-auto max-w-full rounded-md border border-border" />
      {alt && <span className="mt-1.5 block text-xs leading-snug text-muted-foreground">{alt}</span>}
    </span>
  );
}

function AnchoredH2({ children }: { children?: ReactNode }) {
  return <h2 id={slugify(textOf(children))} className="scroll-mt-6">{children}</h2>;
}
function AnchoredH3({ children }: { children?: ReactNode }) {
  return <h3 id={slugify(textOf(children))} className="scroll-mt-6">{children}</h3>;
}

export function Markdown({ children, anchors = false, figures = false }: { children: string; anchors?: boolean; figures?: boolean }) {
  return (
    <div className="prose prose-sm max-w-none dark:prose-invert prose-a:text-[var(--flag-blue)] prose-code:before:content-none prose-code:after:content-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Links inside the app stay in the tab; anything external opens a new one.
          a: ({ href, ...p }) => (href?.startsWith('/') || href?.startsWith('#') ? <a href={href} {...p} /> : <a href={href} {...p} target="_blank" rel="noopener noreferrer" />),
          ...(anchors ? { h2: AnchoredH2, h3: AnchoredH3 } : {}),
          ...(figures ? { img: Figure } : {}),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
