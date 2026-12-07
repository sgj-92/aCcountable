/** The web app has no phone notifications; same API as push.ts. */
import { supabase } from './supabase';

export const setOpenConversation = (_other: string | null) => {};
export const registerForPush = async (_ask: boolean) => false;
export const signOut = async () => {
  await supabase.auth.signOut();
};
export function useNotificationTaps(_enabled: boolean) {}
