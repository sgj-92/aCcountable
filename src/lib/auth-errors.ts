/** Plain-words versions of the sign-in errors people actually hit. */
export function friendlyAuthError(message: string, mode: 'sign-in' | 'sign-up'): { text: string; flip?: boolean; unconfirmed?: boolean } {
  const m = message.toLowerCase();
  if (m.includes('invalid login')) return { text: 'Wrong email or password.' };
  if (m.includes('already registered') || m.includes('already exists'))
    return { text: 'That email already has an account.', flip: mode === 'sign-up' };
  if (m.includes('email not confirmed'))
    return { text: 'Confirm your email first: check your inbox (and Junk) for the link.', unconfirmed: true };
  if (m.includes('invite code') || m.includes('database error saving new user'))
    return { text: 'That invite code isn’t valid. Check it with whoever shared the app.' };
  return { text: message };
}
