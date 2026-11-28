import { transientAudioRoute } from '@/lib/transient-audio';
import { canReadMessage } from '@/lib/warsay/conversations';

/** A Warsay answer read aloud (E191): whoever can read the chat. Kept 48 hours. */
export const { GET, POST } = transientAudioRoute('chat', canReadMessage);
