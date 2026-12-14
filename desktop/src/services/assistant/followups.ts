// Takip edilen işler: "başkasından/bir şeyden dönüş bekleyen" ya da belli bir aşamada durmuş işler. Kayıt: Sistem/Takip.md (her iş bir satır, görev kutusu YOK:
// `- [ ]` yazılsaydı Görevler ve Kanban bunları kendi görevi sanıp kart yapardı). Satır biçimi:
//   - Teklif onayı | kim:Ahmet | proje:Datahub | neden:onay | basla:2026-12-10 | kontrol:2026-12-14 | durum:bekliyor | id:f1a2b3
// Rapor, hatırlatma ve öneri mantığı burada saf fonksiyonlardır (ağ/arayüz yok): ayrı ayrı test edilebilir.

export const FOLLOW_PATH = 'Sistem/Takip.md';
export type FollowStatus = 'bekliyor' | 'geldi' | 'vazgecildi';
export interface Followup {
  id: string; baslik: string; kim?: string; proje?: string; neden?: string;
  basla: string; kontrol?: string; durum: FollowStatus; kapandi?: string; kaynak?: string;
}
export const NEDENLER = ['müşteri dönüşü', 'onay', 'ödeme', 'teslimat', 'bilgi/dosya', 'başkasının işi', 'kendi bekleme noktam'] as const;

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s: string): Date | null => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); if (!m) return null; const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getMonth() === +m[2] - 1 ? d : null; };
export const addDays = (s: string, n: number): string => { const d = parseYmd(s) || new Date(); d.setDate(d.getDate() + n); return ymd(d); };
export const daysBetween = (a: string, b: string): number => { const x = parseYmd(a), y = parseYmd(b); return x && y ? Math.round((y.getTime() - x.getTime()) / 86400000) : 0; };
export const fold = (s: string) => s.replace(/[İIı]/g, 'i').toLowerCase().replace(/ç/g, 'c').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ü/g, 'u');
const clean = (s: string) => s.replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
export const newFollowId = () => `f${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 5)}`;

const HEADER = `# Takip edilen işler

Bu not Asistan > Takip sekmesi tarafından yönetilir. Her iş bir satırdır; elle düzenleyebilirsiniz.
Biçim: \`- Başlık | kim:… | proje:… | neden:… | basla:YYYY-AA-GG | kontrol:YYYY-AA-GG | durum:bekliyor|geldi|vazgecildi | id:…\`

`;

export const parseFollowups = (content: string | undefined): Followup[] => {
  const out: Followup[] = [];
  for (const raw of (content || '').split('\n')) {
    const l = raw.replace(/\r$/, '');
    if (!/^\s*-\s+\S/.test(l) || !l.includes('|') && !/durum:/.test(l)) continue;
    const parts = l.replace(/^\s*-\s+/, '').split('|').map(s => s.trim());
    const baslik = clean(parts[0] || ''); if (!baslik) continue;
    const f: Followup = { id: '', baslik, basla: ymd(new Date()), durum: 'bekliyor' };
    for (const p of parts.slice(1)) {
      const m = /^([a-z]+)\s*:\s*(.*)$/i.exec(p); if (!m) continue;
      const k = m[1].toLowerCase(), v = clean(m[2]);
      if (k === 'kim' && v) f.kim = v; else if (k === 'proje' && v) f.proje = v; else if (k === 'neden' && v) f.neden = v;
      else if (k === 'basla' && parseYmd(v)) f.basla = v; else if (k === 'kontrol' && parseYmd(v)) f.kontrol = v;
      else if (k === 'kapandi' && parseYmd(v)) f.kapandi = v; else if (k === 'kaynak' && v) f.kaynak = v; else if (k === 'id' && v) f.id = v;
      else if (k === 'durum' && (v === 'bekliyor' || v === 'geldi' || v === 'vazgecildi')) f.durum = v;
    }
    if (!f.id) f.id = newFollowId();
    out.push(f);
  }
  return out;
};

const line = (f: Followup) => ['- ' + clean(f.baslik), f.kim && `kim:${clean(f.kim)}`, f.proje && `proje:${clean(f.proje)}`, f.neden && `neden:${clean(f.neden)}`, `basla:${f.basla}`, f.kontrol && `kontrol:${f.kontrol}`, `durum:${f.durum}`, f.kapandi && `kapandi:${f.kapandi}`, f.kaynak && `kaynak:${clean(f.kaynak)}`, `id:${f.id}`].filter(Boolean).join(' | ');
export const serializeFollowups = (items: Followup[]): string => HEADER + items.map(line).join('\n') + (items.length ? '\n' : '');

export const addFollowup = (items: Followup[], p: Partial<Followup> & { baslik: string }, now = new Date()): Followup[] => {
  const baslik = clean(p.baslik).slice(0, 140); if (!baslik) return items;
  const f: Followup = { id: newFollowId(), baslik, basla: p.basla && parseYmd(p.basla) ? p.basla : ymd(now), durum: 'bekliyor', kim: p.kim?.trim() || undefined, proje: p.proje?.trim() || undefined, neden: p.neden?.trim() || undefined, kontrol: p.kontrol && parseYmd(p.kontrol) ? p.kontrol : undefined, kaynak: p.kaynak };
  return [...items, f];
};
export const patchFollowup = (items: Followup[], id: string, patch: Partial<Followup>): Followup[] => items.map(f => (f.id === id ? { ...f, ...patch } : f));
export const closeFollowup = (items: Followup[], id: string, durum: 'geldi' | 'vazgecildi', today: string): Followup[] => patchFollowup(items, id, { durum, kapandi: today });
export const postpone = (items: Followup[], id: string, days: number, today: string): Followup[] => patchFollowup(items, id, { kontrol: addDays(today, days) });
export const isOpen = (f: Followup) => f.durum === 'bekliyor';
export const daysWaiting = (f: Followup, today: string) => Math.max(0, daysBetween(f.basla, today));

export type Tone = 'bugun' | 'gecikti' | 'yakinda' | 'bekliyor';
/** Kontrol tarihi bugünse "bugun", geçmişse "gecikti", 3 gün içindeyse "yakinda". Tarihi olmayan iş 7 günü geçince "gecikti" (yanıt gelmedi) sayılır. */
export const classify = (f: Followup, today: string): { tone: Tone; late: number } => {
  if (f.kontrol) {
    const d = daysBetween(today, f.kontrol);
    if (d < 0) return { tone: 'gecikti', late: -d };
    if (d === 0) return { tone: 'bugun', late: 0 };
    if (d <= 3) return { tone: 'yakinda', late: 0 };
    return { tone: 'bekliyor', late: 0 };
  }
  const w = daysWaiting(f, today);
  return w >= 7 ? { tone: 'gecikti', late: w } : { tone: 'bekliyor', late: 0 };
};

export interface ReportRow { id: string; baslik: string; alt: string; tone: Tone }
export interface ReportSection { key: Tone | 'haftalik'; baslik: string; rows: ReportRow[] }
export interface Report { ymd: string; open: number; counts: { bugun: number; gecikti: number; yakinda: number }; sections: ReportSection[]; haftalik?: Weekly; title: string; body: string; empty: boolean }
export interface Weekly { kapanan: Followup[]; vazgecilen: number; bekleyen: number; enUzun: { f: Followup; gun: number }[] }

const who = (f: Followup) => [f.kim, f.proje && `(${f.proje})`].filter(Boolean).join(' ');
const rowOf = (f: Followup, today: string): ReportRow => {
  const c = classify(f, today), w = daysWaiting(f, today);
  const alt = c.tone === 'gecikti' ? (f.kontrol ? `${c.late} gün gecikti · ${w} gündür bekliyor` : `${w} gündür yanıt yok`) : c.tone === 'bugun' ? `bugün kontrol · ${w} gündür bekliyor` : c.tone === 'yakinda' ? `${daysBetween(today, f.kontrol || today)} gün sonra kontrol` : `${w} gündür bekliyor`;
  return { id: f.id, baslik: [who(f), f.baslik].filter(Boolean).join(' · '), alt, tone: c.tone };
};

export const buildWeekly = (items: Followup[], now: Date): Weekly => {
  const today = ymd(now), from = addDays(today, -7);
  const closed = items.filter(f => f.durum !== 'bekliyor' && f.kapandi && f.kapandi >= from);
  const open = items.filter(isOpen);
  return {
    kapanan: closed.filter(f => f.durum === 'geldi'), vazgecilen: closed.filter(f => f.durum === 'vazgecildi').length, bekleyen: open.length,
    enUzun: open.map(f => ({ f, gun: daysWaiting(f, today) })).sort((a, b) => b.gun - a.gun).slice(0, 3),
  };
};

/** Sabah raporu. Pazartesi haftalık özet de eklenir. `onlyDue`: yalnız kontrol günü gelen/geciken iş varsa rapor üretir. */
export const buildReport = (items: Followup[], now: Date, opts: { onlyDue?: boolean; forceWeekly?: boolean } = {}): Report => {
  const today = ymd(now), open = items.filter(isOpen);
  const rows = (t: Tone) => open.filter(f => classify(f, today).tone === t);
  const bugun = rows('bugun'), gecikti = rows('gecikti').sort((a, b) => classify(b, today).late - classify(a, today).late), yakinda = rows('yakinda').sort((a, b) => (a.kontrol || '').localeCompare(b.kontrol || ''));
  const counts = { bugun: bugun.length, gecikti: gecikti.length, yakinda: yakinda.length };
  const sections: ReportSection[] = [];
  if (gecikti.length) sections.push({ key: 'gecikti', baslik: 'Geciken', rows: gecikti.map(f => rowOf(f, today)) });
  if (bugun.length) sections.push({ key: 'bugun', baslik: 'Bugün kontrol edilecek', rows: bugun.map(f => rowOf(f, today)) });
  if (yakinda.length) sections.push({ key: 'yakinda', baslik: 'Yakında (3 gün içinde)', rows: yakinda.map(f => rowOf(f, today)) });
  const rest = open.length - bugun.length - gecikti.length - yakinda.length;
  const weekly = (now.getDay() === 1 || opts.forceWeekly) ? buildWeekly(items, now) : undefined;
  const due = counts.bugun + counts.gecikti;
  const empty = open.length === 0 || (!!opts.onlyDue && due === 0 && !weekly);
  const parts = [counts.gecikti && `${counts.gecikti} gecikmiş`, counts.bugun && `${counts.bugun} bugün kontrol`, counts.yakinda && `${counts.yakinda} yakında`].filter(Boolean).join(', ');
  const first = (gecikti[0] || bugun[0]);
  const title = `Takip: ${open.length} iş bekliyor${due ? ` · ${due} ilgilenmeli` : ''}`;
  const body = [parts || (rest ? `${rest} iş sessizce bekliyor` : ''), first ? `${who(first) ? who(first) + ': ' : ''}${first.baslik}` : '', rest && parts ? `+${rest} diğer` : ''].filter(Boolean).join(' · ').slice(0, 160);
  return { ymd: today, open: open.length, counts, sections, haftalik: weekly, title, body, empty };
};

// ---------------------------------------------------------------- notlardan öneri
export interface Suggestion { key: string; baslik: string; kim?: string; proje?: string; path: string; satir: string }
const PATTERNS: RegExp[] = [
  /\b(donus|cevap|yanit|onay|teyit|haber|imza|odeme|erisim|yetki|dosya|veri)\w*\b[^.]{0,45}\b(bekl\w+|gelecek|gelmedi|gelmeli)/,
  /\b(bekliyorum|bekliyoruz|bekleniyor|bekletiyor|beklemedeyiz|beklemedeyim)\b/,
  /\b\w+(den|dan|ten|tan)\b[^.]{0,40}\bbekl\w+/,
];
const SKIP_DIR = /^(Sistem|Hatırlatmalar|Kütüphane|Ekler|\.)/;
const tokens = (s: string) => new Set(fold(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2));
const similar = (a: string, b: string) => { const A = tokens(a), B = tokens(b); if (!A.size || !B.size) return false; let n = 0; A.forEach(w => { if (B.has(w)) n++; }); return n / Math.min(A.size, B.size) >= 0.6; };
const titleOf = (raw: string): string => raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[^\]]\]\s*)?/, '').replace(/\[[^\]]*\]/g, ' ').replace(/#[\wçğıöşüÇĞİÖŞÜ-]+/g, ' ').replace(/[*_=`>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100);
const projectOf = (path: string): string | undefined => {
  const seg = path.split('/'), i = seg.findIndex(s => s.toLowerCase() === 'projeler');
  if (i < 0 || i >= seg.length - 1) return undefined;
  return seg.length - 1 === i + 1 ? seg[i + 1].replace(/\.md$/i, '') : seg[i + 1];
};
export const suggestionKey = (path: string, title: string) => `${path}|${fold(title).slice(0, 60)}`;

/** Notlardaki "dönüş bekleniyor / onay bekliyorum / X'ten cevap bekle…" cümlelerini ve `[~]` (beklemede) görevleri takip önerisi olarak çıkarır. */
export const suggestFromNotes = (files: Record<string, string>, items: Followup[], dismissed: Set<string>, max = 10): Suggestion[] => {
  const out: Suggestion[] = [], seen = new Set<string>(), openTitles = items.map(f => f.baslik);
  const paths = Object.keys(files).filter(p => /\.md$/i.test(p) && !SKIP_DIR.test(p) && !p.split('/').some(s => s.startsWith('.')));
  const dateOf = (p: string) => (/Günlükler\/(\d{4}-\d{2}-\d{2})/.exec(p) || [])[1] || '';
  paths.sort((a, b) => dateOf(b).localeCompare(dateOf(a)) || a.localeCompare(b));
  for (const path of paths) {
    let fence = false;
    for (const raw of (files[path] || '').split('\n')) {
      if (/^\s*```/.test(raw)) { fence = !fence; continue; }
      if (fence || /^\s*#{1,6}\s/.test(raw) || raw.length < 12 || raw.length > 260) continue;
      const f = fold(raw), explicit = /^\s*[-*+]\s+\[[~bp]\]\s+\S/i.test(raw);
      if (!explicit && !PATTERNS.some(r => r.test(f))) continue;
      if (/^\s*[-*+]\s+\[[xX]\]/.test(raw)) continue; // bitmiş görev
      const baslik = titleOf(raw); if (baslik.length < 8) continue;
      const key = suggestionKey(path, baslik);
      if (seen.has(key) || dismissed.has(key) || openTitles.some(t => similar(t, baslik))) continue;
      seen.add(key);
      const km = /([A-ZÇĞİÖŞÜ][\wçğıöşüÇĞİÖŞÜ]{1,20})['’]?(?:den|dan|ten|tan)\b/.exec(raw);
      out.push({ key, baslik, kim: km?.[1], proje: projectOf(path), path, satir: raw.trim().slice(0, 140) });
      if (out.length >= max) return out;
    }
  }
  return out;
};

// ---------------------------------------------------------------- hızlı ekleme çözümleyici
const GUNLER = ['pazar', 'pazartesi', 'sali', 'carsamba', 'persembe', 'cuma', 'cumartesi'];
/** "Ahmet'ten teklif onayı, perşembe" → { baslik: "teklif onayı", kim: "Ahmet", kontrol: <perşembe> } . Tarih sözcükleri başlıktan çıkarılır. */
export const parseQuick = (text: string, now = new Date()): { baslik: string; kim?: string; kontrol?: string } => {
  let t = clean(text).replace(/^(bekliyorum|bekle)\s*[:,-]?\s*/i, ''), kontrol: string | undefined;
  const today = ymd(now), take = (re: RegExp, fn: (m: RegExpExecArray) => string | undefined): boolean => {
    const m = re.exec(fold(t)); if (!m) return false;
    const v = fn(m); if (v === undefined) return false;
    kontrol = v; t = clean((t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/[,;]\s*$/, '')); return true;
  };
  take(/\b(\d{4}-\d{2}-\d{2})\b/, m => (parseYmd(m[1]) ? m[1] : undefined))
    || take(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/, m => { const d = +m[1], mo = +m[2]; let y = m[3] ? +m[3] : now.getFullYear(); if (y < 100) y += 2000; const s = `${y}-${pad(mo)}-${pad(d)}`; if (!parseYmd(s)) return undefined; return !m[3] && s < today ? `${y + 1}-${pad(mo)}-${pad(d)}` : s; })
    || take(/\b(\d{1,2})\s*gun\s*sonra\b/, m => addDays(today, +m[1]))
    || take(/\bhaftaya\b/, () => addDays(today, 7))
    || take(/\b(obur gun|ertesi gun)\b/, () => addDays(today, 2))
    || take(/\byarin\b/, () => addDays(today, 1))
    || take(/\bbugun\b/, () => today)
    || take(new RegExp('\\b(' + GUNLER.join('|') + ')(?:ye|ya|e|a)?\\b'), m => { const idx = GUNLER.indexOf(m[1]); let n = (idx - now.getDay() + 7) % 7; if (n === 0) n = 7; return addDays(today, n); });
  const km = /([A-ZÇĞİÖŞÜ][\wçğıöşüÇĞİÖŞÜ]{1,20})['’]?(?:den|dan|ten|tan)\b\s*/.exec(t);
  let kim: string | undefined;
  if (km) { kim = km[1]; t = clean(t.slice(0, km.index) + ' ' + t.slice(km.index + km[0].length)); }
  t = t.replace(/^[,;:\-\s]+|[,;:\-\s]+$/g, '').replace(/\s+(bekliyorum|bekleniyor)$/i, '');
  const baslik = t || clean(text);
  return { baslik: baslik.charAt(0).toLocaleUpperCase('tr-TR') + baslik.slice(1), kim, kontrol };
};

// ---------------------------------------------------------------- müşteri eşlemesi ve takvim aralığı
/** Müşteriler/<Müşteri>/Projeler/<Proje>.md (ya da Projeler/<Proje>/…) yollarından proje → müşteri eşlemesi (küçük harfli proje adı anahtar). */
export const clientMap = (paths: string[]): Map<string, string> => {
  const m = new Map<string, string>();
  for (const p of paths) {
    const seg = p.split('/'), i = seg.findIndex(s => s.toLowerCase() === 'projeler');
    if (i < 1 || i >= seg.length - 1 || /^müşteriler$/i.test(seg[i - 1])) continue;
    const proje = seg.length - 1 === i + 1 ? seg[i + 1].replace(/\.md$/i, '') : seg[i + 1];
    if (proje) m.set(fold(proje), seg[i - 1]);
  }
  return m;
};
/** Kontrol tarihi [from, to] (YYYY-AA-GG, uçlar dahil) aralığında olan açık işler, tarihe göre. */
export const checksInRange = (items: Followup[], from: string, to: string): Followup[] =>
  items.filter(f => isOpen(f) && f.kontrol && f.kontrol >= from && f.kontrol <= to).sort((a, b) => (a.kontrol || '').localeCompare(b.kontrol || ''));
