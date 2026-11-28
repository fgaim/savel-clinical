import { transientAudioRoute } from '@/lib/transient-audio';

/** A draft response read aloud (E186): any member reviewing drafts may hear one. Kept 48 hours. */
export const { GET, POST } = transientAudioRoute('drafts', async () => true);
