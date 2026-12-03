/**
 * SportsEngine (GoMotion) "new class registrations" emails → the Gym Stars board.
 *
 * Zapier watches the inbox for these emails and posts the text to
 * /api/sportsengine/<gym-slug>. Each "Class Registration" block names the class,
 * the participant and the class's day and time. Its "Start Date" is when the
 * class itself began (often months ago), not the child's start, so the child's
 * first day is worked out instead: the next time the class meets after the
 * registration email arrived.
 */

export interface SeRegistration {
  className: string;
  participant: string;
  dayTime: string;
  /** Days of the week the class meets, 0 = Sunday. */
  days: number[];
  /** "12:30 PM", or null if the email had no time. */
  time: string | null;
  /** The class's own start date, "YYYY-MM-DD". */
  classStart: string | null;
  classEnd: string | null;
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const LABELS = ['participant', 'instructors', 'instructor', 'day & time', 'day and time', 'start date', 'end date', 'payment plan'];

/** Strips markdown links, mailto/maps links and extra spaces so labels and values are plain. */
function clean(line: string) {
  return line
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "August 11, 2025" → "2025-08-11" */
export function parseLongDate(v: string): string | null {
  const m = v.match(/([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mi = months.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mi >= 0) return `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  const n = v.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (n) return `${n[3]}-${n[1].padStart(2, '0')}-${n[2].padStart(2, '0')}`;
  return null;
}

/** "Monday & Wednesday at 4:30 PM" → days [1, 3], time "4:30 PM" */
export function parseDayTime(v: string): { days: number[]; time: string | null } {
  const lower = v.toLowerCase();
  const days = DAY_NAMES
    .map((d, i) => ({ i, at: lower.search(new RegExp(`\\b${d.slice(0, 3)}(${d.slice(3)}|s)?\\b`)) }))
    .filter((d) => d.at >= 0)
    .map((d) => d.i);
  const t = v.match(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?/i);
  const time = t ? `${Number(t[1])}:${t[2] ?? '00'} ${t[3].toUpperCase()}M` : null;
  return { days, time };
}

/** Reads every "Class Registration" block in the email text. */
export function parseRegistrationEmail(text: string): SeRegistration[] {
  // HTML emails: turn block tags into line breaks before stripping the rest.
  const plain = /<(br|p|div|td|tr|li|h\d)\b/i.test(text)
    ? text.replace(/\n/g, ' ').replace(/<(br|\/p|\/div|\/td|\/tr|\/li|\/h\d)\b[^>]*>/gi, '\n')
    : text;
  const lines = plain.replace(/\r/g, '').split('\n').map(clean);
  const out: SeRegistration[] = [];
  const starts = lines.flatMap((l, i) => (/^class registration$/i.test(l) ? [i] : []));
  starts.forEach((start, n) => {
    const block = lines.slice(start + 1, starts[n + 1] ?? lines.length).filter(Boolean);
    const isLabel = (l: string) => LABELS.some((lb) => l.toLowerCase().startsWith(lb + ':') || l.toLowerCase() === lb);
    const field = (label: string) => {
      const i = block.findIndex((l) => l.toLowerCase().startsWith(label + ':') || l.toLowerCase() === label);
      if (i < 0) return '';
      const inline = block[i].slice(label.length).replace(/^:/, '').trim();
      if (inline) return inline;
      const next = block[i + 1];
      return next && !isLabel(next) ? next : '';
    };
    const className = block[0] && !isLabel(block[0]) ? block[0] : '';
    const participant = field('participant');
    if (!className || !participant) return;
    const dayTime = field('day & time') || field('day and time');
    const { days, time } = parseDayTime(dayTime);
    out.push({
      className, participant, dayTime, days, time,
      classStart: parseLongDate(field('start date')), classEnd: parseLongDate(field('end date')),
    });
  });
  return out;
}

/** "12:30 PM" → minutes after midnight */
function minutesOf(time: string | null): number | null {
  const m = time?.match(/^(\d{1,2}):(\d{2}) ([AP])M$/);
  if (!m) return null;
  return (Number(m[1]) % 12 + (m[3] === 'P' ? 12 : 0)) * 60 + Number(m[2]);
}

/** Date and minutes-after-midnight of a moment in the gym's time zone. */
export function localNow(at: Date, timeZone: string): { ymd: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return { ymd: `${g('year')}-${g('month')}-${g('day')}`, minutes: Number(g('hour')) * 60 + Number(g('minute')) };
}

/**
 * The child's first day: the first time the class meets after the email arrived
 * (a class later that same day counts; one that already happened does not),
 * and not before the class itself starts. Null if the email had no class day.
 */
export function firstClassDay(reg: Pick<SeRegistration, 'days' | 'time' | 'classStart' | 'classEnd'>, receivedAt: Date, timeZone: string): string | null {
  if (!reg.days.length) return null;
  const now = localNow(receivedAt, timeZone);
  const classMin = minutesOf(reg.time);
  let from = now.ymd;
  let sameDayOk = classMin == null || classMin > now.minutes;
  if (reg.classStart && reg.classStart > from) { from = reg.classStart; sameDayOk = true; }
  const [y, m, d] = from.split('-').map(Number);
  for (let add = 0; add < 8; add++) {
    if (add === 0 && !sameDayOk) continue;
    const dt = new Date(Date.UTC(y, m - 1, d + add));
    if (reg.days.includes(dt.getUTCDay())) {
      const ymd = dt.toISOString().slice(0, 10);
      return reg.classEnd && ymd > reg.classEnd ? null : ymd;
    }
  }
  return null;
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** "Shining Stars (Girls Beginner)" → "shining stars" */
const baseClass = (c: string | null | undefined) => norm((c ?? '').replace(/\s*\([^)]*\)\s*$/, ''));
const lastWord = (s: string) => s.split(' ').pop() ?? '';

export interface OpenTrial { id: string; child_name: string | null; parent_name: string | null; class_name: string | null; first_day: string | null }

/**
 * Picks the open request this registration belongs to, or none when it isn't clear.
 * Full name first; then first name plus the family's last name; then first name plus the class.
 */
export function matchTrial<T extends OpenTrial>(reg: Pick<SeRegistration, 'participant' | 'className'>, trials: T[]): T | undefined {
  const full = norm(reg.participant);
  const first = full.split(' ')[0];
  const last = full.includes(' ') ? lastWord(full) : '';
  const one = (list: T[]) => (list.length === 1 ? list[0] : undefined);

  const exact = trials.filter((t) => norm(t.child_name) === full);
  if (exact.length) return one(exact);
  const sameFirst = trials.filter((t) => norm(t.child_name).split(' ')[0] === first);
  if (!sameFirst.length) return undefined;
  if (last) {
    const family = sameFirst.filter((t) => {
      const child = norm(t.child_name);
      return (child.includes(' ') && lastWord(child) === last) || lastWord(norm(t.parent_name)) === last;
    });
    if (family.length) return one(family);
  }
  const cls = baseClass(reg.className);
  const sameClass = sameFirst.filter((t) => cls && baseClass(t.class_name) === cls);
  if (sameClass.length) return one(sameClass);
  return undefined;
}
