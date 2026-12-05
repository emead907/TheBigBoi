import { describe, expect, it } from 'vitest';
import { parseDropsReport, setsFirstDay, weekNumbers, weekStart, type WeeklyTrial } from '@/lib/weekly';

const TZ = 'America/Boise';
const MON = '2026-11-30'; // week of Mon Nov 30 – Sat Dec 5

describe('weekStart', () => {
  it('finds the Monday, and puts Sunday with the week that just ended', () => {
    expect(weekStart('2026-11-30')).toBe(MON);
    expect(weekStart('2026-12-05')).toBe(MON);
    expect(weekStart('2026-12-06')).toBe(MON);
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
  });
});

const t = (o: Partial<WeeklyTrial>): WeeklyTrial => ({
  id: Math.random().toString(36), received_at: '2026-10-01T18:00:00Z', first_day: null, showed_up: null, status: 'open', closed_at: null, ...o,
});

describe('weekNumbers', () => {
  it('counts each number for Monday through Saturday', () => {
    const trials = [
      t({ id: 'a', received_at: '2026-12-01T17:00:00Z' }),                         // new request
      t({ id: 'b', received_at: '2026-12-02T17:00:00Z', first_day: '2026-12-09' }), // new, arrived with a first day
      t({ id: 'c', received_at: '2026-12-07T05:00:00Z' }),                         // Sun Dec 6 in Boise: not counted
      t({ id: 'd', first_day: '2026-12-03', showed_up: true }),
      t({ id: 'e', first_day: '2026-12-04', showed_up: false }),
      t({ id: 'f', first_day: '2026-12-05', status: 'enrolled', closed_at: '2026-12-05T20:00:00Z' }),
      t({ id: 'g', first_day: '2026-12-06' }),                                     // Sunday: not this week's trial
      t({ id: 'h', status: 'enrolled', closed_at: '2026-11-29T20:00:00Z' }),       // enrolled last week
    ];
    expect(weekNumbers(trials, new Set(['d', 'e', 'b']), MON, TZ)).toEqual({
      requests: 2, scheduled: 3, trials: 3, showed: 2, enrolled: 1,
    });
  });
});

describe('setsFirstDay', () => {
  it('spots first days set by staff or by the SportsEngine email', () => {
    expect(setsFirstDay('First day set to Wed, Dec 2')).toBe(true);
    expect(setsFirstDay('Registered in SportsEngine: Ninja 1 (Monday at 4:30 PM), first day Mon, Dec 7 at 4:30 PM')).toBe(true);
    expect(setsFirstDay('Registered in SportsEngine: Ninja 1 (kept first day Mon, Dec 7)')).toBe(false);
    expect(setsFirstDay('First day cleared')).toBe(false);
  });
});

describe('parseDropsReport', () => {
  it('counts drops dated this week from a GoMotion-style Start/Drop Date column', () => {
    const table = [
      ['Drops report'],
      ['Member', 'Registered Class', 'Start/Drop Date'],
      ['Smith, Ava', 'Shining Stars', 'S: 9/1/2026 D: 12/2/2026'],
      ['Jones, Max', 'Ninja 1', 'S: 9/1/2026 D: 11/20/2026'],
      ['Lee, Mia', 'Twinkling', 'S: 9/1/2026 D: 12/5/2026'],
      ['Ray, Zoe', 'Twinkling', 'S: 9/1/2026\nD: 12/6/2026'],
      ['Kim, Leo', 'Twinkling', 'S: 9/1/2026 D: 12/7/2026'],
    ];
    const r = parseDropsReport(table, MON);
    expect(r.byDate).toBe(true);
    expect(r.total).toBe(5);
    expect(r.rows.map((x) => x.name)).toEqual(['Ava Smith', 'Mia Lee', 'Zoe Ray']); // Sunday counts with the week it ends
    expect(r.students).toBe(2); // Zoe and Leo are still in class on Saturday
    expect(r.rows[0].className).toBe('Shining Stars');
  });
  it('reads a separate drop date column and first/last names', () => {
    const r = parseDropsReport([
      ['First Name', 'Last Name', 'Class', 'Drop Date'],
      ['Ava', 'Smith', 'Shining Stars', new Date('2026-12-01T00:00:00Z')],
      ['Max', 'Jones', 'Ninja 1', '12/12/2026'],
    ], MON);
    expect(r.rows.map((x) => x.name)).toEqual(['Ava Smith']);
  });
  it('counts every row when the report has no drop dates', () => {
    const r = parseDropsReport([['Participant', 'Class'], ['Ava Smith', 'Stars'], ['Max Jones', 'Ninja'], ['', ''], ['Total', '2']], MON);
    expect(r.byDate).toBe(false);
    expect(r.rows).toHaveLength(2);
  });
  it('counts students in an active class, once each, leaving out waitlists and upcoming starts', () => {
    const r = parseDropsReport([
      ['Member', 'Member DOB', 'Registered Class', 'Waitlist', 'Start/Drop Date'],
      ['Smith, Ava', '01/01/2018', 'Stars', 'No', 'S: 09/01/2026'],
      ['Smith, Ava', '01/01/2018', 'Tumbling', 'No', 'S: 09/01/2026'],
      ['Jones, Max', '02/02/2017', 'Ninja', 'Yes', 'S: 09/01/2026 D: 12/02/2026'],
      ['Lee, Mia', '03/03/2019', 'Stars', 'No', 'S: 12/10/2026'],
    ], MON, '2026-12-05');
    expect(r.students).toBe(1);
    expect(r.rows).toEqual([]); // a waitlist spot ending isn't a drop
  });
  it('explains when it is not the right file', () => {
    expect(parseDropsReport([['Foo', 'Bar'], ['1', '2']], MON).warning).toMatch(/name column/);
  });
});
