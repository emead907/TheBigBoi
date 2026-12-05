import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getGymContext } from '@/lib/gym';
import { addDays, formatDay, ymdInZone } from '@/lib/dates';
import { regState } from '@/lib/people';
import { setsFirstDay, weekEnd, weekNumbers, weekStart, type WeeklyTrial } from '@/lib/weekly';
import { Card, PageHeader } from '@/components/ui';
import { ArrowLeft, ChevronRight } from '@/components/icons';
import WeeklyNumbersForm from '@/components/WeeklyNumbersForm';

export const dynamic = 'force-dynamic';

const WEEKS = 8;

export default async function WeeklyReportPage({ params, searchParams }: { params: { gym: string }; searchParams: { week?: string } }) {
  const ctx = await getGymContext(params.gym);
  const tz = ctx.gym.timezone;
  const thisWeek = weekStart(ctx.today);
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week ?? '') ? weekStart(searchParams.week!) : thisWeek;
  const week = asked > thisWeek ? thisWeek : asked;
  const weeks = Array.from({ length: WEEKS }, (_, i) => addDays(week, -7 * i)); // newest first
  const from = weeks[WEEKS - 1];
  const fromIso = new Date(Date.parse(`${addDays(from, -1)}T00:00:00Z`)).toISOString();

  const db = createClient();
  const [{ data: trialData }, { data: activityData }, { data: savedData, error: savedError }] = await Promise.all([
    db.from('trials').select('id, received_at, first_day, showed_up, status, closed_at').eq('gym_id', ctx.gym.id)
      .or(`received_at.gte.${fromIso},first_day.gte.${from},closed_at.gte.${fromIso}`).limit(20000),
    db.from('activity').select('trial_id, detail, created_at').eq('gym_id', ctx.gym.id).gte('created_at', fromIso)
      .or('detail.ilike.%First day set to%,detail.ilike.Registered in SportsEngine:%first day%').limit(20000),
    db.from('weekly_numbers').select('*').eq('gym_id', ctx.gym.id).gte('week_start', from),
  ]);
  const trials = (trialData ?? []) as WeeklyTrial[];
  const firstDaySets = (activityData ?? []).filter((a) => setsFirstDay(a.detail));
  const saved = new Map((savedData ?? []).map((s) => [s.week_start as string, s]));

  // Students in an active class right now, from People (the GoMotion registrations import).
  const active = new Set<string>();
  let anyRegs = false;
  for (let start = 0; start < 40000; start += 1000) {
    const { data } = await db.from('registrations').select('member_id, member_name, waitlisted, start_date, drop_date')
      .eq('gym_id', ctx.gym.id).range(start, start + 999);
    (data ?? []).forEach((r) => { anyRegs = true; if (regState(r, ctx.today) === 'active') active.add(r.member_id ?? r.member_name.toLowerCase()); });
    if (!data || data.length < 1000) break;
  }
  const enrolledFromPeople = anyRegs ? active.size : null;

  const rows = weeks.map((w) => {
    const ids = new Set(firstDaySets.filter((a) => {
      const d = ymdInZone(new Date(a.created_at), tz);
      return d >= w && d <= weekEnd(w);
    }).map((a) => a.trial_id as string));
    const s = saved.get(w);
    return { week: w, ...weekNumbers(trials, ids, w, tz), drops: (s?.drops ?? null) as number | null, enrolledStudents: (s?.enrolled ?? null) as number | null };
  });
  const cur = rows[0];
  const curSaved = saved.get(week);
  const label = (w: string) => `${formatDay(w)} – ${formatDay(weekEnd(w))}`;
  const dash = (n: number | null) => (n == null ? '—' : String(n));
  const showedPct = cur.trials ? ` (${Math.round((cur.showed / cur.trials) * 100)}%)` : '';

  const tiles = [
    { label: 'New class requests', value: String(cur.requests), note: 'Came in this week' },
    { label: 'Trials scheduled', value: String(cur.scheduled), note: 'Given a first day this week' },
    { label: 'Trials this week', value: String(cur.trials), note: 'First days Mon–Sat' },
    { label: 'Showed', value: String(cur.showed), note: `Of this week's trials${showedPct}` },
    { label: 'Enrolled', value: String(cur.enrolled), note: 'Marked enrolled this week' },
    { label: 'Drops', value: dash(cur.drops), note: cur.drops == null ? 'Upload the SportsEngine report below' : 'Ending this week, from SportsEngine' },
    { label: 'Students enrolled', value: dash(cur.enrolledStudents ?? (week === thisWeek ? enrolledFromPeople : null)), note: cur.enrolledStudents != null ? 'Saved for this week' : week === thisWeek && enrolledFromPeople != null ? 'From People (not saved yet)' : 'Not saved for this week' },
  ];
  const href = (w: string) => `/${ctx.gym.slug}/reports/weekly?week=${w}`;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Reports" title="Weekly report" subtitle="Monday through Saturday."
        right={
          <div className="flex flex-wrap items-center gap-3">
            <Link href={`/${ctx.gym.slug}/reports`} className="text-sm font-semibold text-navy hover:underline">All reports</Link>
            <nav className="flex items-center rounded-xl border border-[#e3e7ee] bg-white p-1" aria-label="Week">
              <Link href={href(addDays(week, -7))} className="grid h-8 w-8 place-items-center rounded-lg text-navy hover:bg-navy-50" aria-label="Previous week"><ArrowLeft className="h-4 w-4" /></Link>
              <span className="px-3 text-xs font-semibold tabular-nums">{label(week)}</span>
              {week < thisWeek
                ? <Link href={href(addDays(week, 7))} className="grid h-8 w-8 place-items-center rounded-lg text-navy hover:bg-navy-50" aria-label="Next week"><ChevronRight className="h-4 w-4" /></Link>
                : <span className="h-8 w-8" />}
            </nav>
          </div>
        } />

      {savedError && /weekly_numbers/.test(savedError.message) && (
        <p className="rounded-xl bg-[#fff4e0] px-4 py-3 text-sm text-[#8a5300]">Drops can&apos;t be saved yet: run <code>supabase/migrations/0014_weekly_report.sql</code> in the Supabase SQL Editor once.</p>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7">
        {tiles.map((t) => (
          <div key={t.label} className="card p-4">
            <div className="text-sm font-semibold text-slate-brand">{t.label}</div>
            <div className="mt-2 font-display text-5xl leading-none tabular-nums text-navy">{t.value}</div>
            <div className="mt-2 text-xs text-slate-brand">{t.note}</div>
          </div>
        ))}
      </div>

      <WeeklyNumbersForm key={week} slug={ctx.gym.slug} week={week} weekLabel={label(week)} asOf={week === thisWeek ? ctx.today : weekEnd(week)}
        saved={curSaved ? { drops: curSaved.drops, drop_names: curSaved.drop_names ?? [], enrolled: curSaved.enrolled, file_name: curSaved.file_name, updated_by: curSaved.updated_by } : null}
        enrolledFromPeople={week === thisWeek ? enrolledFromPeople : null} />

      <Card eyebrow="Trend" title={`Last ${WEEKS} weeks`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-[11px] font-bold uppercase tracking-[0.1em] text-slate-brand">
              <tr>
                <th className="py-2">Week</th><th className="py-2 text-right">Requests</th><th className="py-2 text-right">Scheduled</th>
                <th className="py-2 text-right">Trials</th><th className="py-2 text-right">Showed</th><th className="py-2 text-right">Enrolled</th>
                <th className="py-2 text-right">Drops</th><th className="py-2 text-right">Students</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf0f4]">
              {rows.map((r) => (
                <tr key={r.week} className={r.week === week ? 'font-semibold' : ''}>
                  <td className="py-2.5 pr-3"><Link href={href(r.week)} className="hover:underline">{label(r.week)}</Link></td>
                  <td className="py-2.5 text-right">{r.requests}</td><td className="py-2.5 text-right">{r.scheduled}</td>
                  <td className="py-2.5 text-right">{r.trials}</td><td className="py-2.5 text-right">{r.showed}</td>
                  <td className="py-2.5 text-right">{r.enrolled}</td><td className="py-2.5 text-right">{dash(r.drops)}</td>
                  <td className="py-2.5 text-right">{dash(r.enrolledStudents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
