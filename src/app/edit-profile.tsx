import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { KeyboardAvoidingView } from '@/components/keyboard-view';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { AboutYouFields } from '@/components/about-you';
import { FlipIcon } from '@/components/flip-icon';
import { Chip } from '@/components/chip';
import { BackHeader, danger, Field, formStyles, PickerSheet, PrimaryButton, SelectField, type SheetItem } from '@/components/form';
import { Avatar } from '@/components/avatar';
import { RequestCommunitySheet } from '@/components/request-community';
import { colors, fonts } from '@/constants/theme';
import { aboutColumns } from '@/lib/about-you';
import { normalizeSocial, SOCIALS } from '@/lib/social';
import { type Country, fetchCountries, fetchRegions, pinAreasFirst, topFirst } from '@/lib/regions';
import { uploadPhoto } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { Pressable } from '@/components/pressable';

const USERNAME_DAYS = 30;

type AreaRow = { id: string; name: string; governorate: string; country_code: string | null };

// Edit your own profile: username (once every 30 days), name, bio, social links.
export default function EditProfile() {
  const { session, profile, refreshProfile } = useSession();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [username, setUsername] = useState(profile?.username ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [socials, setSocials] = useState<Record<string, string>>(() => Object.fromEntries(SOCIALS.map((x) => [x.kind, profile?.[x.column] ?? ''])));
  const [creator, setCreator] = useState(Boolean((profile as { is_creator?: boolean | null } | null)?.is_creator));
  const wasCreator = Boolean((profile as { is_creator?: boolean | null } | null)?.is_creator);
  const [about, setAbout] = useState({ gender: profile?.gender ?? null, birthYear: profile?.birth_year ?? null, household: profile?.household_size ?? null, diet: profile?.diet ?? [] });
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  // Where you are: governorate and area (an approved area community). Changing it moves you to the new area's community.
  const [areas, setAreas] = useState<AreaRow[]>([]);
  const [gov, setGov] = useState<string | null>(profile?.governorate ?? null);
  const [areaName, setAreaName] = useState<string | null>(profile?.area ?? null);
  const [sheet, setSheet] = useState<{ title: string; items: SheetItem[]; footer?: { label: string; onPress: (typed?: string) => void } } | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [prefill, setPrefill] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requested, setRequested] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('communities')
      .select('id, name, governorate, country_code')
      .eq('kind', 'area')
      .eq('status', 'approved')
      .order('name')
      .then(({ data }) => setAreas((data as AreaRow[] | null) ?? []));
  }, []);
  const profileCountry = (profile as { country_code?: string | null } | null)?.country_code ?? 'EG';
  const [country, setCountry] = useState(profileCountry);
  const [countries, setCountries] = useState<Country[]>([]);
  const [regionNames, setRegionNames] = useState<string[]>([]);
  useEffect(() => {
    fetchCountries().then(setCountries, () => null);
  }, []);
  useEffect(() => {
    let live = true;
    fetchRegions(country).then((r) => live && setRegionNames(r.map((x) => x.name)), () => live && setRegionNames([]));
    return () => {
      live = false;
    };
  }, [country]);
  const inCountry = areas.filter((a) => (a.country_code ?? 'EG') === country);
  const governorates = topFirst(regionNames.length ? regionNames : [...new Set([...inCountry.map((a) => a.governorate), ...(country === profileCountry && profile?.governorate ? [profile.governorate] : [])])].sort());
  const govAreas = pinAreasFirst(inCountry.filter((a) => a.governorate === gov));
  const placeChanged = country !== profileCountry || gov !== (profile?.governorate ?? null) || areaName !== (profile?.area ?? null);

  async function pickPhoto() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, allowsEditing: true, aspect: [1, 1] });
    if (!res.canceled && res.assets[0]) setPhoto(res.assets[0]);
  }

  // A username can change once every 30 days; the database enforces it, this just explains it.
  const nextChange = profile?.username_changed_at ? new Date(Date.parse(profile.username_changed_at) + USERNAME_DAYS * 86400000) : null;
  const [now] = useState(() => Date.now());
  const locked = nextChange != null && nextChange.getTime() > now;
  const userChanged = username !== (profile?.username ?? '');
  const userValid = /^[a-z0-9._]{3,20}$/.test(username);
  const ok = name.trim().length >= 1 && (!userChanged || userValid) && Boolean(gov && areaName);
  const save = async () => {
    if (!session) return;
    if (userChanged) {
      const { data: free } = await supabase.rpc('username_available', { candidate: username });
      if (free === false) {
        setError('That username is taken. Try another one.');
        return;
      }
    }
    const links: Record<string, string | null> = {};
    for (const x of SOCIALS) {
      const v = normalizeSocial(x.kind, socials[x.kind] ?? '');
      if (v === undefined) {
        setError(`That ${x.label} link doesn’t look right. Type your username or paste your ${x.label} link.`);
        return;
      }
      links[x.column] = v;
    }
    setBusy(true);
    setError(null);
    let avatarPath: string | undefined;
    try {
      if (photo) avatarPath = await uploadPhoto(session.user.id, photo.uri, photo.mimeType ?? 'image/jpeg');
    } catch (e) {
      setBusy(false);
      // The reason is shown so a repeated failure can be reported and fixed.
      setError(`We couldn’t upload your photo (${e instanceof Error ? e.message : 'unknown error'}). Check your connection and try again.`);
      return;
    }
    const { error: saveError } = await supabase
      .from('profiles')
      .update({ ...(userChanged ? { username } : {}), display_name: name.trim(), bio: bio.trim() || null, ...links, ...(creator !== wasCreator ? { is_creator: creator } : {}), ...(avatarPath ? { avatar_path: avatarPath } : {}), ...aboutColumns(about), about_done_at: new Date().toISOString(), ...(placeChanged ? { country_code: country, governorate: gov, area: areaName, area_id: areas.find((a) => a.name === areaName && a.governorate === gov)?.id } : {}) })
      .eq('id', session.user.id);
    setBusy(false);
    if (saveError) {
      const text = `${saveError.message} ${saveError.code}`;
      setError(
        text.includes('username_change_too_soon')
          ? 'You changed your username recently. You can change it again after 30 days.'
          : saveError.code === '23505'
            ? 'That username is taken. Try another one.'
            : saveError.code === '23514'
              ? 'That username can’t be used. Try another one.'
              : 'We couldn’t save your changes. Please try again.',
      );
      return;
    }
    if (placeChanged) {
      // Leave the old area's community and join the new one (the member list follows where you live).
      const oldIds = areas.filter((a) => a.name === profile?.area && a.governorate === profile?.governorate).map((a) => a.id);
      const next = areas.find((a) => a.name === areaName && a.governorate === gov);
      if (oldIds.length) await supabase.from('community_members').delete().eq('user_id', session.user.id).in('community_id', oldIds);
      if (next) await supabase.from('community_members').upsert([{ community_id: next.id, user_id: session.user.id }], { ignoreDuplicates: true });
    }
    await refreshProfile();
    router.back();
  };

  async function removePhoto() {
    if (!session) return;
    setPhoto(null);
    if (!profile?.avatar_path) return;
    const { error: e } = await supabase.from('profiles').update({ avatar_path: null }).eq('id', session.user.id);
    if (e) return setError('We couldn’t remove your photo. Please try again.');
    await refreshProfile();
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <BackHeader title="Edit profile" />
          <Pressable style={styles.photo} onPress={pickPhoto} accessibilityRole="button" accessibilityLabel="Change photo">
            {photo ? <Image source={{ uri: photo.uri }} style={styles.preview} contentFit="cover" /> : <Avatar person={profile ? { id: profile.id, username: profile.username, display_name: profile.display_name, avatar_path: profile.avatar_path ?? null } : null} size={96} />}
            <Text style={styles.photoText}>Change photo</Text>
          </Pressable>
          {profile?.avatar_path || photo ? (
            <Pressable style={styles.removePhoto} onPress={removePhoto} accessibilityRole="button" accessibilityLabel="Remove photo">
              <Text style={styles.removePhotoText}>Remove photo</Text>
            </Pressable>
          ) : null}
          <Field label="USERNAME">
            <TextInput
              value={username}
              onChangeText={(t) => setUsername(t.toLowerCase().replace(/[^a-z0-9._]/g, ''))}
              editable={!locked}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={20}
              placeholderTextColor={colors.faint}
              style={[formStyles.input, locked && { opacity: 0.5 }]}
              accessibilityLabel="Username"
            />
          </Field>
          <Text style={[formStyles.hint, { color: userChanged && !userValid ? danger : colors.muted }]}>
            {locked
              ? `You can change your username again on ${nextChange!.toLocaleDateString()}.`
              : userChanged && !userValid
                ? '3–20 letters, numbers, . or _'
                : 'You can change your username once every 30 days.'}
          </Text>
          <Field label="NAME" required>
            <TextInput value={name} onChangeText={setName} maxLength={60} placeholderTextColor={colors.faint} style={formStyles.input} accessibilityLabel="Name" />
          </Field>
          <Field label="BIO">
            <TextInput value={bio} onChangeText={setBio} maxLength={300} multiline placeholder="Tell neighbors about your cooking" placeholderTextColor={colors.faint} style={[formStyles.input, { minHeight: 70 }]} accessibilityLabel="Bio" />
          </Field>
          {SOCIALS.map((x) => (
            <Field key={x.kind} label={x.label.toUpperCase()}>
              <TextInput value={socials[x.kind]} onChangeText={(t) => setSocials((o) => ({ ...o, [x.kind]: t }))} placeholder="Username or link" placeholderTextColor={colors.faint} autoCapitalize="none" autoCorrect={false} maxLength={200} style={formStyles.input} accessibilityLabel={x.label} />
            </Field>
          ))}
          <Text style={[formStyles.hint, { color: colors.muted }]}>Optional. Shown on your profile so neighbors can find you.</Text>
          <Field label="ARE YOU AN INFLUENCER / CREATOR?">
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Chip label="Yes" on={creator} onPress={() => setCreator(true)} />
              <Chip label="No" on={!creator} onPress={() => setCreator(false)} />
            </View>
          </Field>
          {creator && wasCreator ? (
            <Pressable style={styles.tasteRow} onPress={() => router.push('/creator-details')} accessibilityRole="button" accessibilityLabel="Your creator details">
              <Text style={styles.tasteText}>Your creator details (optional)</Text>
              <FlipIcon name="chevron-right" size={22} color={colors.muted} />
            </Pressable>
          ) : null}
          <Pressable style={styles.tasteRow} onPress={() => router.push('/food-taste')} accessibilityRole="button" accessibilityLabel="Foods you love">
            <Text style={styles.tasteText}>Foods you love (optional)</Text>
            <FlipIcon name="chevron-right" size={22} color={colors.muted} />
          </Pressable>
          <Text style={styles.aboutTitle}>ABOUT YOU (OPTIONAL)</Text>
          <AboutYouFields value={about} onChange={setAbout} />
          {countries.length > 0 ? (
            <SelectField
              label="COUNTRY"
              required
              value={countries.find((c) => c.code === country)?.name ?? 'Egypt'}
              onPress={() =>
                setSheet({
                  title: 'Country',
                  items: countries.map((c) => ({
                    label: c.name,
                    selected: c.code === country,
                    onPress: () => {
                      if (c.code === country) return;
                      setCountry(c.code);
                      setGov(null);
                      setAreaName(null);
                    },
                  })),
                })
              }
            />
          ) : null}
          <SelectField
            label="GOVERNORATE"
            required
            value={gov ?? 'Choose'}
            onPress={() =>
              setSheet({
                title: 'Governorate',
                items: governorates.map((g) => ({
                  label: g,
                  selected: g === gov,
                  onPress: () => {
                    if (g !== gov) setAreaName(null);
                    setGov(g);
                  },
                })),
              })
            }
          />
          <SelectField
            label="AREA"
            required
            disabled={!gov}
            value={areaName ?? (gov ? 'Choose' : 'Choose a governorate first')}
            onPress={() =>
              gov &&
              setSheet({
                title: 'Area',
                items: govAreas.map((a) => ({ label: a.name, selected: a.name === areaName, onPress: () => setAreaName(a.name) })),
                footer: { label: 'Can’t find your area? Request it', onPress: (n) => { setPrefill(n ?? ''); setRequestError(null); setRequestOpen(true); } },
              })
            }
          />
          <Text style={[formStyles.hint, { color: colors.muted }]}>{requested ? `Thanks! “${requested}” is waiting for approval.` : 'Can’t find your area? Tap Area, then Request it.'}</Text>
          {error ? <Text style={[formStyles.error, { backgroundColor: danger }]}>{error}</Text> : null}
          <PrimaryButton label="Save" onPress={save} busy={busy} disabled={!ok} style={{ marginTop: 8 }} />
        </ScrollView>
      </KeyboardAvoidingView>
      <PickerSheet title={sheet?.title ?? ''} items={sheet?.items ?? null} onClose={() => setSheet(null)} searchable footer={sheet?.footer} />
      <RequestCommunitySheet
        key={requestOpen ? 'open' : 'closed'}
        visible={requestOpen}
        initialName={prefill}
        existing={govAreas}
        onUseExisting={(id) => {
          setRequestOpen(false);
          const a = govAreas.find((x) => x.id === id);
          if (a) setAreaName(a.name);
        }}
        kindLabel="area"
        where={gov ?? ''}
        busy={requestBusy}
        error={requestError}
        onSubmit={async (n) => {
          if (!session || !gov) return;
          setRequestBusy(true);
          setRequestError(null);
          const { error: reqError } = await supabase
            .from('communities')
            .insert({ name: n, kind: 'area', governorate: gov, area: n, requested_by: session.user.id, status: 'pending', country_code: country });
          setRequestBusy(false);
          if (reqError?.code === '23505') return setRequestError('That community already exists or is waiting for approval. Search for it above.');
          if (reqError) return setRequestError('We couldn’t send your request. Check your connection and try again.');
          setRequested(n);
          setRequestOpen(false);
        }}
        onClose={() => setRequestOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  body: { padding: 22, gap: 14 },
  photo: { alignItems: 'center', gap: 8 },
  preview: { width: 96, height: 96, borderRadius: 48 },
  removePhoto: { alignSelf: 'center', paddingVertical: 6, marginBottom: 6 },
  removePhotoText: { fontFamily: fonts.bold, fontSize: 14, color: colors.navy },
  photoText: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink },
  tasteRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1.5, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, marginTop: 6 },
  tasteText: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink },
  aboutTitle: { fontFamily: fonts.extraBold, fontSize: 12, letterSpacing: 1, color: colors.muted, marginTop: 6 },
});
