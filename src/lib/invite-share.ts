import { Alert, Platform, Share } from 'react-native';

import { inviteLink, prettyCode, type Kind } from './coach';

/** The kinds of invite: who they are, whether you see each other's diaries, and the message's wording. */
export const INVITES: { label: string; mutual: boolean; kind: Kind; note: string }[] = [
  { label: 'A coach or PT', mutual: false, kind: 'coach', note: 'see my food, training and weight' },
  { label: 'A friend or support group', mutual: true, kind: 'support', note: 'connect so we can see each other’s food and training' },
  { label: 'Someone to keep me accountable', mutual: false, kind: 'support', note: 'see my food and training, to keep me accountable' },
];
export const WHO_NOTE = ['They see your diary', 'You see each other’s diaries', 'They see your diary'];

/** Shares an invite link (the share sheet; a dialog with the link where there isn't one). */
export async function shareInvite(code: string, note: string) {
  const link = inviteLink(code);
  const message = `I’d like you to ${note} in aCcountable. Open this link to connect (it works once, for 7 days): ${link}\n\nInvite code: ${prettyCode(code)}`;
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !('share' in navigator)) throw new Error('no share');
    await Share.share({ message });
  } catch {
    Alert.alert('Send this link', `${link}\n\nInvite code: ${prettyCode(code)}`);
  }
}

