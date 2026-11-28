/**
 * A clinical note with its extracted facts highlighted where they were read (character spans), and
 * conflicts with the structured record marked. Hovering a highlight shows what was extracted.
 */
type Fact = { id: string; sourceSpanStart: number; sourceSpanEnd: number; factType: string; field: string; value: string; confidence: number; conflictStatus: string; conflictDetail: string | null; extractorModel: string };

export function NoteText({ text, facts }: { text: string; facts: Fact[] }) {
  // Non-overlapping spans, earliest first; conflicts win over plain facts at the same place.
  const spans = [...facts]
    .filter((f) => f.sourceSpanEnd > f.sourceSpanStart && f.sourceSpanEnd <= text.length)
    .sort((a, b) => a.sourceSpanStart - b.sourceSpanStart || (a.conflictStatus === 'CONFLICT' ? -1 : 1));
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const f of spans) {
    if (f.sourceSpanStart < at) continue;
    if (f.sourceSpanStart > at) out.push(text.slice(at, f.sourceSpanStart));
    const conflict = f.conflictStatus === 'CONFLICT';
    out.push(
      <mark key={f.id} title={`${f.factType.replace('_', ' ')} · ${f.field}: ${f.value} (${Math.round(f.confidence * 100)}%, ${f.extractorModel})${conflict ? `\n${f.conflictDetail}` : ''}`}
        className={conflict ? 'rounded-sm bg-red-500/15 px-0.5 text-inherit underline decoration-red-500 decoration-wavy underline-offset-2' : 'rounded-sm bg-primary/10 px-0.5 text-inherit underline decoration-primary/40 underline-offset-2'}>
        {text.slice(f.sourceSpanStart, f.sourceSpanEnd)}
      </mark>,
    );
    at = f.sourceSpanEnd;
  }
  if (at < text.length) out.push(text.slice(at));
  return <p className="text-sm leading-relaxed">{out}</p>;
}
