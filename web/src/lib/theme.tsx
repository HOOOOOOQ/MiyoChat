'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { THEME_STORAGE_KEY } from './config';

// ---------------------------------------------------------------------------
// Tema web: 21 set token CSS (themes.generated.css) diterapkan lewat
// data-theme pada <html>, disimpan di localStorage, dengan mode awal mengikuti
// prefers-color-scheme. Default: 'liquid-glass' (tema brand MiyoChat).
// ---------------------------------------------------------------------------

export const THEMES = [
  { id: 'liquid-glass', name: 'Liquid Glass', mode: 'dark', swatch: ['#8B7BFF', '#4F7DFF'] },
  { id: 'manga', name: 'Manga', mode: 'light', swatch: ['#141414', '#F4F1EA'] },
  { id: 'whatsapp-green', name: 'WhatsApp Green', mode: 'light', swatch: ['#1DA851', '#D9FDD3'] },
  { id: 'cyberpunk', name: 'Cyberpunk', mode: 'dark', swatch: ['#FF2E97', '#00E5FF'] },
  { id: 'minimal-white', name: 'Minimal White', mode: 'light', swatch: ['#2563EB', '#F1F3F7'] },
  { id: 'amoled-dark', name: 'AMOLED Dark', mode: 'dark', swatch: ['#1DB954', '#000000'] },
  { id: 'anime', name: 'Anime', mode: 'light', swatch: ['#FF5FA2', '#FFEFF7'] },
  { id: 'sakura-pink', name: 'Sakura Pink', mode: 'light', swatch: ['#EC4899', '#FFEAF2'] },
  { id: 'glassmorphism', name: 'Glassmorphism', mode: 'light', swatch: ['#6D5BFF', '#E4EEFF'] },
  { id: 'aurora', name: 'Aurora', mode: 'dark', swatch: ['#2EE6B8', '#6D5BFF'] },
  { id: 'material-you', name: 'Material You', mode: 'light', swatch: ['#6750A4', '#EADDFF'] },
  { id: 'retro-90s', name: 'Retro 90s', mode: 'light', swatch: ['#0F8B8D', '#FDF6E3'] },
  { id: 'pixel-art', name: 'Pixel Art', mode: 'dark', swatch: ['#7CE38B', '#221E3D'] },
  { id: 'neon-blue', name: 'Neon Blue', mode: 'dark', swatch: ['#2FA8FF', '#7C5CFF'] },
  { id: 'cyber-glass', name: 'Cyber Glass', mode: 'dark', swatch: ['#00E5FF', '#FF2E97'] },
  { id: 'ocean', name: 'Ocean', mode: 'light', swatch: ['#0E7490', '#D6EEFF'] },
  { id: 'sunset', name: 'Sunset', mode: 'dark', swatch: ['#FF8A5B', '#FF4D8D'] },
  { id: 'amoled-purple', name: 'AMOLED Purple', mode: 'dark', swatch: ['#A855F7', '#7C3AED'] },
  { id: 'luxury-gold', name: 'Luxury Gold', mode: 'dark', swatch: ['#D4AF37', '#B8860B'] },
  { id: 'holographic', name: 'Holographic', mode: 'light', swatch: ['#F472B6', '#60A5FA'] },
  { id: 'midnight', name: 'Midnight', mode: 'dark', swatch: ['#5B8CFF', '#3B63D9'] }
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

type ThemeContextValue = {
  theme: ThemeId;
  setTheme: (id: ThemeId) => void;
  reducedMotion: boolean;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredTheme(): ThemeId {
  if (typeof window === 'undefined') return 'liquid-glass';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored && THEMES.some((t) => t.id === stored)) return stored as ThemeId;
  } catch {
    /* localStorage bisa diblokir */
  }
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return prefersDark ? 'liquid-glass' : 'holographic';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>('liquid-glass');
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const initial = readStoredTheme();
    setThemeState(initial);
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(media.matches);
    const listener = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = THEMES.find((t) => t.id === theme);
    document.documentElement.style.colorScheme = meta?.mode === 'dark' ? 'dark' : 'light';
  }, [theme]);

  const setTheme = useCallback((id: ThemeId) => {
    setThemeState(id);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, id);
    } catch {
      /* abaikan */
    }
  }, []);

  const value = useMemo(() => ({ theme, setTheme, reducedMotion }), [theme, setTheme, reducedMotion]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme harus dipakai di dalam <ThemeProvider>');
  return context;
}
