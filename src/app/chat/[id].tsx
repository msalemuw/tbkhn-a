import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { FlipIcon } from '@/components/flip-icon';
import { Avatar } from '@/components/avatar';
import { formStyles } from '@/components/form';
import { colors, fonts } from '@/constants/theme';
import { Alert } from '@/lib/alert';
import { ActionSheet, type SheetAction } from '@/components/action-sheet';
import { ReportSheet, type ReportTarget } from '@/components/report-sheet';
import { confirmBlock } from '@/lib/blocks';
import { deleteMessage, fetchMessages, fetchPerson, markRead, type Message, onMessageToMe, sendMessage } from '@/lib/chat';
import { fmtAgo, fmtClock } from '@/lib/format';
import { type Person, personName } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { Pressable } from '@/components/pressable';

// Screen s23: a conversation with one member.
const REFRESH_MS = 10_000;

export default function ChatScreen() {
  const { id: partnerId } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const me = session?.user.id ?? '';
  const [partner, setPartner] = useState<Person | null>(null);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const list = useRef<FlatList<Message>>(null);
  const [menu, setMenu] = useState<{ title: string; actions: SheetAction[] } | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);

  const load = useCallback(async () => {
    if (!me) return;
    try {
      const msgs = await fetchMessages(me, partnerId);
      setMessages(msgs);
      setNow(Date.now());
      if (msgs.some((m) => m.recipient_id === me && !m.read_at)) markRead(me, partnerId);
    } catch {
      setMessages((m) => m ?? []);
    }
  }, [me, partnerId]);

  useEffect(() => {
    fetchPerson(partnerId).then(setPartner, () => null);
  }, [partnerId]);

  // Live while open, with a slow refresh as a fallback .
  useFocusEffect(
    useCallback(() => {
      load();
      const t = setInterval(load, REFRESH_MS);
      const off = me
        ? onMessageToMe(me, (m) => {
            if (m.sender_id !== partnerId) return;
            setMessages((list) => (list && !list.some((x) => x.id === m.id) ? [...list, m] : list));
            markRead(me, partnerId);
            if (m.kind !== 'text') load();
          })
        : () => {};
      return () => {
        clearInterval(t);
        off();
      };
    }, [load, me, partnerId]),
  );

  if (!session) return null;
  const name = personName(partner);

  async function onSend() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const m = await sendMessage(me, partnerId, body, null);
      setDraft('');
      setMessages((list) => [...(list ?? []), m]);
    } catch (e) {
      setError((e as Error).message);
    }
    setSending(false);
  }

  function confirmDelete(m: Message) {
    Alert.alert('Delete this message?', 'It will show as “Message deleted” for both of you.', [
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          deleteMessage(m.id).then(
            () => setMessages((l) => (l ?? []).map((x) => (x.id === m.id ? { ...x, body: 'Message deleted', deleted_at: new Date().toISOString() } : x))),
            () => Alert.alert('We couldn’t delete it', 'Check your connection and try again.'),
          ),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/inbox'));
  function openMore() {
    const actions: SheetAction[] = [
      { label: `Report ${name}`, destructive: true, onPress: () => setTimeout(() => setReport({ me, name, profileId: partnerId }), 350) },
      { label: `Block ${name}`, destructive: true, onPress: () => confirmBlock(name, partnerId, leave) },
    ];
    setMenu({ title: name, actions });
  }

  const shown = [...(messages ?? [])].reverse(); // inverted list: newest at the bottom

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace('/inbox'))} accessibilityLabel="Back">
          <FlipIcon name="arrow-back" size={28} color={colors.ink} />
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: '/cook/[id]', params: { id: partnerId } })} accessibilityRole="link" accessibilityLabel={`${name}'s profile`} style={styles.who}>
          <Avatar person={partner} size={36} />
          <Text style={styles.name} numberOfLines={1}>{name}</Text>
        </Pressable>
        <Pressable hitSlop={12} onPress={openMore} accessibilityRole="button" accessibilityLabel="More">
          <MaterialIcons name="more-horiz" size={28} color={colors.ink} />
        </Pressable>
      </View>
      <ActionSheet title={menu?.title ?? null} actions={menu?.actions ?? []} onClose={() => setMenu(null)} />
      <ReportSheet target={report} onClose={() => setReport(null)} onBlocked={leave} />


      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {messages === null ? (
          <ActivityIndicator color={colors.teal} style={{ marginTop: 40 }} />
        ) : (
          <FlatList keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            ref={list}
            data={shown}
            inverted
            keyExtractor={(m) => m.id}
            contentContainerStyle={styles.list}
            renderItem={({ item }) => <Bubble m={item} mine={item.sender_id === me} now={now} onDelete={() => confirmDelete(item)} />}
            ListEmptyComponent={
              <Text style={[styles.empty, { transform: [{ scaleY: -1 }] }]}>
                Say hello to {name}. Ask about the dish or agree on pickup here.
              </Text>
            }
          />
        )}
        {error ? <Text style={[formStyles.error, { marginHorizontal: 16 }]}>{error}</Text> : null}
        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={`Message ${name}…`}
            placeholderTextColor={colors.faint}
            style={styles.input}
            multiline
            maxLength={1000}
            accessibilityLabel={`Message ${name}`}
          />
          <Pressable
            onPress={onSend}
            disabled={!draft.trim() || sending}
            style={[styles.send, (!draft.trim() || sending) && { opacity: 0.45 }]}
            accessibilityRole="button"
            accessibilityLabel="Send">
            {sending ? <ActivityIndicator color={colors.navy} /> : <FlipIcon name="send" size={20} color={colors.navy} />}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Bubble({ m, mine, now, onDelete }: { m: Message; mine: boolean; now: number; onDelete: () => void }) {
  const at = Date.parse(m.created_at);
  const when = now - at < 24 * 3_600_000 ? fmtClock(at) : `${fmtAgo(at, now)} · ${fmtClock(at)}`;
  if (m.kind !== 'text') {
    return (
      <View style={styles.payLine}>
        <MaterialIcons name={m.kind === 'payment_received' ? 'check-circle' : 'payments'} size={16} color={colors.navy} />
        <Text style={styles.payText}>
          {mine ? 'You: ' : ''}
          {m.body}
        </Text>
        <Text style={styles.payTime}>{when}</Text>
      </View>
    );
  }
  const gone = m.deleted_at != null;
  return (
    <View style={[styles.bubbleRow, mine && { alignItems: 'flex-end' }]}>
      <Pressable
        style={[styles.bubble, mine ? styles.mine : styles.theirs]}
        onLongPress={mine && !gone ? onDelete : undefined}
        accessibilityHint={mine && !gone ? 'Long press to delete this message' : undefined}>
        {gone ? <Text style={[styles.body, { fontStyle: 'italic', opacity: 0.6 }]}>Message deleted</Text> : <Text verbatim style={styles.body}>{m.body}</Text>}
      </Pressable>
      <Text style={styles.time}>{when}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  name: { flex: 1, fontFamily: fonts.extraBold, fontSize: 22, color: colors.ink },
  list: { padding: 16, gap: 10, flexGrow: 1 },
  empty: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 30, paddingHorizontal: 20, lineHeight: 20 },
  bubbleRow: { alignItems: 'flex-start' },
  bubble: { maxWidth: '80%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  mine: { backgroundColor: colors.teal, borderBottomRightRadius: 6 },
  theirs: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderBottomLeftRadius: 6 },
  body: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.navy },
  time: { fontFamily: fonts.semiBold, fontSize: 10.5, color: colors.muted, marginTop: 3, marginHorizontal: 4 },
  payLine: { alignSelf: 'center', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.yellow, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, maxWidth: '92%' },
  payText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.navy },
  payTime: { fontFamily: fonts.semiBold, fontSize: 10.5, color: colors.navy },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.white },
  input: { flex: 1, maxHeight: 120, fontFamily: fonts.medium, fontSize: 15, color: colors.ink, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 20, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center' },
});
