import { startChat } from '@/app/(app)/chat/actions';
import { chatEnabled } from '@/lib/warsay/conversations';
import { WarsayMark } from '@/components/chat/warsay-mark';
import { SubmitButton } from '@/components/submit-button';

/**
 * "Ask Warsay" on a post, narrative, actor or brief (E191): a new chat that already knows what it is
 * about, so the member never has to add context by hand. Hidden while Chat is turned off.
 */
export async function AskWarsay({ kind, id, label, className = 'btn' }: { kind: 'item' | 'narrative' | 'actor' | 'brief'; id: string; label: string; className?: string }) {
  if (!(await chatEnabled())) return null;
  return (
    <form action={startChat} className="contents">
      <input type="hidden" name="aboutKind" value={kind} />
      <input type="hidden" name="aboutId" value={id} />
      <input type="hidden" name="aboutLabel" value={label.slice(0, 200)} />
      <SubmitButton className={className} pendingText="Opening…" title="Start a chat with Warsay about this"><WarsayMark className="h-4 w-4" />Ask Warsay</SubmitButton>
    </form>
  );
}
