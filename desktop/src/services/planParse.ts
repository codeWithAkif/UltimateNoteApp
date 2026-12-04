// Yol haritası görünümü için not ayrıştırıcı: notun biçimi değişmez, `##` başlıkları evre, görev satırları iş olur.
// Görev işareti: [ ] yapılacak · [/] sırada (yapılıyor) · [x] bitti · [~] ya da [b] ya da [p] beklemede. Kanban durumu etiketi ([kdurum:…]) varsa işaretin yerine geçer.

export type PlanStatus = 'done' | 'doing' | 'todo' | 'wait';
export interface PlanTask { line: number; text: string; status: PlanStatus; indent: number }
export interface PlanPhase { title: string; tasks: PlanTask[]; waiting: boolean }
export interface PlanCounts { done: number; doing: number; todo: number; wait: number; total: number }
export interface Plan { title: string; phases: PlanPhase[]; waiting: { phase: string; task: PlanTask }[]; counts: PlanCounts; current: string | null }

const TASK = /^(\s*)[-*+]\s+\[([^\]])\]\s+(.*)$/;
const META = /\s*\[[A-Za-zÇĞİÖŞÜçğıöşü_-]+:[^\]]*\]/g; // [kaynak:..] [due:..] [kdurum:..] [project:..] gibi iç etiketler görünmez
const WAIT_TITLE = /(beklemeye|beklemede|bekleyen|park|şimdilik durdu)/i;
const KDURUM: Record<string, PlanStatus> = { done: 'done', bitti: 'done', inprogress: 'doing', review: 'doing', test: 'doing', 'son-kontrol': 'doing', park: 'wait', blocked: 'wait', backlog: 'todo' };

const statusOf = (mark: string, rest: string): PlanStatus => {
  const k = (/\[kdurum:([^\]]+)\]/i.exec(rest) || [])[1]?.trim().toLowerCase();
  if (k && KDURUM[k]) return KDURUM[k];
  const m = mark.toLowerCase();
  return m === 'x' ? 'done' : m === '/' ? 'doing' : m === '~' || m === 'b' || m === 'p' ? 'wait' : 'todo';
};

export const parsePlan = (text: string): Plan => {
  const phases: PlanPhase[] = [];
  let title = '', cur: PlanPhase | null = null, fence = false;
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\r$/, '');
    if (/^\s*```/.test(line)) { fence = !fence; return; }
    if (fence) return;
    const h = /^(#{1,4})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      if (h[1].length === 1) { if (!title) title = h[2]; return; }
      cur = { title: h[2].replace(META, '').trim(), tasks: [], waiting: WAIT_TITLE.test(h[2]) }; phases.push(cur); return;
    }
    const t = TASK.exec(line); if (!t) return;
    const body = t[3], clean = body.replace(META, '').replace(/\s+#[\wÇĞİÖŞÜçğıöşü-]+/g, '').trim();
    if (!clean) return;
    if (!cur) { cur = { title: 'Görevler', tasks: [], waiting: false }; phases.push(cur); }
    const status = cur.waiting && statusOf(t[2], body) === 'todo' ? 'wait' : statusOf(t[2], body);
    cur.tasks.push({ line: i, text: clean, status, indent: Math.min(3, Math.floor(t[1].replace(/\t/g, '  ').length / 2)) });
  });
  const real = phases.filter(p => p.tasks.length);
  const counts: PlanCounts = { done: 0, doing: 0, todo: 0, wait: 0, total: 0 };
  const waiting: Plan['waiting'] = [];
  for (const p of real) for (const t of p.tasks) {
    if (t.status === 'wait') { counts.wait++; waiting.push({ phase: p.waiting ? '' : p.title, task: t }); continue; } // bekleme evresinin kendi adı etiket olarak tekrarlanmaz
    counts[t.status]++; counts.total++;
  }
  const open = real.filter(p => !p.waiting && p.tasks.some(t => t.status === 'doing' || t.status === 'todo'));
  const current = (open.find(p => p.tasks.some(t => t.status === 'doing')) || open[0])?.title || null;
  return { title, phases: real, waiting, counts, current };
};

/** Görev satırının işaretini değiştirir (not metni döner); satırın geri kalanı olduğu gibi kalır. */
export const setTaskMarker = (text: string, line: number, mark: ' ' | '/' | 'x' | '~'): string => {
  const eol = text.includes('\r\n') ? '\r\n' : '\n', lines = text.split(/\r?\n/);
  if (line < 0 || line >= lines.length) return text;
  const kd = mark === 'x' ? 'done' : mark === '/' ? 'inprogress' : mark === '~' ? 'park' : 'backlog';
  // Kanban durumu etiketi varsa o da güncellenir (aksi hâlde görünüm eski durumu göstermeye devam ederdi)
  lines[line] = lines[line].replace(/^(\s*[-*+]\s+)\[[^\]]\]/, `$1[${mark}]`).replace(/\[kdurum:[^\]]*\]/i, `[kdurum:${kd}]`);
  return lines.join(eol);
};
