// ProTracker eşitlemesi için güvenlik katmanı. Yönetici (admin) yetkisi gelince kaynak herkesin işini döndürebilir; bu dosya "yalnız bana atananlar" kuralını, ani artış / ilk yazma
// onayını ve yanlış gelen işlerin temizliğini saf fonksiyonlarla yapar (ağ/arayüz yok: ayrı ayrı test edilebilir).
import type { RawRow, Mapping, SourceCfg, RowFilter } from './assignedTasks';
import { applyFilter, cellHas, foldName } from './assignedTasks';


/** Atanan sütununda takma adlardan biri geçen satırlar. */
export const applyMine = (rows: RawRow[], column: string | undefined, aliases: string[]): RawRow[] => {
  const al = aliases.map(a => a.trim()).filter(a => a.length >= 2);
  if (!column || !al.length) return rows;
  return rows.filter(r => al.some(a => cellHas(String(r[column] || ''), a)));
};

export type Identity = 'kimlik' | 'filtre' | 'yok';
/** Kaynak satırlarından "benim" olanları seçer. Kimlik (takma adlar + atanan sütunu) ya da elle konmuş satır filtresi yoksa identity="yok": çekme bu kaynağa YAZMAZ. */
export const selectMine = (rows: RawRow[], mapping: Mapping, src: { filter?: RowFilter }, me: string[]): { rows: RawRow[]; identity: Identity } => {
  const f = applyFilter(rows, src.filter);
  const hasFilter = !!(src.filter && src.filter.column && src.filter.contains.trim());
  const al = me.map(a => a.trim()).filter(a => a.length >= 2);
  if (al.length && mapping.assignee) return { rows: applyMine(f, mapping.assignee, al), identity: 'kimlik' };
  if (hasFilter) return { rows: f, identity: 'filtre' };
  return { rows: f, identity: 'yok' };
};

const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(16); };
/** Kaynak + kimlik ayarlarının imzası: değişirse (adres, filtre, atanan sütunu, takma adlar) yeni ayar sayılır ve yeniden onay istenir. */
export const sigOf = (src: Pick<SourceCfg, 'url' | 'team' | 'method' | 'body' | 'filter'>, mapping: Mapping, me: string[]): string =>
  hash(JSON.stringify([src.url, src.team || '', src.method || '', src.body || '', src.filter || null, mapping.assignee || '', me.map(foldName).filter(Boolean).sort()]));

export const SPIKE_ADD = 25; // önceki onaylı sayıya göre en az bu kadar VE iki kat artış = ani artış
export type GateWhy = 'ilk' | 'artis';
/** Yazmadan önce kapı: ayar yeni/değişmişse "ilk" (önizleme ve onay), onaylı sayıya göre ani artış varsa "artis". Sorun yoksa null. */
export const gateCheck = (approved: { sig: string; count: number } | undefined, sig: string, n: number): { why: GateWhy; prev?: number } | null => {
  if (!approved || approved.sig !== sig) return { why: 'ilk' };
  if (n >= approved.count + SPIKE_ADD && n >= approved.count * 2) return { why: 'artis', prev: approved.count };
  return null;
};

// ---------------------------------------------------------------- temizlik
export interface ForeignLine { path: string; lineIdx: number; id: string; text: string }
const TASK_LINE = /^\s*[-*+]\s+\[[ xX/]\]\s+/;
/** Eşitlemenin yazdığı satırlar: görev kutusu + [kaynak:ID] + [kdurum:…] (alışveriş notlarındaki "[kaynak: …]" bununla karışmaz). Yalnız Atananlar/ ve müşteri Projeler/ notları taranır. */
export const syncedLines = (files: Record<string, string>): ForeignLine[] => {
  const out: ForeignLine[] = [];
  for (const [path, content] of Object.entries(files)) {
    if (!/\.md$/i.test(path) || !(path.startsWith('Atananlar/') || /(^|\/)Projeler\//i.test(path))) continue;
    (content || '').split('\n').forEach((raw, lineIdx) => {
      const l = raw.replace(/\r$/, '');
      const m = /\[kaynak:([^\]\s][^\]]*)\]/.exec(l);
      if (m && TASK_LINE.test(l) && /\[kdurum:/.test(l)) out.push({ path, lineIdx, id: m[1], text: l.replace(/\s*\[[a-z]+:[^\]]*\]/gi, '').replace(TASK_LINE, '').trim() });
    });
  }
  return out;
};
/** Eşitlemenin yazdığı satırlardan, SİZE ait işler arasında bulunmayanlar (başkasının işi olması muhtemel). */
export const findForeignLines = (files: Record<string, string>, mineIds: Set<string>): ForeignLine[] => syncedLines(files).filter(l => !mineIds.has(l.id));

/** Seçilen satırları siler; satır metni değişmişse (kullanıcı düzenlemiş) o satıra dokunmaz. Dönüş: yeni içerik ve silinen sayısı. */
export const removeLines = (content: string, picks: { lineIdx: number; id: string }[]): { content: string; removed: number } => {
  const eol = content.includes('\r\n') ? '\r\n' : '\n', lines = content.split(/\r?\n/), drop = new Set<number>();
  for (const p of picks) {
    const l = lines[p.lineIdx];
    if (l !== undefined && l.includes(`[kaynak:${p.id}]`) && TASK_LINE.test(l)) drop.add(p.lineIdx);
  }
  return { content: lines.filter((_, i) => !drop.has(i)).join(eol), removed: drop.size };
};
