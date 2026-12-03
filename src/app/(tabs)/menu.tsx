import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CompetitionView } from '@/components/competition-view';
import { ui } from '@/constants/theme';

// The second tab. tabkheen A is a social app: this tab is the Competition (countdown, likes and the communities' ranking).
export default function CompetitionTab() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: ui.page }} edges={['top']}>
      <StatusBar style="dark" />
      <CompetitionView />
    </SafeAreaView>
  );
}
