import { toE164 } from './parse';
import type { Channel, Template, Trial } from './types';

/**
 * Which day-before reminder a family gets: one message, not both.
 * A text when the family agreed to texts, has a mobile number, and texting is set up;
 * otherwise an email. If the text fails to send, the email is the backup.
 * `templates` are the reminder templates with "Send automatically" on;
 * `smsBlocked` is why texting can't go out for this gym right now (null when it can).
 */
export function reminderOrder<T extends Pick<Template, 'channel'>>(
  templates: T[], trial: Pick<Trial, 'sms_opt_in' | 'parent_phone' | 'parent_email'>, smsBlocked: string | null,
): T[] {
  const pick = (c: Channel) => templates.find((t) => t.channel === c);
  const sms = pick('sms');
  const email = trial.parent_email ? pick('email') : undefined;
  const canText = !!sms && !smsBlocked && trial.sms_opt_in && !!toE164(trial.parent_phone);
  return (canText ? [sms, email] : [email]).filter((t): t is T => !!t);
}
