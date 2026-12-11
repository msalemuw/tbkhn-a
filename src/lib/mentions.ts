import { searchCooks, type FoundCook } from '@/lib/cooks';
import { supabase } from '@/lib/supabase';

// Tagging: a member types @username in a comment or caption. The @username stays in the text (nothing else is stored);
// the database tells the tagged member, and the app shows the name as a tappable link to their profile.

export type Piece = { text: string; username?: string };

const TAG = /(^|[^a-z0-9._])@([a-z0-9._]{3,20})/gi;

/** Splits text into plain pieces and @username pieces (a trailing "." is punctuation, not part of the name). */
export function splitMentions(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(TAG)) {
    const start = (m.index ?? 0) + m[1].length;
    const name = m[2].replace(/\.+$/, '');
    if (name.length < 3) continue;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: `@${name}`, username: name.toLowerCase() });
    last = start + 1 + name.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}

/** The @word being typed at the very end of the text, or null. "Hi @sa" gives "sa"; "Hi @sara " gives null. */
export function typingMention(text: string): string | null {
  const m = /(?:^|\s)@([a-z0-9._]{0,20})$/i.exec(text);
  return m ? m[1] : null;
}

/** Replaces the @word being typed with the chosen @username and a space. */
export function completeMention(text: string, username: string): string {
  return text.replace(/(^|\s)@[a-z0-9._]{0,20}$/i, `$1@${username} `);
}

/** People whose name or @handle starts like what was typed (the people search, first few only). */
export async function mentionCandidates(typed: string, me: string | null): Promise<FoundCook[]> {
  const found = await searchCooks(typed, me);
  const q = typed.toLowerCase();
  return found
    .filter((c) => c.username)
    .sort((a, b) => Number(!(a.username ?? '').startsWith(q)) - Number(!(b.username ?? '').startsWith(q)))
    .slice(0, 6);
}

/** The member id behind an @username, or null when nobody has it. */
export async function profileIdOf(username: string): Promise<string | null> {
  const { data } = await supabase.from('profiles').select('id').eq('username', username).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}
