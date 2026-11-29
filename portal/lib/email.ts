/**
 * Email via Resend. With no API key configured, messages are logged and not sent, so local
 * development never emails anyone by accident.
 */
import { Resend } from 'resend';
import { marked } from 'marked';
import { config } from '@/lib/config';
import { getSetting } from '@/lib/settings';
import { createLogger } from '@/lib/logger';

const log = createLogger('email');

/** The configured sender ("Name <address>"); a bare address is shown as Savel Clinical. The address must be on a domain verified in Resend. */
async function sender(): Promise<string> {
  const from = (await getSetting<string>('email.from')).trim();
  return /<[^>]+>/.test(from) ? from : `Savel Clinical <${from}>`;
}

export async function sendEmail(to: string | string[], subject: string, markdown: string, opts: { headers?: Record<string, string> } = {}): Promise<{ sent: boolean; error?: string }> {
  const key = config.email.resendApiKey();
  const recipients = Array.isArray(to) ? to : [to];
  if (!key) {
    log.info({ to: recipients, subject }, 'email disabled (no CLINICAL_RESEND_API_KEY); not sent');
    return { sent: false, error: 'email disabled' };
  }
  const html = `<div style="font-family:system-ui,sans-serif;max-width:680px;line-height:1.5">${await marked.parse(markdown)}</div>`;
  try {
    const { error } = await new Resend(key).emails.send({ from: await sender(), to: recipients, subject, html, text: markdown, headers: opts.headers });
    if (error) throw new Error(error.message);
    log.info({ to: recipients.length, subject }, 'email sent');
    return { sent: true };
  } catch (e) {
    log.warn({ err: (e as Error).message, subject }, 'email failed');
    return { sent: false, error: (e as Error).message };
  }
}
