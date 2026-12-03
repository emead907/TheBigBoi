import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { formatDay } from '@/lib/dates';
import { safeEqual } from '@/lib/jackrabbit-sync';
import { firstClassDay, matchTrial, parseRegistrationEmail } from '@/lib/sportsengine';

/**
 * SportsEngine "new class registrations" emails (sent here by Zapier from the gym's inbox).
 * POST /api/sportsengine/<gym-slug> with header `x-intake-key: <key from Settings>` and JSON:
 * { body_plain, body_html, received_at } (the email's text, its HTML as a fallback, and when it arrived)
 * For each registration in the email, finds the open request for that child and marks it as in
 * SportsEngine. If the request has no first day yet, sets it to the next time the class meets
 * after the email arrived (the email's own "Start Date" is the class's, not the child's).
 * Never changes a first day staff already set, and never marks anyone Enrolled.
 */
export async function POST(request: NextRequest, { params }: { params: { gym: string } }) {
  const db = createAdminClient();
  const { data: gym } = await db.from('gyms').select('id, intake_key, timezone').eq('slug', params.gym).maybeSingle();
  const key = request.headers.get('x-intake-key') ?? request.nextUrl.searchParams.get('key') ?? '';
  if (!gym || !safeEqual(key, gym.intake_key)) return NextResponse.json({ error: 'Not authorized' }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = request.headers.get('content-type')?.includes('application/json')
      ? await request.json()
      : Object.fromEntries((await request.formData()).entries());
  } catch {
    return NextResponse.json({ error: 'Could not read the request body.' }, { status: 400 });
  }
  let regs = parseRegistrationEmail(String(body.body_plain ?? body.body ?? body.text ?? ''));
  if (!regs.length && body.body_html) regs = parseRegistrationEmail(String(body.body_html));
  if (!regs.length) return NextResponse.json({ ok: true, skipped: 'No class registrations found in this email.' });

  const received = new Date(String(body.received_at ?? ''));
  const receivedAt = Number.isNaN(received.getTime()) ? new Date() : received;
  const timeZone = gym.timezone || 'America/Boise';

  const { data: open, error: loadError } = await db.from('trials')
    .select('id, child_name, parent_name, class_name, first_day, first_day_time, in_sportsengine')
    .eq('gym_id', gym.id).eq('status', 'open').order('received_at', { ascending: false }).limit(1000);
  if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 });

  const results: Record<string, unknown>[] = [];
  for (const reg of regs) {
    const match = matchTrial(reg, open ?? []);
    if (!match) { results.push({ participant: reg.participant, skipped: 'No single open request matches this child.' }); continue; }

    const patch: Record<string, unknown> = { in_sportsengine: true };
    const firstDay = match.first_day ? null : firstClassDay(reg, receivedAt, timeZone);
    if (firstDay) {
      patch.first_day = firstDay;
      patch.reminder_sent_at = null;
      if (reg.time) patch.first_day_time = reg.time;
    }
    if (!match.class_name) patch.class_name = reg.className;

    const { error } = await db.from('trials').update(patch).eq('id', match.id);
    if (error) { results.push({ participant: reg.participant, error: error.message }); continue; }
    const day = firstDay
      ? `, first day ${formatDay(firstDay)}${reg.time ? ` at ${reg.time}` : ''}`
      : match.first_day ? ` (kept first day ${formatDay(match.first_day)})` : '';
    await db.from('activity').insert({
      gym_id: gym.id, trial_id: match.id, actor: 'SportsEngine', kind: 'update',
      detail: `Registered in SportsEngine: ${reg.className}${reg.dayTime ? ` (${reg.dayTime})` : ''}${day}`,
    });
    results.push({ participant: reg.participant, updated: match.id, first_day: firstDay ?? match.first_day });
  }
  return NextResponse.json({ ok: true, results });
}
