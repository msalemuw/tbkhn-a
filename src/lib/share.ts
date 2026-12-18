import { Share } from 'react-native';

import { tr } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/track';

// What gets shared: a few words and a link. The link opens the tabkheen A page on the website, which opens the app
// if it is installed (or shows the sign-up if not). Sent as one message so WhatsApp and every other app gets a real link.
const SITE = 'https://tabkheen-a.com';

export type ShareKind = 'post' | 'cook' | 'community';

// A post opens inside its author's posts, so a post link carries the author too (`by`).
// The link also says who shared it (ref = their username) and that it is a share (utm_source=share, utm_medium = what was shared),
// so a friend who opens it, and later signs up, can be traced back to the member who invited them.
let myUsername: string | null | undefined;
async function sharerRef(): Promise<string | null> {
  if (myUsername !== undefined) return myUsername;
  try {
    const { data: u } = await supabase.auth.getUser();
    const id = u.user?.id;
    if (!id) return null;
    const { data } = await supabase.from('profiles').select('username').eq('id', id).maybeSingle();
    const name = (data as { username?: string } | null)?.username ?? null;
    myUsername = name ? name.toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 20) || null : null;
    return myUsername;
  } catch {
    return null;
  }
}

export async function shareLink(kind: ShareKind, id: string, text: string, by?: string) {
  track('share', { type: kind, id });
  const ref = await sharerRef();
  const query = [by ? `by=${by}` : '', ref ? `ref=${ref}` : '', 'utm_source=share', `utm_medium=${kind}`].filter(Boolean).join('&');
  const message = `${tr(text)}\n${SITE}/${kind}/${id}?${query}`;
  return Share.share({ message }).catch(() => null);
}
