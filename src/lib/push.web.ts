/** The web app has no phone notifications; same API as push.ts. */
import { forgetAccount } from './accounts';
import { supabase } from './supabase';

export const setOpenConversation = (_other: string | null) => {};
export const registerForPush = async (_ask: boolean) => false;
export const signOut = async () => {
  const { data } = await supabase.auth.getSession();
  if (data.session) await forgetAccount(data.session.user.id);
  await supabase.auth.signOut();
};
export function useNotificationTaps(_enabled: boolean) {}
