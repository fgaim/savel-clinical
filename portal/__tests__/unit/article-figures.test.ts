import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { figureName, placedFigures, processFigure, withFigureUrls } = await import('@/lib/article-figures');
const { differsFromPublished, publishedFigureNames, snapshotOf } = await import('@/lib/article-publish');
const { articleFile, parseArticle } = await import('@/lib/articles');
const { articleSpeech } = await import('@/lib/speech');

const md = 'Intro.\n\n![The 1908 line, sixty kilometres inland](figures/assab-1908.png)\n\nMore ([source](https://example.org/a)).\n\n![Second](figures/map.jpg "title")';

describe('figure names and references', () => {
  it('names a file the way the text refers to it', () => {
    expect(figureName('Assab 1908 Line.PNG')).toBe('assab-1908-line.png');
    expect(figureName('photo.JPEG')).toBe('photo.jpg');
    expect(figureName('../../etc/passwd.png')).toBe('passwd.png');
  });
  it('finds the figures the text places', () => {
    expect(placedFigures(md)).toEqual(['assab-1908.png', 'map.jpg']);
  });
  it('points them at a route, with their version', () => {
    const out = withFigureUrls(md, '/api/articles/abc/figures', (n) => (n === 'map.jpg' ? 'v1' : undefined));
    expect(out).toContain('](/api/articles/abc/figures/assab-1908.png)');
    expect(out).toContain('](/api/articles/abc/figures/map.jpg?v=v1 "title")');
    expect(out).toContain('[source](https://example.org/a)');
  });
});

describe('processing an image', () => {
  it('keeps a PNG lossless, shrinks it to 2000 px and drops its metadata', async () => {
    const png = await sharp({ create: { width: 2600, height: 1300, channels: 3, background: '#12ad2b' } }).png().withMetadata({ exif: { IFD0: { Copyright: 'someone' } } }).toBuffer();
    const f = await processFigure(png);
    expect(f).toMatchObject({ mime: 'image/png', width: 2000, height: 1000 });
    expect((await sharp(Buffer.from(f.data)).metadata()).exif).toBeUndefined();
  });
  it('makes a photo JPEG', async () => {
    const webp = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#4189dd' } }).webp().toBuffer();
    expect((await processFigure(webp)).mime).toBe('image/jpeg');
  });
});

describe('featured figure in the front matter', () => {
  const file = `---\ntitle: A title here\nimage: figures/Assab Map.png\nimage_caption: The coast\nimage_credit: EEBC, 2002\n---\n\n${md}`;
  it('is read, and written back the same way', () => {
    const a = parseArticle(file, 'slug', new Date('2026-11-21'));
    expect(a).toMatchObject({ imageName: 'assab-map.png', imageCaption: 'The coast', imageCredit: 'EEBC, 2002' });
    expect(parseArticle(articleFile(a), 'x', new Date())).toEqual(a);
  });
});

describe('the published version', () => {
  const a = { title: 'T', dek: null, authors: [], date: new Date('2026-11-21'), lang: 'en', markdown: md, imageName: 'cover.png', imageCaption: null, imageCredit: null };
  it('lists the figures it shows', () => {
    expect(publishedFigureNames(snapshotOf(a))).toEqual(['cover.png', 'assab-1908.png', 'map.jpg']);
  });
  it('knows when the article has changed since', () => {
    const published = snapshotOf(a);
    expect(differsFromPublished({ ...a, published })).toBe(false);
    expect(differsFromPublished({ ...a, markdown: `${md}\n\nNew paragraph.`, published })).toBe(true);
    expect(differsFromPublished({ ...a, published: null })).toBe(false);
  });
});

describe('an article with figures, heard', () => {
  it('leaves the images out', () => {
    expect(articleSpeech('T', 'X', md)).toBe('# T.\nBy X.\n\nIntro.\n\nMore.');
  });
});
