'use client';
import { useState, useTransition } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { parseCsv, parseDropsReport, type ParsedDrops } from '@/lib/weekly';
import { saveWeeklyNumbers } from '@/app/[gym]/reports/weekly/actions';
import { Card } from './ui';

/** Upload the week's SportsEngine drops report, check the count, and save it with the enrolled count. */
export default function WeeklyNumbersForm({ slug, week, weekLabel, saved, enrolledFromPeople }: {
  slug: string; week: string; weekLabel: string;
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
      let table: unknown[][];
      if (/\.csv$/i.test(f.name)) table = parseCsv(await f.text());
      else if (/\.xlsx$/i.test(f.name)) {
        const sheets = await (readXlsxFile as unknown as (f: File) => Promise<{ data: unknown[][] }[] | unknown[][]>)(f);
        table = Array.isArray(sheets) && sheets.length && !Array.isArray(sheets[0]) ? (sheets as { data: unknown[][] }[])[0].data : (sheets as unknown[][]);
      } else { setError('Choose an .xlsx or .csv file. If SportsEngine gives you an .xls, open it in Excel, Numbers or Google Sheets and save it as .xlsx first.'); return; }
      const p = parseDropsReport(table, week);
      if (!p.total) { setError(p.warning ?? 'No drops found in that file.'); return; }
      setParsed(p);
      setDrops(String(p.rows.length));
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
        <span className="font-semibold text-navy">{file || 'Upload this week’s SportsEngine drops report (.xlsx or .csv)'}</span>
        <span className="text-xs text-slate-brand">The Hub counts the drops dated Monday to Saturday of this week. You can fix the number before saving.</span>
        <input id="drops-file" type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
      </label>
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {parsed && (
        <p className="mt-3 text-sm text-slate-brand">
          {parsed.byDate
            ? <>Found <strong className="text-[#1b2433]">{parsed.rows.length}</strong> drops this week ({parsed.total} in the file).</>
            : <>This report has no drop date column, so every row counts: <strong className="text-[#1b2433]">{parsed.rows.length}</strong> drops.</>}
          {parsed.warning && <span className="mt-1 block text-[#8a5300]">{parsed.warning}</span>}
        </p>
      )}
      {names.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer font-semibold text-navy">Who dropped ({names.length})</summary>
          <ul className="mt-2 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-slate-brand">{names.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">Drops this week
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
