import { describe, expect, it } from 'vitest';
import { firstClassDay, matchTrial, parseDayTime, parseRegistrationEmail } from '@/lib/sportsengine';

const email = `Hi Gym Stars Idaho Info,

There are new class registrations for your organization:

Class Registration
Shooting Stars
Gym Stars Gymnastics
[11915 West Executive Drive Unit 101, Boise, Idaho 83713](https://www.google.com/maps/search/11915)
Participant:
Ruby Reed
Instructors:
Adam Santiago
Day & Time:
Friday at 12:30 PM
Start Date:
August 11, 2025
End Date:
May 31, 2027
Payment Plan:
2026 - 60 Minutes (6 Month)

Class Registration
Shining Stars
Gym Stars Gymnastics
Participant: Mia Wills
Instructors: Adam Santiago
Day & Time: Monday & Wednesday at 4:30 PM
Start Date: January 5, 2027
End Date: May 31, 2027

[Click here](https://www.gomotionapp.com/x) to login and view the New Registrations report.`;

const TZ = 'America/Boise';

describe('parseRegistrationEmail', () => {
  it('reads every registration, with labels on their own line or inline', () => {
    const regs = parseRegistrationEmail(email);
    expect(regs).toHaveLength(2);
    expect(regs[0]).toMatchObject({
      className: 'Shooting Stars', participant: 'Ruby Reed', dayTime: 'Friday at 12:30 PM',
      days: [5], time: '12:30 PM', classStart: '2025-08-11', classEnd: '2027-05-31',
    });
    expect(regs[1]).toMatchObject({ className: 'Shining Stars', participant: 'Mia Wills', days: [1, 3], time: '4:30 PM', classStart: '2027-01-05' });
  });
  it('reads the HTML version of the email', () => {
    const html = `<table><tr><td><b>Class Registration</b></td></tr><tr><td>Shooting Stars</td></tr>
      <tr><td>Participant:</td></tr><tr><td>Ruby Reed</td></tr><tr><td>Day &amp; Time:</td></tr>
      <tr><td>Friday at 12:30 PM</td></tr><tr><td>Start Date:</td></tr><tr><td>August 11, 2025</td></tr></table>`;
    expect(parseRegistrationEmail(html)[0]).toMatchObject({ className: 'Shooting Stars', participant: 'Ruby Reed', days: [5], time: '12:30 PM' });
  });
  it('finds nothing in other emails', () => {
    expect(parseRegistrationEmail('Hello there')).toEqual([]);
  });
  it('reads short day names', () => {
    expect(parseDayTime('Tue/Thu at 9am')).toEqual({ days: [2, 4], time: '9:00 AM' });
  });
});

describe('firstClassDay', () => {
  const [ruby, mia] = parseRegistrationEmail(email);
  it("uses the next class meeting, not the class's own start date", () => {
    // Thursday Dec 3, 2026, 10:00 AM in Boise → Friday Dec 4
    expect(firstClassDay(ruby, new Date('2026-12-03T17:00:00Z'), TZ)).toBe('2026-12-04');
  });
  it('counts a class later the same day, but not one already over', () => {
    // Friday Dec 4, 9:00 AM Boise → same day
    expect(firstClassDay(ruby, new Date('2026-12-04T16:00:00Z'), TZ)).toBe('2026-12-04');
    // Friday Dec 4, 3:00 PM Boise → next Friday
    expect(firstClassDay(ruby, new Date('2026-12-04T22:00:00Z'), TZ)).toBe('2026-12-11');
  });
  it('waits for a class that has not started yet', () => {
    // Class starts Tue Jan 5, 2027, meets Mon & Wed → Wed Jan 6
    expect(firstClassDay(mia, new Date('2026-12-03T17:00:00Z'), TZ)).toBe('2027-01-06');
  });
});

describe('matchTrial', () => {
  const t = (id: string, child_name: string, parent_name: string | null = null, class_name: string | null = null) =>
    ({ id, child_name, parent_name, class_name, first_day: null });
  const reg = { participant: 'Ruby Reed', className: 'Shooting Stars' };
  it('matches the full name', () => {
    expect(matchTrial(reg, [t('a', 'Ruby Smith'), t('b', 'ruby reed')])?.id).toBe('b');
  });
  it("matches a first name with the parent's last name", () => {
    expect(matchTrial(reg, [t('a', 'Ruby', 'Jo Smith'), t('b', 'Ruby', 'Kate Reed')])?.id).toBe('b');
  });
  it('matches a first name with the class when the last name is unknown', () => {
    expect(matchTrial(reg, [t('a', 'Ruby', null, 'Tiny Stars'), t('b', 'Ruby', null, 'Shooting Stars (Ages 3-4)')])?.id).toBe('b');
  });
  it('skips when it is not clear', () => {
    expect(matchTrial(reg, [t('a', 'Ruby', null, 'Shooting Stars'), t('b', 'Ruby', null, 'Shooting Stars')])).toBeUndefined();
    expect(matchTrial(reg, [t('a', 'Mia Reed')])).toBeUndefined();
  });
});
