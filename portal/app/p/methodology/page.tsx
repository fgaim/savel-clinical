import { Markdown } from '@/components/markdown';
import { requirePublicSite } from '@/lib/public-site';

const TEXT = `# Methodology

**erena.fyi is an Eritrea-first platform.** It defends the Eritrean nation, its sovereignty and its people against misinformation and abuse. "Eritrea" means the nation and its people.

## How a fact-check is made

1. **Monitoring.** We collect public content about Eritrea from news sites, search, Reddit, YouTube, Telegram channels and Wikipedia, in Tigrinya, Amharic, Arabic and English. Analysts also capture posts from platforms we cannot collect automatically.
2. **Triage.** An AI model labels each item: does it target Eritrea, is it abusive, is its central claim supported by the record? Code, not the model, decides what happens next. Legitimate criticism is never treated as misinformation.
3. **Evidence.** Rebuttals may only cite passages from our knowledge base: treaties, UN resolutions, the Eritrea-Ethiopia Boundary Commission decision, the Claims Commission awards, and other documented sources. A second pass checks every factual sentence against its cited passage.
4. **People decide.** Every verdict, draft and publication is reviewed by a person. Publishing needs two people: whoever approved a draft cannot publish it.
5. **Corrections.** If we get something wrong we correct it publicly, with the date, on the fact-check and on the [corrections page](/p/corrections).

## Verdicts

- **False**: a central claim is contradicted by the record.
- **Misleading**: true facts arranged to give a false impression.
- **True**: the central claims are supported by the record.
- **Unproven**: the evidence does not settle it either way.

## What we do not do

We do not publish private information about anyone, we do not try to unmask anonymous accounts, and we do not post automatically. Identities are only those people state publicly about themselves.`;

export default async function Methodology() {
  await requirePublicSite();
  return <Markdown>{TEXT}</Markdown>;
}
