import { useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { track } from '@/lib/track';

/**
 * A shared link (post, profile or community) opened inside the app: logs who shared it (the `ref` in the link is the
 * sharer's username) so shares can be counted per member and per kind. Once per screen. Links without a ref are not logged.
 */
export function useLinkOpen(kind: 'post' | 'cook' | 'community') {
  const { id, ref } = useLocalSearchParams<{ id?: string; ref?: string }>();
  useEffect(() => {
    if (id && ref) track('link_open', { type: kind, id, props: { ref: String(ref).slice(0, 20) } });
  }, [id, ref, kind]);
}
