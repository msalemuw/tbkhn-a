import type { ComponentProps } from 'react';
import type MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { supabase } from '@/lib/supabase';

// Inbox > Notifications (s20/s27). Rows are written by database triggers; the wording is built here
// from the kind and payload, so it can be translated later.

export type Notification = {
  id: string;
  kind: string;
  payload: { reservation_id?: string; post_id?: string; ref?: string; profile_id?: string; from?: string; dish?: string; plates?: number; text?: string; community_id?: string; redirect_id?: string; added?: string[]; name?: string; note?: string; reason?: string; message?: string; status?: string; role?: string; paid?: boolean; ticket_id?: string; comment_id?: string; subject?: string; preview?: string };
  created_at: string;
  read_at: string | null;
};

type IconName = ComponentProps<typeof MaterialIcons>['name'];

// Nothing is sold in the app now, so the old order and payment notifications (kept in the database) are not shown.
const HIDDEN_KINDS = [
  'order_new', 'order_accepted', 'order_declined', 'order_ready', 'order_cancelled', 'order_expired', 'order_not_picked_up', 'order_reminder',
  'order_unpaid', 'order_staff', 'review_request', 'payment_sent', 'payment_received', 'payment_confirmed', 'payment_confirmed_cook',
  'payment_rejected', 'cooking_today', 'test_alert',
];

export async function fetchNotifications(): Promise<Notification[]> {
  const { data, error } = await supabase.from('notifications').select('*').not('kind', 'in', `(${HIDDEN_KINDS.join(',')})`).order('created_at', { ascending: false }).limit(60);
  if (error) throw error;
  return (data ?? []) as Notification[];
}

export async function unreadNotificationCount(): Promise<number> {
  const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null).not('kind', 'in', `(${HIDDEN_KINDS.join(',')})`);
  return count ?? 0;
}

/** Marks one notification read (the one the member tapped). */
export async function markNotificationRead(id: string) {
  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null);
}

/** Title, optional second line and icon for one notification; `who` is the other person's name. */
export function describe(n: Notification, who: string): { title: string; sub?: string; icon: IconName } {
  switch (n.kind) {
    case 'post_liked':
      return { title: `${who} liked your post`, sub: n.payload.dish, icon: 'favorite' };
    case 'post_commented':
      return { title: `${who} commented on your post`, sub: n.payload.text, icon: 'chat-bubble' };
    case 'comment_replied':
      return { title: `${who} replied to your comment`, sub: n.payload.text, icon: 'reply' };
    case 'mentioned':
      return { title: n.payload.comment_id ? `${who} mentioned you in a comment` : `${who} mentioned you in a post`, sub: n.payload.text, icon: 'alternate-email' };
    case 'new_follower':
      return { title: `${who} started following you`, icon: 'person-add' };
    case 'community_approved':
      return { title: `Your community “${n.payload.name ?? 'request'}” was approved`, sub: 'Tap to open it', icon: 'groups' };
    case 'community_rejected':
      // An admin closed the request by adding the member to existing or new communities instead.
      if (n.payload.added?.length) return { title: `We added you to ${n.payload.added.map((c) => `“${c}”`).join(', ')}`, sub: `Your request “${n.payload.name ?? ''}” was matched`, icon: 'groups' };
      return { title: `Your community request “${n.payload.name ?? ''}” wasn’t approved`, sub: n.payload.note, icon: 'groups' };
    case 'staff_warning':
      return { title: 'A warning from tabkheen A', sub: n.payload.message, icon: 'report' };
    case 'support_reply':
      return { title: 'tabkheen A replied to your message', sub: n.payload.preview ?? n.payload.subject, icon: 'support-agent' };
    case 'post_removed':
      return { title: 'One of your posts was removed', sub: n.payload.reason, icon: 'report' };
    default:
      return { title: 'Update from tabkheen A', icon: 'notifications' };
  }
}

/** A like or comment on a signature or ordinary post (not a menu dish): the post is in `ref` and its author is the profile. */
export function isPostReaction(n: Notification): boolean {
  return (n.kind === 'post_liked' || n.kind === 'post_commented' || n.kind === 'comment_replied' || n.kind === 'mentioned') && !n.payload.post_id && !!n.payload.ref && !!n.payload.profile_id;
}

/** The Notifications tab of the inbox (the plain `/inbox` opens Messages). */
export const NOTIFICATIONS_PATH = '/inbox?tab=notifications';

/** Where tapping a notification goes: the post, the person's profile, or the Notifications list. */
export function notificationPath(n: Notification): string {
  if (n.kind === 'support_reply' && n.payload.ticket_id) return `/support?id=${n.payload.ticket_id}`;
  if (n.kind === 'post_removed' || n.kind.startsWith('community_')) return NOTIFICATIONS_PATH;
  if (isPostReaction(n)) return `/post/${n.payload.ref}?by=${n.payload.profile_id}`;
  if (n.payload.profile_id) return `/cook/${n.payload.profile_id}`;
  return NOTIFICATIONS_PATH;
}

/** Several alerts shown as one line, like Instagram: likes on the same post, comments on the same post, and new followers. */
export type NoteGroup = { key: string; items: Notification[]; people: string[] };

/** Groups the list (newest first). A group sits where its newest alert is; `people` are the different people who did it, newest first. */
export function groupNotifications(list: Notification[]): NoteGroup[] {
  const out: NoteGroup[] = [];
  const byKey = new Map<string, NoteGroup>();
  for (const n of list) {
    const key = n.kind === 'new_follower' ? 'new_follower' : (n.kind === 'post_liked' || n.kind === 'post_commented') && n.payload.ref ? `${n.kind}:${n.payload.ref}` : n.id;
    let g = byKey.get(key);
    if (!g) {
      g = { key, items: [], people: [] };
      byKey.set(key, g);
      out.push(g);
    }
    g.items.push(n);
    const from = n.payload.from;
    if (from && !g.people.includes(from)) g.people.push(from);
  }
  return out;
}

/** "Sara", "Sara and Omar", "Sara, Omar and 3 others". */
export function whoLine(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  const more = names.length - 2;
  return `${names[0]}, ${names[1]} and ${more} ${more === 1 ? 'other' : 'others'}`;
}
