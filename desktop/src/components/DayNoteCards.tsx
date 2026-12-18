import React, { useMemo, useState } from 'react';
import { Check, Circle, CircleDot } from 'lucide-react';

// Günlük notu ham metin yerine kartlar olarak gösterir (salt okunur). Düzenleme için üstteki "Metin" kipi
// kullanılır; böylece görev satırındaki etiketler ([due:], [started:]...) kullanıcıya hiç görünmez ama dosyaya dokunulmaz.
interface Card { status: ' ' | 'x' | '/'; title: string; slug?: string; planned?: string; started?: string; completed?: string; body: { text: string; depth: number }[] }
interface Parsed { heading?: string; cards: Card[]; free: string[] }

const TAG_RE = /\[([a-zA-Zçğıöşü]+):([^\]]*)\]/g;
// Kartlarda ham işaretler görünmesin: **kalın**, *italik*, ==vurgu==, [[bağlantı]] yalnızca metin olarak gösterilir.
const plain = (t: string): string => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/==(?:[^:=]{1,10}:)?(.+?)==/g, '$1').replace(/\*(\S[^*]*?)\*/g, '$1').replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1');
const hm = (iso: string): string | null => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const parseDayNote = (content: string): Parsed => {
  const out: Parsed = { cards: [], free: [] };
  let cur: Card | null = null;
  for (const raw of content.replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) continue;
    if (/^#\s/.test(raw) && !out.heading) { out.heading = raw.replace(/^#+\s*/, '').trim(); continue; }
    const m = raw.match(/^- \[([ xX/])\]\s+(.*)$/);
    if (m) {
      const tags: Record<string, string> = {};
      const title = m[2].replace(TAG_RE, (_, k: string, v: string) => { tags[k.toLowerCase()] = v.trim(); return ''; }).replace(/\s{2,}/g, ' ').trim();
      cur = { status: m[1].toLowerCase() as Card['status'], title, slug: tags.project, planned: tags.plannedtime, started: tags.started, completed: tags.completed, body: [] };
      out.cards.push(cur);
      continue;
    }
    const indent = (raw.match(/^\s*/) || [''])[0].length;
    if (cur && (indent > 0 || /^-\s/.test(raw))) {
      const text = raw.trim().replace(/^[-*]\s+(\[[ xX/]\]\s+)?/, '').replace(TAG_RE, '').trim();
      if (text) cur.body.push({ text, depth: indent >= 8 ? 1 : 0 });
      continue;
    }
    cur = null;
    if (/^\[durum:[^\]]*\]$/.test(raw.trim())) continue; // uygulamanın iç işareti, kullanıcıya gösterilmez
    out.free.push(raw.trimEnd());
  }
  return out;
};

const timeText = (c: Card): string => {
  const a = c.started ? hm(c.started) : null, b = c.completed ? hm(c.completed) : null;
  if (a && b) {
    const mins = Math.round((new Date(c.completed!).getTime() - new Date(c.started!).getTime()) / 60000);
    return `${a}–${b}${mins > 0 && mins < 14 * 60 ? ` · ${mins >= 60 ? `${Math.floor(mins / 60)} sa ${mins % 60 ? `${mins % 60} dk` : ''}`.trim() : `${mins} dk`}` : ''}`;
  }
  return c.planned ? `${c.planned.replace('-', '–')} (plan)` : '';
};

const PALETTE = ['#6366f1', '#22c55e', '#f59e0b', '#ec4899', '#06b6d4', '#a855f7', '#f97316'];
const colorOf = (slug?: string): string => {
  if (!slug) return 'var(--border-color)';
  let h = 0; for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
};
const prettySlug = (s: string) => s.split('-').map(w => w.charAt(0).toLocaleUpperCase('tr') + w.slice(1)).join(' ');

// Uzun kartlar ilk 4 satırla görünür; "daha fazla" ile açılır (günlük notta bir iş 20 satıra çıkabiliyor).
function CardBody({ body }: { body: Card['body'] }) {
  const [all, setAll] = useState(false);
  if (body.length === 0) return null;
  const shown = all ? body : body.slice(0, 4);
  return (
    <div style={{ marginTop: '5px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
      {shown.map((b, j) => (
        <div key={j} style={{ fontSize: '12px', lineHeight: 1.5, color: 'var(--text-secondary)', paddingLeft: b.depth ? '14px' : 0, overflowWrap: 'anywhere' }}>{plain(b.text)}</div>
      ))}
      {body.length > 4 && (
        <button type="button" onClick={() => setAll(!all)} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: '2px 0', color: 'var(--accent-color, var(--accent-color))', fontSize: '11.5px', cursor: 'pointer', fontFamily: 'inherit' }}>
          {all ? 'Daha az göster' : `+${body.length - 4} satır daha`}
        </button>
      )}
    </div>
  );
}

// Serbest metin blokları: '> [!soru] ...' kutuları (devam satırları '> ' ile), maddeler ve başlıklar ham işaretleriyle değil işlenmiş gösterilir.
type FreeBlock = { kind: 'callout'; type: string; title: string; lines: string[] } | { kind: 'line'; raw: string };
const CALLOUT_RE = /^>\s*\[!(note|tip|important|warning|caution|soru|cevap)\]\s*(.*)$/i;
const groupFree = (free: string[]): FreeBlock[] => {
  const out: FreeBlock[] = [];
  for (let i = 0; i < free.length; i++) {
    const m = free[i].trim().match(CALLOUT_RE);
    if (m) {
      const lines: string[] = [];
      while (i + 1 < free.length && /^\s*>/.test(free[i + 1]) && !CALLOUT_RE.test(free[i + 1].trim())) {
        i++;
        lines.push(free[i].trim().replace(/^> ?/, ''));
      }
      out.push({ kind: 'callout', type: m[1].toLowerCase(), title: m[2], lines });
    } else {
      out.push({ kind: 'line', raw: free[i] });
    }
  }
  return out;
};

const LIST_RE = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;
// Madde (- * •) ve numaralı liste satırı; girinti iç içe seviye verir.
function ListOrText({ raw, color, size }: { raw: string; color?: string; size?: number }) {
  const lm = raw.match(LIST_RE);
  const base: React.CSSProperties = { fontSize: `${size ?? 12}px`, lineHeight: 1.55, color: color ?? 'var(--text-secondary)', overflowWrap: 'anywhere' };
  if (!lm) return <div style={base}>{plain(raw.trim())}</div>;
  const depth = Math.min(4, Math.floor(lm[1].replace(/\t/g, '  ').length / 2));
  return (
    <div style={{ ...base, display: 'flex', gap: '7px', paddingLeft: `${depth * 14}px` }}>
      <span style={{ flex: 'none', color: 'var(--accent-color)', fontWeight: 700, minWidth: '10px' }}>{/\d/.test(lm[2]) ? lm[2] : '•'}</span>
      <span style={{ minWidth: 0, flex: 1 }}>{plain(lm[3])}</span>
    </div>
  );
}

function FreeLine({ raw }: { raw: string }) {
  const t = raw.trim();
  if (/^#{1,6}\s/.test(t)) return <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '4px' }}>{plain(t.replace(/^#+\s*/, ''))}</div>;
  if (/^>\s?/.test(t) && !CALLOUT_RE.test(t)) return <div style={{ borderLeft: '2px solid var(--border-color)', paddingLeft: '8px', fontSize: '12px', lineHeight: 1.55, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{plain(t.replace(/^>\s?/, ''))}</div>;
  return <ListOrText raw={raw} />;
}

// Notlardaki kutularla aynı sınıflar (style.css: .obsidian-callout / .callout-soru / .callout-cevap); dar panele göre küçültüldü.
function CalloutCard({ type, title, lines }: { type: string; title: string; lines: string[] }) {
  const qa = type === 'soru' || type === 'cevap';
  const label = qa ? (type === 'soru' ? 'SORU' : 'CEVAP') : type.toUpperCase();
  return (
    <div className={`obsidian-callout callout-${type}`} style={{ margin: qa && type === 'cevap' ? '4px 0 8px 14px' : '8px 0', padding: '8px 10px', gap: '3px' }}>
      <div className="callout-header" style={{ fontSize: '13px' }}>
        {qa ? <span className="qa-chip">{label}</span> : <span style={{ fontSize: '11px', letterSpacing: '.08em' }}>{label}</span>}
        {title && <span className="callout-title" style={{ fontSize: '13px' }}>{plain(title)}</span>}
      </div>
      {lines.map((l, i) => l.trim() === '' ? null : <ListOrText key={i} raw={l} color="var(--text-primary)" size={12.5} />)}
    </div>
  );
}

export default function DayNoteCards({ content, clientBySlug, query }: { content: string; clientBySlug: (slug: string) => string | undefined; query: string }) {
  const parsed = useMemo(() => parseDayNote(content), [content]);
  const q = query.trim().toLocaleLowerCase('tr');
  const cards = q ? parsed.cards.filter(c => (c.title + ' ' + c.body.map(b => b.text).join(' ')).toLocaleLowerCase('tr').includes(q)) : parsed.cards;
  const free = q ? parsed.free.filter(l => l.toLocaleLowerCase('tr').includes(q)) : parsed.free;
  const done = parsed.cards.filter(c => c.status === 'x').length;

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 2px 10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--text-secondary)' }}>
        {parsed.heading && <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{parsed.heading}</span>}
        {parsed.cards.length > 0 && <span style={{ background: 'rgba(var(--green-rgb), 0.14)', color: 'var(--green)', borderRadius: '999px', padding: '1px 8px', fontSize: '11px' }}>{done}/{parsed.cards.length} bitti</span>}
      </div>
      {cards.length === 0 && free.length === 0 && (
        <div style={{ color: 'var(--text-muted)', fontSize: '12px', padding: '14px 4px' }}>{q ? 'Eşleşen kayıt yok.' : 'Bu günde henüz kayıt yok. "Metin" kipinde yazmaya başlayın.'}</div>
      )}
      {cards.map((c, i) => {
        const client = c.slug ? clientBySlug(c.slug) : undefined;
        const accent = colorOf(c.slug);
        const isDone = c.status === 'x';
        const t = timeText(c);
        return (
          <div key={i} style={{ border: '1px solid var(--border-color)', borderLeft: `3px solid ${accent}`, borderRadius: '8px', padding: '8px 10px', background: 'rgba(var(--ov-rgb), 0.02)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
              <span style={{ marginTop: '2px', color: isDone ? 'var(--green)' : c.status === '/' ? 'var(--warning-color)' : 'var(--text-muted)', flex: 'none' }}>
                {isDone ? <Check size={14} /> : c.status === '/' ? <CircleDot size={14} /> : <Circle size={14} />}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'baseline' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, overflowWrap: 'anywhere', color: isDone ? 'var(--text-secondary)' : 'var(--text-primary)', textDecoration: isDone ? 'line-through' : 'none', textDecorationColor: 'rgba(255,255,255,0.25)' }}>{plain(c.title) || '(başlıksız)'}</span>
                </div>
                {(t || c.slug) && (
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {t && <span>{t}</span>}
                    {c.slug && <span style={{ color: accent }}>{client ? `${client} › ` : ''}{prettySlug(c.slug)}</span>}
                  </div>
                )}
                <CardBody body={c.body} />
              </div>
            </div>
          </div>
        );
      })}
      {free.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
          {groupFree(free).map((b, i) => b.kind === 'callout'
            ? <CalloutCard key={i} type={b.type} title={b.title} lines={b.lines} />
            : <FreeLine key={i} raw={b.raw} />)}
        </div>
      )}
    </div>
  );
}
