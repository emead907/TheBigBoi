/**
 * Weekly report: Monday through Saturday, in the gym's time zone.
 * Pure functions, shared by the page, the drops upload and the tests.
 */
import { addDays, ymdInZone } from './dates';
import { parseDateLoose } from './parse';
import { regState } from './people';
import type { Trial } from './types';

/** The Monday of the week a day belongs to. Sunday counts with the week that just ended. */
export function weekStart(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(ymd, dow === 0 ? -6 : 1 - dow);
}
/** Saturday of the week that starts on `monday`. */
export const weekEnd = (monday: string) => addDays(monday, 5);
const inWeek = (ymd: string | null | undefined, monday: string) => !!ymd && ymd >= monday && ymd <= weekEnd(monday);

export type WeeklyTrial = Pick<Trial, 'id' | 'received_at' | 'first_day' | 'showed_up' | 'status' | 'closed_at'>;

export interface WeekNumbers {
  requests: number;
  scheduled: number;
  trials: number;
  showed: number;
  enrolled: number;
}

/**
 * - requests: new class requests that came in this week
 * - scheduled: requests that were given a first day this week (`scheduledIds`, from the activity log,
 *   plus this week's new requests that arrived with a first day already set)
 * - trials: first days that fall in this week; showed: how many of those came
 * - enrolled: requests marked Enrolled this week
 */
export function weekNumbers(trials: WeeklyTrial[], scheduledIds: Set<string>, monday: string, tz: string): WeekNumbers {
  const day = (iso: string | null) => (iso ? ymdInZone(new Date(iso), tz) : null);
  const newOnes = trials.filter((t) => inWeek(day(t.received_at), monday));
  const scheduled = new Set(scheduledIds);
  newOnes.filter((t) => t.first_day).forEach((t) => scheduled.add(t.id));
  const firstDays = trials.filter((t) => inWeek(t.first_day, monday));
  return {
    requests: newOnes.length,
    scheduled: scheduled.size,
    trials: firstDays.length,
    showed: firstDays.filter((t) => t.showed_up === true || t.status === 'enrolled').length,
    enrolled: trials.filter((t) => t.status === 'enrolled' && inWeek(day(t.closed_at), monday)).length,
  };
}

/** Activity lines that mean a first day was set (by staff, or by the SportsEngine email). */
export function setsFirstDay(detail: string | null): boolean {
  if (!detail) return false;
  return /(^|[;.,] )First day set to /.test(detail) || (/^Registered in SportsEngine:/.test(detail) && /, first day /.test(detail));
}

/* ───────── SportsEngine drops report ───────── */

const norm = (h: unknown) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const cell = (v: unknown) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
const NAME = ['member', 'participant', 'name', 'membername', 'participantname', 'athlete', 'athletename', 'student', 'studentname', 'swimmer', 'fullname'];
const FIRST = ['membfirstname', 'memberfirstname', 'participantfirstname', 'athletefirstname', 'firstname'];
const LAST = ['memblastname', 'memberlastname', 'participantlastname', 'athletelastname', 'lastname'];
const CLASS = ['registeredclass', 'class', 'classname', 'program', 'course'];
const isDropDate = (h: string) => /drop|withdr|cancel|enddate|unenroll|termin/.test(h);

export interface DropRow { name: string; className: string | null; date: string | null }
export interface ParsedDrops {
  /** Drops that fall in the week (or every row, when the report has no drop date column). */
  rows: DropRow[];
  /** Whether the report had drop dates, so rows outside the week were left out. */
  byDate: boolean;
  /** Rows in the file with a name, before keeping only this week. */
  total: number;
  warning: string | null;
  /** Students in an active class on `asOf`, when the report has start dates (the New Registrations report). */
  students: number | null;
}

/** "Last, First" → "First Last" */
const fullName = (s: string) => {
  const i = s.indexOf(',');
  return i < 0 ? s : `${s.slice(i + 1).trim()} ${s.slice(0, i).trim()}`.trim();
};

/**
 * Reads a SportsEngine / GoMotion report (CSV or Excel, already turned into rows), usually the
 * New Registrations report. Its "Start/Drop Date" cell reads "S: 08/01/2026 D: 12/24/2026"; the
 * drop date is the day the class ends for that child, often weeks ahead. Counts the drops ending
 * Monday through Saturday of the given week (or the Sunday after it), and the students in an active class on `asOf`.
 */
export function parseDropsReport(table: unknown[][], monday: string, asOf: string = weekEnd(monday)): ParsedDrops {
  const empty = (warning: string): ParsedDrops => ({ rows: [], byDate: false, total: 0, warning, students: null });
  const hi = table.slice(0, 15).findIndex((r) => r.some((c) => [...NAME, ...FIRST].includes(norm(c))));
  if (hi < 0) return empty('Could not find a name column (like Member or Participant). Is this the drops report?');
  const h = table[hi].map(norm);
  const find = (names: string[]) => h.findIndex((x) => names.includes(x));
  const nameAt = find(NAME), firstAt = find(FIRST), lastAt = find(LAST), classAt = find(CLASS);
  const startDropAt = h.indexOf('startdropdate');
  const dobAt = h.findIndex((x) => ['memberdob', 'dob', 'birthday', 'dateofbirth'].includes(x));
  const waitAt = h.indexOf('waitlist');
  const active = new Set<string>();
  const dateAt = startDropAt >= 0 ? startDropAt : h.findIndex(isDropDate);

  const all: DropRow[] = [];
  for (const r of table.slice(hi + 1)) {
    const name = nameAt >= 0 ? fullName(cell(r[nameAt])) : [cell(r[firstAt]), lastAt >= 0 ? cell(r[lastAt]) : ''].join(' ').trim();
    if (!name || /^total/i.test(name)) continue;
    const waitlisted = waitAt >= 0 && /^y/i.test(cell(r[waitAt]));
    let date: string | null = null;
    if (dateAt >= 0) {
      const raw = cell(r[dateAt]);
      date = parseDateLoose(startDropAt >= 0 ? (raw.match(/D:\s*([\d/-]+)/)?.[1] ?? '') : raw);
    }
    if (startDropAt >= 0) {
      const start = parseDateLoose(cell(r[startDropAt]).match(/S:\s*([\d/-]+)/)?.[1] ?? '');
      if (regState({ waitlisted, start_date: start, drop_date: date }, asOf) === 'active') {
        active.add(`${name.toLowerCase()}|${dobAt >= 0 ? cell(r[dobAt]) : ''}`);
      }
    }
    if (waitlisted) continue; // a waitlist spot ending isn't a drop
    all.push({ name, className: classAt >= 0 ? cell(r[classAt]) || null : null, date });
  }
  const students = startDropAt >= 0 ? active.size : null;
  if (!all.length && students == null) return empty('No people found in that file.');
  if (dateAt < 0) return { rows: all, byDate: false, total: all.length, warning: null, students };
  const dropped = all.filter((d) => d.date);
  // A drop dated Sunday counts with the week it ends, so none fall between weeks.
  const rows = dropped.filter((d) => d.date! >= monday && d.date! <= addDays(monday, 6));
  return { rows, byDate: true, total: dropped.length, warning: null, students };
}
