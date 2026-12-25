import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { reloadAppAsync } from 'expo';
import { Platform } from 'react-native';

import { AUTH_STORAGE_KEY, supabase } from './supabase';

/**
 * Accounts signed in on this phone, so you can switch between them (your own and a coach or test
 * account, say) without typing the password each time. Each keeps its latest sign-in, which is
 * updated whenever it's refreshed; only one account is signed in at a time.
 */
export interface SavedAccount {
  id: string;
  email: string | null;
  accessToken: string;
  refreshToken: string;
}

const KEY = 'saved-accounts';

async function readAll(): Promise<SavedAccount[]> {
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  try {
    const list = raw ? (JSON.parse(raw) as SavedAccount[]) : [];
    return Array.isArray(list) ? list.filter((a) => a && a.id && a.refreshToken) : [];
  } catch {
    return [];
  }
}

const writeAll = (list: SavedAccount[]) => AsyncStorage.setItem(KEY, JSON.stringify(list)).catch(() => {});

// One change at a time, so a token refresh and a switch can't overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
function update<T>(fn: (list: SavedAccount[]) => { list: SavedAccount[]; out: T }): Promise<T> {
  const run = queue.then(async () => {
    const { list, out } = fn(await readAll());
    await writeAll(list);
    return out;
  });
  queue = run.catch(() => {});
  return run;
}

/** Keeps an account's latest sign-in (called on every sign-in and token refresh). */
export function rememberSession(session: Session): Promise<void> {
  const entry: SavedAccount = {
    id: session.user.id,
    email: session.user.email ?? null,
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
  };
  return update((list) => {
    const i = list.findIndex((a) => a.id === entry.id);
    return { list: i < 0 ? [...list, entry] : list.map((a, n) => (n === i ? entry : a)), out: undefined };
  });
}

/** Removes an account from this phone's list (it stays signed in elsewhere). */
export const forgetAccount = (id: string) => update((list) => ({ list: list.filter((a) => a.id !== id), out: undefined }));

/** The accounts on this phone, without their sign-in tokens. */
export async function savedAccounts(): Promise<{ id: string; email: string | null }[]> {
  await queue;
  return (await readAll()).map(({ id, email }) => ({ id, email }));
}

async function keepCurrent() {
  const { data } = await supabase.auth.getSession();
  if (data.session) await rememberSession(data.session);
  return data.session;
}

/**
 * Switches to another saved account (AuthProvider then restarts the app, so nothing from the last
 * account carries over). If its sign-in has run out, it's removed from the
 * list and this throws: sign in to it again with "Add an account".
 */
export async function switchAccount(id: string): Promise<void> {
  const current = await keepCurrent();
  await queue;
  const target = (await readAll()).find((a) => a.id === id);
  if (!target) throw new Error('That account isn’t on this phone any more.');
  const { error } = await supabase.auth.setSession({ access_token: target.accessToken, refresh_token: target.refreshToken });
  if (error) {
    // A refused sign-in can sign this phone out of the current account too: put it back.
    if (current && !(await supabase.auth.getSession()).data.session) {
      await supabase.auth.setSession({ access_token: current.access_token, refresh_token: current.refresh_token });
    }
    await forgetAccount(id);
    throw new Error(`You’ve been signed out of ${target.email ?? 'that account'}. Sign in to it again with “Add an account”.`);
  }
}

/** Restarts the app (a fresh start for whoever is signed in). */
export function restartApp() {
  if (Platform.OS === 'web') window.location.reload();
  else reloadAppAsync('Switched account').catch(() => {});
}

/**
 * Signs in to another account as well: keeps this one on the list, then shows the sign-in screen.
 * This one is only cleared from the phone, not signed out (even a "local" sign-out cancels the
 * sign-in on the server, and then you couldn't switch back), so the app restarts signed out.
 */
export async function addAccount(): Promise<void> {
  await keepCurrent();
  supabase.auth.stopAutoRefresh();
  await AsyncStorage.removeItem(AUTH_STORAGE_KEY);
  restartApp();
}
