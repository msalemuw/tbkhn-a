import { MentionSuggest } from '@/components/mention-suggest';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { GrabHandle } from '@/components/grab-handle';
import { useLinkOpen } from '@/lib/link-open';
import { Alert } from '@/lib/alert';
import { FlipIcon } from '@/components/flip-icon';
import { ActionSheet, type SheetAction } from '@/components/action-sheet';
import { CommentsSheet } from '@/components/comments-sheet';
import { FoodTypeSheet } from '@/components/food-type-sheet';
import { PhotoPositionSheet } from '@/components/photo-position-sheet';
import { LikesSheet } from '@/components/likes-sheet';
import { useKeyboardHeight } from '@/components/form';
import { PostCard } from '@/components/post-card';
import { colors, fonts, ui } from '@/constants/theme';
import { deletePost, type FeedPost, fetchPostsBy, fetchPostsByIds, fetchSaved, setLiked, setSaved, updateCaption, updateFocus, updateRecipe, updateTaste } from '@/lib/feed';
import { ReportSheet, type ReportTarget } from '@/components/report-sheet';
import { confirmAdminRemove, useCanModerate } from '@/lib/admin';
import { confirmBlock } from '@/lib/blocks';
import { makeViewHandler, useImpressionFocus } from '@/lib/impressions';
import { personName } from '@/lib/posts';
import { peekRecipeDraft, setRecipeDraft } from '@/lib/recipe';
import { useSession } from '@/lib/session';
import { shareLink } from '@/lib/share';
import { track } from '@/lib/track';
import { Pressable } from '@/components/pressable';
import { Modal } from '@/components/tracked-modal';

// A cook's signature posts as a feed, opened from their profile and scrolled to the post that was tapped.
// On your own posts the "..." menu can edit the caption or delete the post.
const POST_VIEW = { itemVisiblePercentThreshold: 50 };
const onPostView = makeViewHandler<FeedPost>('pager', (p) => ({ type: 'post', id: p.id, slide: p.extra_media?.length ? 0 : undefined }));

export default function PostScreen() {
  const { id, by, ids } = useLocalSearchParams<{ id: string; by?: string; ids?: string }>();
  useLinkOpen('post');
  const { session } = useSession();
  const me = session?.user.id ?? null;
  const canModerate = useCanModerate(me);
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const [likesFor, setLikesFor] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ title: string; actions: SheetAction[] } | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [editing, setEditing] = useState<FeedPost | null>(null);
  const [tasteFor, setTasteFor] = useState<FeedPost | null>(null);
  const [positionFor, setPositionFor] = useState<FeedPost | null>(null);
  const list = useRef<FlatList<FeedPost>>(null);
  const [viewPairs] = useState(() => [{ viewabilityConfig: POST_VIEW, onViewableItemsChanged: onPostView }]);
  useImpressionFocus('pager', 'post_list');
  // Opening a post (from the ranking, a profile, a link) is its own event, so "opened" can be told apart from "scrolled past".
  useEffect(() => {
    if (id) track('post_open', { type: 'post', id, value: by === 'ids' ? 'ranking' : by === 'saved' ? 'saved' : 'profile' });
  }, [id, by]);
  const scrolled = useRef(false);
  // Editing a recipe happens on the recipe screen; coming back, the result is saved to the post.
  const recipeFor = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      const pid = recipeFor.current;
      if (!pid) return;
      recipeFor.current = null;
      const next = peekRecipeDraft();
      setRecipeDraft(null);
      updateRecipe(pid, next).then(
        () => setPosts((l) => (l ?? []).map((p) => (p.id === pid ? { ...p, recipe: next } : p))),
        () => Alert.alert('We couldn’t save the recipe', 'Check your connection and try again.'),
      );
    }, []),
  );

  const load = useCallback(() => {
    (by === 'saved' && me ? fetchSaved(me) : by === 'ids' ? fetchPostsByIds(me, (ids ?? '').split(',').filter(Boolean)) : fetchPostsBy(me, by ?? me ?? '')).then(setPosts, () => setPosts([]));
  }, [by, ids, me]);
  useEffect(load, [load]);

  // Start at the post that was tapped.
  useEffect(() => {
    if (!posts || scrolled.current) return;
    const index = posts.findIndex((p) => p.id === id);
    if (index > 0) setTimeout(() => list.current?.scrollToIndex({ index, animated: false }), 50);
    scrolled.current = true;
  }, [posts, id]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const patch = (pid: string, f: (p: FeedPost) => FeedPost) => setPosts((l) => (l ?? []).map((p) => (p.id === pid ? f(p) : p)));

  async function onLike(p: FeedPost) {
    if (!me) return router.push('/sign-up');
    const next = !p.liked;
    patch(p.id, (x) => ({ ...x, liked: next, likes: Math.max(0, x.likes + (next ? 1 : -1)) }));
    try {
      await setLiked(me, p.id, next);
    } catch {
      patch(p.id, (x) => ({ ...x, liked: !next, likes: Math.max(0, x.likes + (next ? -1 : 1)) }));
    }
  }

  async function onSave(p: FeedPost) {
    if (!me) return router.push('/sign-up');
    const next = !p.saved;
    patch(p.id, (x) => ({ ...x, saved: next }));
    try {
      await setSaved(me, p.id, next);
    } catch {
      patch(p.id, (x) => ({ ...x, saved: !next }));
    }
  }

  function onShare(p: FeedPost) {
    const text = p.caption ? `${personName(p.author)} on tabkheen A: ${p.caption}` : `${personName(p.author)}’s signature dish on tabkheen A`;
    shareLink('post', p.id, text, p.author_id);
  }

  function confirmDelete(p: FeedPost) {
    Alert.alert('Delete this post?', 'It will be removed for everyone, with its likes and comments.', [
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          deletePost(p.id).then(
            () => {
              const rest = (posts ?? []).filter((x) => x.id !== p.id);
              setPosts(rest);
              if (!rest.length) back();
            },
            () => Alert.alert('We couldn’t delete the post', 'Check your connection and try again.'),
          ),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function onMore(p: FeedPost) {
    const name = personName(p.author);
    const actions: SheetAction[] =
      p.author_id === me
        ? [
            { label: 'Edit caption', onPress: () => setEditing(p) },
            // Opened after the menu has finished closing, or the phone ignores it.
            { label: 'Food type', onPress: () => setTimeout(() => setTasteFor(p), 400) },
            ...(p.media_path ? [{ label: 'Photo position', onPress: () => setTimeout(() => setPositionFor(p), 400) }] : []),
            {
              label: p.recipe ? 'Edit recipe' : 'Add recipe',
              onPress: () => {
                recipeFor.current = p.id;
                setRecipeDraft(p.recipe);
                router.push('/compose/recipe');
              },
            },
            { label: 'Delete post', destructive: true, onPress: () => confirmDelete(p) },
          ]
        : [
            { label: 'View profile', onPress: () => router.push({ pathname: '/cook/[id]', params: { id: p.author_id } }) },
            ...(canModerate
              ? [{ label: 'Remove post (admin)', destructive: true, onPress: () => confirmAdminRemove(p.id, () => { const rest = (posts ?? []).filter((x) => x.id !== p.id); setPosts(rest); if (!rest.length) back(); }) }]
              : []),
            {
              label: 'Report post',
              destructive: true,
              onPress: () => (me ? setTimeout(() => setReport({ me, name, profileId: p.author_id, postId: p.id }), 350) : router.push('/sign-up')),
            },
            { label: `Block ${name}`, destructive: true, onPress: () => (me ? confirmBlock(name, p.author_id, back) : router.push('/sign-up')) },
          ];
    setMenu({ title: name, actions });
  }

  return (
    <View style={styles.screen}>
      <SafeAreaView edges={['top']} style={styles.bar}>
        <Pressable onPress={back} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back">
          <FlipIcon name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.title}>Posts</Text>
      </SafeAreaView>
      {posts === null ? (
        <ActivityIndicator color={colors.teal} style={{ marginTop: 40 }} />
      ) : (
        <FlatList keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          ref={list}
          data={posts}
          keyExtractor={(p) => p.id}
          initialNumToRender={50}
          viewabilityConfigCallbackPairs={viewPairs}
          onScrollToIndexFailed={(info) => {
            list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
            setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 100);
          }}
          renderItem={({ item }) => (
            <PostCard fullShape post={item} meters={null} onLike={() => onLike(item)} onLikes={() => setLikesFor(item.id)} onSave={() => onSave(item)} onComments={() => setCommentsFor(item.id)} onShare={() => onShare(item)} onMore={() => onMore(item)} />
          )}
          ListEmptyComponent={<Text style={styles.empty}>No posts here any more.</Text>}
        />
      )}
      <ActionSheet title={menu?.title ?? null} actions={menu?.actions ?? []} onClose={() => setMenu(null)} />
      <ReportSheet target={report} onClose={() => setReport(null)} onBlocked={back} />
      <LikesSheet postId={likesFor} onClose={() => setLikesFor(null)} />
      <CommentsSheet postId={commentsFor} me={me} onClose={() => setCommentsFor(null)} onAdded={(pid) => patch(pid, (x) => ({ ...x, comments: x.comments + 1 }))} onRemoved={(pid) => patch(pid, (x) => ({ ...x, comments: Math.max(0, x.comments - 1) }))} />
      <PhotoPositionSheet
        post={positionFor}
        onClose={() => setPositionFor(null)}
        onSave={async (focus) => {
          if (!positionFor) return;
          await updateFocus(positionFor.id, focus, positionFor.media_focus);
          patch(positionFor.id, (x) => ({ ...x, media_focus: [focus, ...(x.media_focus ?? []).slice(1)] }));
          setPositionFor(null);
        }}
      />
      <FoodTypeSheet
        visible={tasteFor !== null}
        current={tasteFor?.taste_key ?? null}
        onClose={() => setTasteFor(null)}
        onSave={async (key) => {
          if (!tasteFor) return;
          await updateTaste(tasteFor.id, key);
          patch(tasteFor.id, (x) => ({ ...x, taste_key: key }));
          setTasteFor(null);
        }}
      />
      <EditCaption
        post={editing}
        onClose={() => setEditing(null)}
        onSaved={(pid, caption) => {
          patch(pid, (x) => ({ ...x, caption: caption.trim() || null }));
          setEditing(null);
        }}
      />
    </View>
  );
}

function EditCaption({ post, onClose, onSaved }: { post: FeedPost | null; onClose: () => void; onSaved: (id: string, caption: string) => void }) {
  return (
    <Modal name="edit_caption" visible={post !== null} transparent animationType="slide" onRequestClose={onClose}>
      {post ? <EditBox key={post.id} post={post} onClose={onClose} onSaved={onSaved} /> : null}
    </Modal>
  );
}

function EditBox({ post, onClose, onSaved }: { post: FeedPost; onClose: () => void; onSaved: (id: string, caption: string) => void }) {
  const [text, setText] = useState(post.caption ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyboard = useKeyboardHeight();

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await updateCaption(post.id, text);
      onSaved(post.id, text);
    } catch {
      setError('We couldn’t save. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <View style={styles.modalRoot}>
      <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} />
      <View style={{ paddingBottom: keyboard }}>
        <SafeAreaView edges={keyboard ? [] : ['bottom']} style={styles.sheet}>
          <GrabHandle onClose={onClose} />
          <Text style={styles.sheetTitle}>Edit caption</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            maxLength={500}
            autoFocus
            placeholder="Write a caption…"
            placeholderTextColor={colors.faint}
            style={styles.editInput}
            accessibilityLabel="Caption"
          />
          <MentionSuggest text={text} me={post.author_id} onChange={setText} />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.sheetRow}>
            <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button">
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.save} onPress={save} disabled={busy} accessibilityRole="button">
              {busy ? <ActivityIndicator color={colors.navy} /> : <Text style={styles.saveText}>Save</Text>}
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ui.page },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  title: { fontFamily: fonts.extraBold, fontSize: 17, color: colors.ink },
  empty: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 20 },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(40,48,58,.5)' },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingBottom: 12 },
  sheetTitle: { fontFamily: fonts.extraBold, fontSize: 16, color: colors.ink, marginBottom: 10 },
  editInput: { minHeight: 90, maxHeight: 200, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.ink, borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, textAlignVertical: 'top', backgroundColor: colors.white },
  error: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.navy, backgroundColor: colors.yellow, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, overflow: 'hidden', marginTop: 8 },
  sheetRow: { flexDirection: 'row', gap: 12, marginTop: 14 },
  cancel: { flex: 1, alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: colors.line, paddingVertical: 13 },
  cancelText: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
  save: { flex: 1, alignItems: 'center', borderRadius: 14, backgroundColor: colors.teal, paddingVertical: 13 },
  saveText: { fontFamily: fonts.extraBold, fontSize: 15, color: colors.navy },
});
