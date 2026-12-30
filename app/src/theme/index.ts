import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

const light = {
  bg: '#FAF8F6',
  surface: '#FFFFFF',
  surfaceAlt: '#F3EFEB',
  text: '#1F1B18',
  textSecondary: '#6B635D',
  textMuted: '#A39B94',
  border: '#E8E2DC',
  primary: '#F26B4E',
  onPrimary: '#FFFFFF',
  primarySoft: '#FDE7E1',
  success: '#2E9E6B',
  successSoft: '#DDF3E8',
  danger: '#D14343',
};

const dark: typeof light = {
  bg: '#141210',
  surface: '#1E1B19',
  surfaceAlt: '#282421',
  text: '#F5F1ED',
  textSecondary: '#B5ADA6',
  textMuted: '#7D756F',
  border: '#332E2B',
  primary: '#FF7F63',
  onPrimary: '#1F1B18',
  primarySoft: '#3A231D',
  success: '#5FCB98',
  successSoft: '#1C3329',
  danger: '#FF6B6B',
};

export type Theme = typeof light;

export type ThemeMode = 'system' | 'light' | 'dark';

export const useThemeMode = create<{ mode: ThemeMode; setMode: (m: ThemeMode) => void }>()(
  persist(
    (set) => ({ mode: 'system', setMode: (mode) => set({ mode }) }),
    { name: 'theme-mode', storage: createJSONStorage(() => AsyncStorage) },
  ),
);

export function useIsDark(): boolean {
  const system = useColorScheme();
  const mode = useThemeMode((s) => s.mode);
  return mode === 'system' ? system === 'dark' : mode === 'dark';
}

export function useTheme(): Theme {
  return useIsDark() ? dark : light;
}

export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
