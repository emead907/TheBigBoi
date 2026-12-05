'use client';
import { useState, useTransition } from 'react';
import { readTableFile, TABLE_FILES } from '@/lib/read-table';
import { parseDropsReport, type ParsedDrops } from '@/lib/weekly';
import { saveWeeklyNumbers } from '@/app/[gym]/reports/weekly/actions';
import { Card } from './ui';

/** Upload the week's SportsEngine drops report, check the count, and save it with the enrolled count. */
export default function WeeklyNumbersForm({ slug, week, weekLabel, asOf, saved, enrolledFromPeople }: {
  slug: string; week: string; weekLabel: string; asOf: string;
  saved: { drops: number | null; drop_names: string[]; enrolled: number | null; file_name: string | null; updated_by: string | null } | null;
  enrolledFromPeople: number | null;
}) {
  const [file, setFile] = useState('');
  const [parsed, setParsed] = useState<ParsedDrops | null>(null);
  const [error, setError] = useState('');
  const [drops, setDrops] = useState(saved?.drops != null ? String(saved.drops) : '');
  const [enrolled, setEnrolled] = useState(saved?.enrolled != null ? String(saved.enrolled) : enrolledFromPeople != null ? String(enrolledFromPeople) : '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  async function read(f: File) {
    setError(''); setParsed(null); setMsg(null); setFile(f.name);
    try {
      const table = await readTableFile(f);
      const p = parseDropsReport(table, week, asOf);
      if (p.warning) { setError(p.warning); return; }
      setParsed(p);
      setDrops(String(p.rows.length));
      if (p.students != null) setEnrolled(String(p.students));
    } catch (e) { setError(`Could not read that file: ${e instanceof Error ? e.message : String(e)}`); }
  }

  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  const save = () => start(async () => {
    const res = await saveWeeklyNumbers(slug, week, {
      drops: num(drops), enrolled: num(enrolled),
      dropNames: parsed ? parsed.rows.map((r) => [r.name, r.className].filter(Boolean).join(' · ')) : saved?.drop_names ?? [],
      fileName: parsed ? file : saved?.file_name ?? null,
    });
    setMsg(res.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: res.error });
  });
  const names = parsed ? parsed.rows.map((r) => [r.name, r.className].filter(Boolean).join(' · ')) : saved?.drop_names ?? [];

  return (
    <Card eyebrow="SportsEngine" title={`Drops and enrolled students · ${weekLabel}`}>
      <label htmlFor="drops-file" className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#c7cfda] px-6 py-6 text-center hover:border-navy">
        <span className="font-semibold text-navy">{file || 'Upload this week’s SportsEngine New Registrations report'}</span>
        <span className="text-xs text-slate-brand">The .xls straight from SportsEngine works. The Hub counts drops ending Monday to Saturday of this week and the students in an active class. You can fix either number before saving.</span>
        <input id="drops-file" type="file" accept={TABLE_FILES} className="sr-only" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
      </label>
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {parsed && (
        <p className="mt-3 text-sm text-slate-brand">
          {parsed.byDate
            ? <><strong className="text-[#1b2433]">{parsed.rows.length}</strong> drop{parsed.rows.length === 1 ? '' : 's'} end this week ({parsed.total} drop{parsed.total === 1 ? '' : 's'} in the file in all).</>
            : <>This report has no drop date column, so every row counts: <strong className="text-[#1b2433]">{parsed.rows.length}</strong> drops.</>}
          {parsed.students != null && <> <strong className="text-[#1b2433]">{parsed.students}</strong> students in an active class.</>}
        </p>
      )}
      {names.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer font-semibold text-navy">Who dropped ({names.length})</summary>
          <ul className="mt-2 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-slate-brand">{names.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">Drops ending this week
          <input type="number" min={0} inputMode="numeric" value={drops} onChange={(e) => setDrops(e.target.value)} className="input mt-1 w-full" />
        </label>
        <label className="text-sm font-semibold">Students currently enrolled
          <input type="number" min={0} inputMode="numeric" value={enrolled} onChange={(e) => setEnrolled(e.target.value)} className="input mt-1 w-full" />
          {enrolledFromPeople != null && <span className="mt-1 block text-xs font-normal text-slate-brand">People shows {enrolledFromPeople} students in an active class.</span>}
        </label>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button className="btn-primary rounded-xl px-5 py-2.5" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save'}</button>
        {msg && <span className={`text-sm ${msg.ok ? 'text-stage-won' : 'text-red-700'}`}>{msg.text}</span>}
        {!msg && saved?.updated_by && <span className="text-xs text-slate-brand">Last saved by {saved.updated_by}{saved.file_name ? ` from ${saved.file_name}` : ''}</span>}
      </div>
    </Card>
  );
}
