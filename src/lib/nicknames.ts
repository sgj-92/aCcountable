/**
 * Your own names for the people you're connected with ("Jermaine" instead of their email),
 * saved to your account and private to you. Loaded once per app session; applied wherever
 * the app shows someone's name.
 */
import { useEffect, useState } from 'react';

import { supabase } from './supabase';

let names = new Map<string, string>();
let loaded: Promise<Map<string, string>> | null = null;
const listeners = new Set<() => void>();

/** Everyone you've named, by their user id (loaded once; `refresh` to load again). */
export function loadNicknames(refresh = false): Promise<Map<string, string>> {
  if (refresh || !loaded) {
    loaded = Promise.resolve(supabase.from('nicknames').select('person_id,name'))
      .then((r) => {
        if (r.error) return names;
        names = new Map(((r.data ?? []) as { person_id: string; name: string }[]).map((n) => [n.person_id, n.name]));
        listeners.forEach((l) => l());
        return names;
      })
      .catch(() => names);
  }
  return loaded;
}

/** Your name for someone, if you've given them one. */
export const nicknameOf = (id: string | null | undefined) => (id ? names.get(id) : undefined);

/** Someone with your name for them in place of theirs (when you've named them). */
export function withNickname<T extends { id: string; name: string | null }>(p: T): T {
  const n = names.get(p.id);
  return n ? { ...p, name: n } : p;
}

/** Names (or renames, or with an empty name goes back to theirs) someone, for you only. */
export async function setNickname(me: string, personId: string, name: string): Promise<void> {
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40);
  const r = clean
    ? await supabase.from('nicknames').upsert({ owner_id: me, person_id: personId, name: clean, updated_at: new Date().toISOString() })
    : await supabase.from('nicknames').delete().eq('owner_id', me).eq('person_id', personId);
  if (r.error) throw new Error(r.error.message);
  if (clean) names.set(personId, clean);
  else names.delete(personId);
  names = new Map(names);
  loaded = Promise.resolve(names);
  listeners.forEach((l) => l());
}

/** Re-renders when names change (after loading or renaming); returns the lookup. */
export function useNicknames(): (id: string | null | undefined) => string | undefined {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const l = () => setVersion((v) => v + 1);
    listeners.add(l);
    loadNicknames();
    return () => {
      listeners.delete(l);
    };
  }, []);
  return nicknameOf;
}

