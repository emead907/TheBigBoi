import { describe, expect, it } from 'vitest';
import { reminderOrder } from '@/lib/reminder-channel';

const sms = { channel: 'sms' as const, id: 'sms' };
const email = { channel: 'email' as const, id: 'email' };
const family = (o: Partial<{ sms_opt_in: boolean; parent_phone: string | null; parent_email: string | null }> = {}) =>
  ({ sms_opt_in: true, parent_phone: '(208) 555-0123', parent_email: 'mom@example.com', ...o });
const ids = (list: { id: string }[]) => list.map((t) => t.id);

describe('reminderOrder', () => {
  it('texts families who agreed, with email as the backup', () => {
    expect(ids(reminderOrder([email, sms], family(), null))).toEqual(['sms', 'email']);
  });
  it('emails families who did not agree to texts', () => {
    expect(ids(reminderOrder([email, sms], family({ sms_opt_in: false }), null))).toEqual(['email']);
  });
  it('emails when there is no valid mobile number', () => {
    expect(ids(reminderOrder([email, sms], family({ parent_phone: '123' }), null))).toEqual(['email']);
  });
  it('emails when texting is not set up', () => {
    expect(ids(reminderOrder([email, sms], family(), 'Texting is not set up yet.'))).toEqual(['email']);
  });
  it('sends nothing when the only option is off or impossible', () => {
    expect(ids(reminderOrder([sms], family({ sms_opt_in: false }), null))).toEqual([]);
    expect(ids(reminderOrder([email], family({ parent_email: null }), null))).toEqual([]);
  });
});
