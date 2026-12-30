import type { ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { IconName } from '../../data/mock';
import { useIncomingRequests } from '../../lib/api';
import { useTheme } from '../../theme';

const tab = (title: string, icon: IconName) => ({
  title,
  tabBarIcon: ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={icon} size={size} color={color} />,
});

export default function TabsLayout() {
  const t = useTheme();
  const requests = useIncomingRequests();
  const pending = requests.data?.length ?? 0;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.textMuted,
        tabBarStyle: { backgroundColor: t.surface, borderTopColor: t.border },
        tabBarBadgeStyle: { backgroundColor: t.primary, color: t.onPrimary },
      }}
    >
      <Tabs.Screen name="index" options={tab('Bugün', 'sunny-outline')} />
      <Tabs.Screen name="discover" options={tab('Keşfet', 'compass-outline')} />
      <Tabs.Screen
        name="messages"
        options={{ ...tab('Yoldaşlar', 'chatbubbles-outline'), tabBarBadge: pending > 0 ? pending : undefined, headerShown: true, headerStyle: { backgroundColor: t.bg }, headerTitleStyle: { color: t.text }, headerShadowVisible: false, title: 'Yoldaşlar' }}
      />
      <Tabs.Screen
        name="profile"
        options={{ ...tab('Profil', 'person-outline'), headerShown: true, headerStyle: { backgroundColor: t.bg }, headerTitleStyle: { color: t.text }, headerShadowVisible: false }}
      />
    </Tabs>
  );
}
