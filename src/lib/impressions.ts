import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ViewToken } from 'react-native';

import { type Surface, track } from '@/lib/track';

// Attention tracking: every time something is on screen it becomes one 'impression' event with how long it stayed
// (ms), where it was (surface, position in the list, slide of a carousel) and how many times this session the member has seen it.
// An impression only runs while the screen is in front and the app is open; leaving the screen or the app ends it.
// Anything shorter than MIN_MS is a fling past, not a look, and is not sent.

type Ctx = { surface: Surface; pos?: number; slide?: number; props?: Record<string, string | number | boolean | null> };
type Open = Ctx & { type: string; id: string; since: number; n: number };

const MIN_MS = 200;
const open = new Map<string, Open>();
const views = new Map<string, number>();
const keyOf = (surface: Surface, type: string, id: string) => `${surface}:${type}:${id}`;
let listening = false;
let paused: Open[] = [];

function emit(o: Open, end: number) {
  const ms = end - o.since;
  if (ms < MIN_MS) return;
  track('impression', { type: o.type, id: o.id, surface: o.surface, pos: o.pos, slide: o.slide, n: o.n, ms: Math.min(ms, 3_600_000), props: o.props });
}

function listen() {
  if (listening) return;
  listening = true;
  AppState.addEventListener('change', (s) => {
    if (s === 'background' || s === 'inactive') {
      const now = Date.now();
      paused = [...open.values()];
      for (const o of paused) emit(o, now);
      open.clear();
    } else if (s === 'active') {
      // The same look carries on after the app comes back: same count, new start.
      const now = Date.now();
      for (const o of paused) open.set(keyOf(o.surface, o.type, o.id), { ...o, since: now });
      paused = [];
    }
  });
}

export function impressionStart(type: string, id: string, ctx: Ctx, resume = false): string {
  listen();
  const key = keyOf(ctx.surface, type, id);
  if (open.has(key)) return key;
  let n = views.get(`${type}:${id}`) ?? 0;
  if (!resume) {
    n += 1;
    views.set(`${type}:${id}`, n);
  }
  open.set(key, { ...ctx, type, id, since: Date.now(), n: Math.max(n, 1) });
  return key;
}

export function impressionEnd(key: string) {
  const o = open.get(key);
  if (!o) return;
  open.delete(key);
  emit(o, Date.now());
}

/** A carousel moved to another slide: the look at the old slide ends and a look at the new one starts, for every place that post is open. */
export function impressionSlide(type: string, id: string, slide: number) {
  const now = Date.now();
  for (const [key, o] of [...open.entries()]) {
    if (o.type !== type || o.id !== id || o.slide === slide) continue;
    emit(o, now);
    open.set(key, { ...o, slide, since: now });
  }
}

/** Ends every look on a surface (the screen was left). Returns them so they can be resumed when it comes back. */
export function pauseImpressions(surface: Surface): Open[] {
  const now = Date.now();
  const mine = [...open.entries()].filter(([, o]) => o.surface === surface);
  for (const [key, o] of mine) {
    emit(o, now);
    open.delete(key);
  }
  return mine.map(([, o]) => o);
}

/** The slide a post's carousel is on, so a post scrolled back into view starts on the right slide. */
export function openSlide(type: string, id: string): number | undefined {
  for (const o of open.values()) if (o.type === type && o.id === id && o.slide !== undefined) return o.slide;
  return undefined;
}

/**
 * For a list: while the screen is in front, every row that is on screen counts. Pass the result to the list's
 * onViewableItemsChanged (made once, outside the component) and call useImpressionFocus(surface) in the screen.
 */
export function makeViewHandler<T>(surface: Surface, info: (item: T) => { type: string; id: string; slide?: number; props?: Ctx['props'] } | null) {
  return ({ changed }: { changed: ViewToken[] }) => {
    for (const c of changed) {
      const i = info(c.item as T);
      if (!i) continue;
      if (c.isViewable) {
        impressionStart(i.type, i.id, { surface, pos: c.index ?? undefined, slide: i.slide, props: i.props });
        noteDepth(surface, c.index ?? undefined);
      }
      else impressionEnd(keyOf(surface, i.type, i.id));
    }
  };
}

/** Keeps a list's looks honest: they end when the screen loses focus and carry on when it returns. Also reports how deep the list was read. */
export function useImpressionFocus(surface: Surface, listName?: string, total?: number) {
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    return () => {
      for (const o of pauseImpressions(surface)) noteDepth(surface, o.pos);
      const reached = readDeepest(surface);
      if (listName && reached >= 0) track('scroll_depth', { value: listName, surface, pos: reached, props: { total: total ?? null } });
      resetDeepest(surface);
    };
  }, [focused, surface, listName, total]);
}

// The deepest row reached on a surface since the screen came to the front (updated as rows start being seen).
const deepestBy = new Map<Surface, number>();
const readDeepest = (s: Surface) => deepestBy.get(s) ?? -1;
const resetDeepest = (s: Surface) => deepestBy.delete(s);
export const noteDepth = (s: Surface, pos: number | undefined) => {
  if (pos !== undefined) deepestBy.set(s, Math.max(deepestBy.get(s) ?? -1, pos));
};

/** One thing shown on its own (a banner, a story, a dish card): counted while `active` is true and the screen is in front. */
export function useImpression(type: string, id: string | null | undefined, ctx: Ctx, active = true) {
  const focused = useIsFocused();
  const { surface, pos, slide } = ctx;
  useEffect(() => {
    if (!active || !focused || !id) return;
    const key = impressionStart(type, id, { surface, pos, slide });
    return () => impressionEnd(key);
  }, [active, focused, type, id, surface, pos, slide]);
}

/**
 * The same for rows inside a ScrollView (a profile's photo grid, search results), which have no list to report what is visible.
 * Rows say where they are (itemLayout); the scroll view says what part is showing; a row counts once at least half of it is in view.
 * `group` names a block of rows (people, communities) whose position is measured from the top of the scrolled content (groupLayout).
 * `listKey` changes when the rows change (another tab, new search), which ends the looks on the old rows.
 */
export function useScrollImpressions(surface: Surface, listKey: string) {
  const focused = useIsFocused();
  const rows = useRef(new Map<string, { group: string; type: string; id: string; y: number; h: number; pos: number }>());
  const bases = useRef(new Map<string, number>());
  const view = useRef({ top: 0, h: 0 });
  const live = useRef(new Map<string, string>());

  const recompute = useCallback(() => {
    if (!view.current.h) return;
    const top = view.current.top;
    const bottom = top + view.current.h;
    for (const [k, r] of rows.current) {
      const y = (bases.current.get(r.group) ?? 0) + r.y;
      const seen = Math.min(bottom, y + r.h) - Math.max(top, y);
      const visible = r.h > 0 && seen >= r.h * 0.5;
      const on = live.current.has(k);
      if (visible && !on) {
        live.current.set(k, impressionStart(r.type, r.id, { surface, pos: r.pos }));
        noteDepth(surface, r.pos);
      } else if (!visible && on) {
        impressionEnd(live.current.get(k)!);
        live.current.delete(k);
      }
    }
  }, [surface]);

  const endAll = useCallback(() => {
    for (const key of live.current.values()) impressionEnd(key);
    live.current.clear();
  }, []);

  // Leaving the screen ends every look; coming back measures again.
  useEffect(() => {
    if (!focused) return;
    recompute();
    return () => {
      endAll();
    };
  }, [focused, recompute, endAll]);

  useEffect(() => {
    endAll();
    rows.current.clear();
  }, [listKey, endAll]);

  return {
    scrollProps: {
      scrollEventThrottle: 100,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        view.current.top = e.nativeEvent.contentOffset.y;
        recompute();
      },
      onLayout: (e: LayoutChangeEvent) => {
        view.current.h = e.nativeEvent.layout.height;
        recompute();
      },
    },
    groupLayout: (group: string) => (e: LayoutChangeEvent) => {
      bases.current.set(group, e.nativeEvent.layout.y);
      recompute();
    },
    itemLayout: (group: string, type: string, id: string, pos: number) => (e: LayoutChangeEvent) => {
      rows.current.set(`${group}:${type}:${id}`, { group, type, id, pos, y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height });
      recompute();
    },
  };
}
