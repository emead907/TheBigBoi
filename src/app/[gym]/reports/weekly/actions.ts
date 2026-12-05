'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getGymContext } from '@/lib/gym';
import { weekStart } from '@/lib/weekly';

export type SaveResult = { ok: true } | { ok: false; error: string };

/** Saves the week's drops (from the uploaded SportsEngine report) and the enrolled-students count. */
export async function saveWeeklyNumbers(slug: string, week: string, input: {
  drops: number | null; dropNames: string[]; enrolled: number | null; fileName: string | null;
}): Promise<SaveResult> {
  const ctx = await getGymContext(slug);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || weekStart(week) !== week) return { ok: false, error: 'That week is not valid.' };
  const whole = (n: number | null) => (n == null || !Number.isFinite(n) ? null : Math.max(0, Math.round(n)));
  const { error } = await createClient().from('weekly_numbers').upsert({
    gym_id: ctx.gym.id, week_start: week,
    drops: whole(input.drops), drop_names: input.dropNames.slice(0, 500).map((n) => n.slice(0, 200)),
    enrolled: whole(input.enrolled), file_name: input.fileName?.slice(0, 200) ?? null,
    updated_by: ctx.actor, updated_at: new Date().toISOString(),
  }, { onConflict: 'gym_id,week_start' });
  if (error) {
    return { ok: false, error: /weekly_numbers/.test(error.message) ? 'The weekly report table is not set up yet. Run supabase/migrations/0014_weekly_report.sql in Supabase first.' : error.message };
  }
  revalidatePath(`/${slug}/reports/weekly`);
  return { ok: true };
}
