/** Saving diary foods to the pantry, and saying what happened (with a way to open it). */
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { pantryFromEntry, pantrySavedMessage, saveEntriesToPantry } from './pantry';

export function notifyPantrySaved(r: { added: number; updated: number; skipped: number }, onlyName?: string): boolean {
  const message = pantrySavedMessage(r, onlyName);
  if (r.added || r.updated) {
    Alert.alert('Saved to your pantry', message, [
      { text: 'Done', style: 'cancel' },
      { text: 'Open pantry', onPress: () => router.push('/pantry') },
    ]);
    return true;
  }
  Alert.alert('Not saved', message);
  return false;
}

/** Saves as logged. Returns whether anything was saved. */
export async function addEntriesToPantry(entries: Parameters<typeof pantryFromEntry>[0][]): Promise<boolean> {
  const r = await saveEntriesToPantry(entries);
  return notifyPantrySaved(r, entries.length === 1 ? entries[0].name : undefined);
}
