import { useSyncExternalStore } from 'react';

// Tema seçimi: <html data-theme="id"> (renk/yazı tipi blokları theme/themes.css'te), <html data-cb="…"> (onay kutusu biçimi), <html data-fx="on|off"> (parıltı/tarama efektleri).
// Koyu/açık mod ayrıdır (mevcut düğme, `.light-theme` sınıfı): her tema ikisini de tanımlar. "default" = bugünkü görünüm (data-theme yok).

export type CheckStyle = 'round' | 'chamfer' | 'glass' | 'bracket' | 'ink';
export interface ThemeDef {
  id: string; name: string; hint: string; fonts: string; cb: CheckStyle; cbLabel: string; fx: string;
  /** zemin, panel, metin, vurgu: önizleme renkleri */
  d: [string, string, string, string]; l: [string, string, string, string];
}

export const THEMES: ThemeDef[] = [
  { id: 'default', name: 'Mevcut tema', hint: 'Şimdiye kadarki görünüm', fonts: 'Inter', cb: 'round', cbLabel: 'yuvarlak kutu', fx: 'yok', d: ['#121214', '#18181b', '#f4f4f5', '#6366f1'], l: ['#f8fafc', '#ffffff', '#0f172a', '#4f46e5'] },
  { id: 'ember', name: 'Ember', hint: 'Sıcak koyu zemin, turuncu vurgu; krem açık mod', fonts: 'Inter + JetBrains Mono', cb: 'round', cbLabel: 'yumuşak yuvarlak kutu', fx: 'yok', d: ['#1f1d19', '#26231e', '#f1ece0', '#e8a65d'], l: ['#f7f3ea', '#fffdf8', '#2a251c', '#c77a1e'] },
  { id: 'cyberpunk', name: 'Cyberpunk', hint: 'Neon cyan ve magenta; açık modda lavanta zemin', fonts: 'Orbitron başlık, Rajdhani gövde', cb: 'chamfer', cbLabel: 'kırık köşeli kutu', fx: 'neon parıltı (açıkta sert gölge)', d: ['#0a0a12', '#12121f', '#e6f7ff', '#00f0ff'], l: ['#f3f0ff', '#ffffff', '#1a1033', '#d4006a'] },
  { id: 'night', name: 'Digital night', hint: 'Derin lacivert, elektrik mavisi; açık modda soğuk beyaz', fonts: 'Space Grotesk + IBM Plex Mono', cb: 'glass', cbLabel: 'cam halkalı kutu', fx: 'hafif parıltı', d: ['#070b14', '#0d1424', '#cfe0ff', '#4da3ff'], l: ['#eef3fb', '#ffffff', '#0b1b33', '#2563eb'] },
];

const KEY = 'app-theme-id-v1', FXKEY = 'app-theme-fx-v1';
const subs = new Set<() => void>();
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* yoksay */ } };
const isNative = (): boolean => { try { return !!(window as any).Capacitor?.isNativePlatform?.(); } catch { return false; } };

let themeId: string = THEMES.some(t => t.id === read(KEY)) ? (read(KEY) as string) : 'default';
// Efektler telefonda varsayılan kapalı (pil/performans); masaüstünde açık. Kullanıcı seçimi her zaman önceliklidir.
let fx: boolean = read(FXKEY) === null ? !isNative() : read(FXKEY) === '1';

const apply = () => {
  const el = document.documentElement, t = THEMES.find(x => x.id === themeId) || THEMES[0];
  if (t.id === 'default') el.removeAttribute('data-theme'); else el.setAttribute('data-theme', t.id);
  el.setAttribute('data-cb', t.cb);
  el.setAttribute('data-fx', fx ? 'on' : 'off');
};
const emit = () => subs.forEach(f => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** Uygulama açılırken (ilk çizimden önce) çağrılır: seçili temayı uygular, çakışma/yanıp sönme olmaz. */
export const initTheme = () => { try { apply(); } catch { /* yoksay */ } };
export const getThemeId = () => themeId;
export const setThemeId = (id: string) => { if (!THEMES.some(t => t.id === id)) return; themeId = id; write(KEY, id); apply(); emit(); };
export const getFx = () => fx;
export const setFx = (v: boolean) => { fx = v; write(FXKEY, v ? '1' : '0'); apply(); emit(); };
export const useThemeId = (): string => useSyncExternalStore(subscribe, getThemeId, getThemeId);
export const useFx = (): boolean => useSyncExternalStore(subscribe, getFx, getFx);
