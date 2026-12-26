/** Day notes: your own jottings for a day, seen by nobody else (migration 20261230000000). */
import { supabase } from './supabase';

export async function getDayNote(date: string): Promise<string> {
  const r = await supabase.from('private_notes').select('body').eq('date', date).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data ? String(r.data.body) : '';
}

/** Saves a day's note (an empty one removes it). */
export async function saveDayNote(userId: string, date: string, body: string): Promise<void> {
  const text = body.trim() ? body.slice(0, 5000) : '';
  const r = text
    ? await supabase
        .from('private_notes')
        .upsert({ user_id: userId, date, body: text, updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' })
    : await supabase.from('private_notes').delete().eq('user_id', userId).eq('date', date);
  if (r.error) throw new Error(r.error.message);
}
