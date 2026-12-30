import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

export type IconName = ComponentProps<typeof Ionicons>['name'];

// Kategori kimlikleri veritabanındaki `categories` tablosuyla aynı olmalı.
export type Category = { id: string; name: string; icon: IconName; color: string };

export const categories: Category[] = [
  { id: 'all', name: 'Tümü', icon: 'apps-outline', color: '#F26B4E' },
  { id: 'study', name: 'Ders', icon: 'school-outline', color: '#5B7CFA' },
  { id: 'sport', name: 'Spor', icon: 'barbell-outline', color: '#2E9E6B' },
  { id: 'code', name: 'Kodlama', icon: 'code-slash-outline', color: '#8A5CF6' },
  { id: 'lang', name: 'Dil', icon: 'language-outline', color: '#E9A23B' },
  { id: 'book', name: 'Kitap', icon: 'book-outline', color: '#D9598B' },
];

export const categoryOf = (id: string) => categories.find((c) => c.id === id) ?? categories[0];

export const weekDays = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
