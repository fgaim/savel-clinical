import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/llm', () => ({ parseJson: vi.fn() }));
const { notActorReason, notNarrativeReason } = await import('@/lib/scan');

describe('scan rules', () => {
  it('flags names that are not actors', () => {
    expect(notActorReason('Eritrean scholar Dr. (name truncated in snippet)')).toMatch(/placeholder/);
    expect(notActorReason('https://globalpost.com/')).toMatch(/web address/);
    expect(notActorReason('Editor')).toMatch(/role/);
    expect(notActorReason('Ethiopia says it will not accept Eritrea blocking its access to the Red Sea, PM tells parliament')).toMatch(/sentence/);
  });
  it('leaves real actors alone', () => {
    for (const n of ['Reuters', 'africanews.com', 'Eritrea Ministry Of Information', '/u/MartinPlaut', 'الجزيرة نت', 'Jawar Mohammed', 'Roha @roha_tv']) expect(notActorReason(n)).toBeNull();
  });
  it('flags publications named as narratives', () => {
    for (const k of ['haddas-ertra-daily-edition', 'eritrea-profile-newspaper-issue', 'shabait-newspaper-edition', 'haddas-ertra-daily', 'horn-review-weekly-report']) expect(notNarrativeReason(k)).toBeTruthy();
  });
  it('leaves narratives alone', () => {
    for (const k of ['ethiopia-red-sea-access-rhetoric', 'assab-historical-claim', 'eebc-badme-ruling', 'daily-life-in-asmara', 'ethiopia-eritrea-war-claim']) expect(notNarrativeReason(k)).toBeNull();
  });
});
