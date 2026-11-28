import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

/** Read a repo document (docs/*.md), from the image or the source tree. */
export function readDoc(name: string): string | null {
  const c = [path.resolve(process.cwd(), 'docs', name), path.resolve(process.cwd(), '../docs', name)];
  const f = c.find((p) => existsSync(p));
  return f ? readFileSync(f, 'utf8') : null;
}
