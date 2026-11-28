import { startChat } from '@/app/(app)/chat/actions';
import { chatEnabled } from '@/lib/assistant/conversations';
import { AssistantMark } from '@/components/chat/assistant-mark';
import { SubmitButton } from '@/components/submit-button';

/**
 * "Ask the assistant" on a patient or a flag (erena "Ask Warsay", E191): a new chat that already
 * knows what it is about. Hidden while the assistant is turned off.
 */
export async function AskAssistant({ kind, id, label, className = 'btn' }: { kind: 'patient' | 'flag'; id: string; label: string; className?: string }) {
  if (!(await chatEnabled())) return null;
  return (
    <form action={startChat} className="contents">
      <input type="hidden" name="aboutKind" value={kind} />
      <input type="hidden" name="aboutId" value={id} />
      <input type="hidden" name="aboutLabel" value={label.slice(0, 200)} />
      <SubmitButton className={className} pendingText="Opening…" title="Ask the clinical assistant about this"><AssistantMark className="h-4 w-4" />Ask the assistant</SubmitButton>
    </form>
  );
}
