import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionSheet } from '@/components/action-sheet';
import { Text } from '@/components/text';
import { Alert } from '@/lib/alert';
import { lang, setLanguage, t } from '@/lib/i18n';
import { FlipIcon } from '@/components/flip-icon';
import { useFetchedStaffRole } from '@/components/admin-ui';
import { PrimaryButton } from '@/components/form';
import { colors, fonts } from '@/constants/theme';
import { deleteMyAccount } from '@/lib/account';
import { useSession } from '@/lib/session';
import { flushEvents, track } from '@/lib/track';
import { supabase } from '@/lib/supabase';
import { Pressable } from '@/components/pressable';

// Settings, opened from the gear on my profile: admin (staff), log out, delete my account.
export default function Settings() {
  const { profile } = useSession();
  const staffRole = useFetchedStaffRole();
  const [deleting, setDeleting] = useState(false);
  const [asking, setAsking] = useState(false);
  // Why people leave is data the product needs. One optional question before the confirmation; the answer is kept without the member after deletion.
  const REASONS: { value: string; label: string }[] = [
    { value: 'not_using', label: t('I don’t use it enough') },
    { value: 'few_posts', label: t('Too few posts to see') },
    { value: 'privacy', label: t('I’m worried about my privacy') },
    { value: 'other_app', label: t('I found another app') },
    { value: 'not_working', label: t('Something isn’t working') },
    { value: 'prefer_not', label: t('Prefer not to say') },
  ];

  // Required by Apple and Google: delete the account from inside the app, after one clear confirmation.
  function confirmDelete() {
    Alert.alert(
      t('Delete your account?'),
      t('Your profile, photos, posts, comments and messages leave the app right away. We erase your personal details within 90 days. You can’t undo it.'),
      [
        { text: t('Keep my account'), style: 'cancel' },
        {
          text: t('Delete my account'),
          style: 'destructive',
          onPress: async () => {
            if (!profile) return;
            setDeleting(true);
            // Send the answer before the account goes: events need a signed-in member.
            await flushEvents();
            const failure = await deleteMyAccount(profile.id);
            setDeleting(false);
            if (failure) return Alert.alert(t('We couldn’t delete your account'), failure);
            router.replace('/');
          },
        },
      ],
    );
  }
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.head}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('Back')}>
          <FlipIcon name="arrow-back" size={28} color={colors.ink} />
        </Pressable>
        <Text style={styles.title}>{t('Settings')}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Row icon="edit" label={t('Edit profile')} onPress={() => router.push('/edit-profile')} />
        <Row icon="translate" label={lang === 'ar' ? 'English' : 'العربية'} onPress={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} />
        <Row icon="block" label={t('Blocked accounts')} onPress={() => router.push('/blocked')} />
        <Row icon="help-outline" label={t('Help & support')} onPress={() => router.push('/support')} />
        <Row icon="privacy-tip" label={t('Privacy policy')} onPress={() => router.push({ pathname: '/legal/[slug]', params: { slug: 'privacy' } })} />
        <Row icon="description" label={t('Terms of use')} onPress={() => router.push({ pathname: '/legal/[slug]', params: { slug: 'terms' } })} />
        {staffRole ? <PrimaryButton label={t('Admin')} onPress={() => router.push('/admin')} style={{ marginBottom: 10 }} /> : null}
        <PrimaryButton
          label={t('Log out')}
          onPress={async () => {
            await supabase.auth.signOut();
            router.replace('/');
          }}
        />
        <Pressable onPress={() => setAsking(true)} disabled={deleting} style={styles.delete} accessibilityRole="button" accessibilityLabel={t('Delete my account')}>
          <Text style={styles.deleteText}>{deleting ? t('Deleting…') : t('Delete my account')}</Text>
        </Pressable>
      </ScrollView>
      <ActionSheet
        title={asking ? t('Why are you leaving?') : null}
        showTitle
        actions={REASONS.map((r) => ({
          label: r.label,
          onPress: () => {
            track('delete_reason', { value: r.value });
            confirmDelete();
          },
        }))}
        onClose={() => setAsking(false)}
      />
    </SafeAreaView>
  );
}

function Row({ icon, label, onPress }: { icon: React.ComponentProps<typeof MaterialIcons>['name']; label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={onPress} accessibilityRole="button">
      <MaterialIcons name={icon} size={22} color={colors.ink} />
      <Text style={styles.rowText}>{label}</Text>
      <FlipIcon name="chevron-right" size={22} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingTop: 16 },
  title: { fontFamily: fonts.extraBold, fontSize: 22, color: colors.ink },
  body: { padding: 22, paddingBottom: 48 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowText: { flex: 1, fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
  delete: { alignItems: 'center', paddingVertical: 14, marginTop: 14, borderWidth: 1.5, borderColor: colors.ink, borderRadius: 14 },
  deleteText: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
});
