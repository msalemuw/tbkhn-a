import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackHeader } from '@/components/form';
import { Text } from '@/components/text';
import { colors, fonts, ui } from '@/constants/theme';
import { type CompetitionRules, fetchCompetitionRules } from '@/lib/competition';
import { lang, t } from '@/lib/i18n';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });

// The official rules of one competition. Every line comes from what the owner wrote in the admin page; empty fields are not shown.
export default function CompetitionRulesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [rules, setRules] = useState<CompetitionRules | null | undefined>(undefined);

  useEffect(() => {
    (id ? fetchCompetitionRules(id) : Promise.resolve(null)).then(setRules, () => setRules(null));
  }, [id]);

  const text = rules ? (lang === 'ar' ? rules.rules_ar ?? rules.rules_en : rules.rules_en ?? rules.rules_ar) : null;
  const rows: { label: string; value: string; verbatim?: boolean }[] = rules
    ? [
        { label: t('Starts'), value: day(rules.starts_at) },
        { label: t('Ends'), value: day(rules.ends_at) },
        ...(rules.results_at ? [{ label: t('Winners announced'), value: day(rules.results_at) }] : []),
        ...(rules.min_age ? [{ label: t('Minimum age to win'), value: `${rules.min_age}`, verbatim: true }] : []),
        ...(rules.prize ? [{ label: t('Prize'), value: rules.prize, verbatim: true }] : []),
        ...(rules.contact ? [{ label: t('How winners are contacted'), value: rules.contact, verbatim: true }] : []),
        ...(rules.organizer ? [{ label: t('Organizer'), value: rules.organizer, verbatim: true }] : []),
      ]
    : [];

  return (
    <SafeAreaView style={styles.screen}>
      <BackHeader title={t('Competition rules')} />
      {rules === undefined ? (
        <ActivityIndicator color={ui.deepTeal} style={{ marginTop: 40 }} />
      ) : !rules ? (
        <Text style={styles.empty}>{t('The rules are not available right now.')}</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <Text verbatim style={styles.name}>{rules.name}</Text>
          {rows.map((r) => (
            <View key={r.label} style={styles.row}>
              <Text style={styles.label}>{r.label}</Text>
              <Text verbatim={r.verbatim} style={styles.value}>{r.value}</Text>
            </View>
          ))}
          {text ? <Text verbatim style={styles.rules}>{text}</Text> : null}
          <Text style={styles.apple}>{t('Apple is not a sponsor of, and is not involved in, this competition.')}</Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ui.page },
  body: { padding: 22, paddingBottom: 48 },
  name: { fontFamily: fonts.extraBold, fontSize: 22, color: colors.ink, marginBottom: 14 },
  row: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  label: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.muted, marginBottom: 2 },
  value: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.ink, lineHeight: 22 },
  rules: { fontFamily: fonts.regular, fontSize: 15, color: colors.ink, lineHeight: 23, marginTop: 18 },
  apple: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.muted, marginTop: 24, lineHeight: 18 },
  empty: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 22 },
});
