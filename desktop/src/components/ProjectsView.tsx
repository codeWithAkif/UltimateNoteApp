import { FAZ_PLAN_SKELETON } from '../noteTemplates';
import { isProjectNote, type ProjectNavRequest } from '../quickSlots';
import ProjectPlanView from './ProjectPlanView';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import type { TimelineItem } from '../App';
import KanbanBoard from './KanbanBoard';
import { computeProjectHealth, type HealthItem, type HealthAction } from '../services/projectHealth';
import { KANBAN_CONFIG_PATH, parseKanbanConfig, serializeKanbanConfig, columnsForProject, type KanbanColumn } from '../kanbanColumns';
import { PROJECT_KICKOFF_CHECKLIST } from '../projectTemplate';
import ProjectFolderRow from './ProjectFolderRow';
import TaskAttachmentsModal from './TaskAttachmentsModal';
import ClaudeTaskModal from './ClaudeTaskModal';
import AssignedTasksModal from './AssignedTasksModal';
import { isAssignedSupported } from '../services/assignedSync';
import { loadState as loadAssignedState, type AssignedState } from '../services/assignedTasks';
import { isClaudeTaskSupported, isAskEnabled, isClaudeReady, setAskEnabled } from '../services/claudeTask';
import { getProjectFolder, inspectProjectFolder } from '../services/projectFolders';
import { platform } from '../services/platform';
import { shrinkImage, blobToDataUrl } from '../services/imageShrink';
import {
  parseTaskId, parseAttachments, taskLineMatches, insertAttachmentLines, removeAttachmentLine, validateFile, attachmentFolder, attachmentPath,
  isManagedAttachmentPath, safeFileName, type Attachment
} from '../services/taskAttachments';
import { Briefcase, Folder, BarChart, LayoutDashboard, Target, Users, User, Plus, Gauge, Trash2, CheckCircle2, Circle } from 'lucide-react';

interface NoteItem {
  name: string;
  path: string;
  updatedAt: number;
}

interface ProjectsViewProps {
  // Hızlı slot (Alt+rakam) yönlendirmesi: belirli proje + görünüm. Uygulandıktan sonra onNavHandled çağrılır.
  navRequest?: ProjectNavRequest | null;
  onNavHandled?: () => void;
  timelineItems: TimelineItem[];
  notes: NoteItem[];
  scannedContents: Record<string, string>;
  onChangeTaskStatus: (id: string, newStatus: string) => void;
  onOpenNote?: (item: TimelineItem) => void;
  // Projede yazılan kodun ne için gerekli olduğunu açıklayan Türkçe yorum satırı (Kural 5):
  // Müşteriye renk/icon atarken müşteri notunun içeriğine [renk:]/[icon:] etiketi yazmak
  // için gerekli — Finans kategorileri gibi ayrı bir tablo yerine, müşteri zaten bir NOT
  // olduğundan (bkz. #müşteri etiketi) veriyi doğrudan o notun içinde tutmak, mevcut
  // not-senkron mekanizmasını (satır-bazlı, kanıtlanmış) bedavaya kullanır.
  onSaveNote?: (path: string, content: string) => Promise<void>;
  // İSTEK: Yeni müşteri/proje oluşturma iskelet klasör yapısı Ayarlar > Clients'ta
  // belirlenen kök klasörün altına kurulur: {clientsFolder}/{MüşteriAdı}/{MüşteriAdı}.md
  // (#müşteri etiketli) ve {clientsFolder}/{MüşteriAdı}/Projeler/{ProjeAdı}.md (#proje +
  // müşteri-slug etiketli). Ayarlar'daki varsayılan "Müşteriler" ile eşleşir.
  clientsFolder?: string;
  // Görev eklendikten sonra görevlerin (Kanban/ilerleme) hemen yenilenmesi için (App.tsx loadAllData).
  onTasksAdded?: () => void;
  // Seçili projeyi üst bileşene bildirir (oturum özeti: Kanban/Genel Bakış'ta geçen süre bu projeye yazılsın).
  onProjectContext?: (project: string | null) => void;
  // Şirket uygulamasından atanan işleri çekme (App.tsx sürücüsü): şimdi çek ve ayar değişti bildirimi.
  onSyncAssigned?: () => Promise<AssignedState>;
  onAssignedConfigChanged?: () => void;
}

// Bir müşteri/proje notunun içeriğinden [renk:hex] ve [icon:emoji] etiketlerini okur.
// Not içinde yoksa varsayılan (nötr gri + 👤) döner.
//
// BUG DÜZELTMESİ (kullanıcı geri bildirimi: "renk olmadı, notda renki başında # olacak
// şekilde belirtirsen onu etiket olarak alır"): [renk:#22c55e] yazıldığında, notun GENEL
// etiket tarayıcısı (App.tsx'teki tagRegexGlobal, sidebar "Etiketler" listesi vb. — TÜM not
// içeriğini tarar, köşeli parantez içi/dışı ayırt etmez) buradaki "#22c55e" kısmını da
// gerçek bir hashtag ("22c55e") sanıp yakalıyordu — bu hem gereksiz bir etiket kirliliği
// yaratıyor hem de rengin okunmasını güvenilmez kılıyordu. Çözüm: renk değeri parantez
// içinde "#" OLMADAN saklanır ([renk:22c55e]) — hashtag deseniyle hiç eşleşmez. "#" yalnızca
// kullanım anında (CSS rengi olarak) eklenir.
const CLIENT_COLOR_REGEX = /\[renk:#?([0-9a-fA-F]{3,8})\]/;
const CLIENT_ICON_REGEX = /\[icon:([^\]]+)\]/;
const DEFAULT_CLIENT_COLOR = 'var(--accent-color)';
const DEFAULT_CLIENT_ICON = '👤';
const CLIENT_PALETTE = ['#6366f1', '#22c55e', '#f97316', '#3b82f6', '#a855f7', '#eab308', '#ef4444', '#ec4899', '#06b6d4', '#84cc16'];
const CLIENT_ICON_CHOICES = ['👤', '🏢', '🏭', '🏦', '🛒', '🎯', '💼', '⚙️', '🚀', '🎨', '📦', '🔧'];

// BUG DÜZELTMESİ (kullanıcı geri bildirimi: "rengi mavi yaptım hâlâ yeşil görünüyor"):
// Not içinde (önceki test/deneme kayıtlarından kalma) BİRDEN FAZLA [renk:]/[icon:] etiketi
// varsa, `.match()` (global olmayan) HER ZAMAN İLK eşleşmeyi döndürüyordu — kullanıcı yeni
// bir renk seçtiğinde bu YENİ etiket dosyanın SONUNA ekleniyordu ama okuma hep en eski (ilk)
// etiketi görüyordu, yani seçim hiçbir zaman "görünürde" etkili olmuyordu. Artık SON
// (en son yazılan) eşleşme alınır — hem bu geçmiş kirliliğe karşı dayanıklı olur hem de
// upsertClientTag artık yazarken TÜM eski kopyaları temizleyip TEK bir taze etiket bırakır.
const lastMatch = (content: string, regexSource: string): RegExpMatchArray | null => {
  const matches = Array.from(content.matchAll(new RegExp(regexSource, 'g')));
  return matches.length > 0 ? matches[matches.length - 1] : null;
};
const parseClientColor = (content: string): string => {
  const m = lastMatch(content, CLIENT_COLOR_REGEX.source);
  return m ? `#${m[1]}` : DEFAULT_CLIENT_COLOR;
};
const parseClientIcon = (content: string): string => {
  const m = lastMatch(content, CLIENT_ICON_REGEX.source);
  return m ? m[1].trim() : DEFAULT_CLIENT_ICON;
};
// Var olan TÜM [renk:]/[icon:] etiketi kopyalarını kaldırıp notun sonuna TEK, taze bir
// etiket ekler (yukarıdaki yorumdaki mükerrer-etiket sorununu kökten temizler).
const upsertClientTag = (content: string, tagRegex: RegExp, newTag: string): string => {
  const globalRegex = new RegExp(tagRegex.source, 'g');
  const stripped = content
    .replace(globalRegex, '')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  return `${stripped}\n${newTag}`;
};

// PROJE DURUMU (kullanıcı: "kapandı, bitti vb. hiçbir filtreleme yok"): durum, proje notunun İÇİNDE
// [durum:beklemede|tamamlandi|arsiv] etiketiyle tutulur (etiket yoksa proje "aktif"tir). Böylece mevcut projeler
// aynen aktif görünür, durum notla birlikte senkronlanır ve Not Fabrikası dışında da okunabilir.
type ProjectStatus = 'aktif' | 'beklemede' | 'tamamlandi' | 'arsiv';
type ProjectFilter = 'open' | 'fav' | 'tamamlandi' | 'arsiv' | 'all';
// FAVORİ: proje notunun içinde [favori] etiketiyle tutulur (durum etiketiyle aynı yaklaşım: notla birlikte senkronlanır). "Favoriler" filtresi açık (aktif/beklemede) favorileri gösterir.
const FAV_REGEX = /\[favori\]/i;
const isFavoriteProject = (content: string): boolean => FAV_REGEX.test(content);
const upsertFavorite = (content: string, on: boolean): string => {
  const cleaned = content.replace(new RegExp(FAV_REGEX.source, 'gi'), '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  return on ? `${cleaned}\n[favori]\n` : `${cleaned}\n`;
};
const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = { aktif: 'Aktif', beklemede: 'Beklemede', tamamlandi: 'Tamamlandı', arsiv: 'Arşiv' };
const PROJECT_STATUS_COLORS: Record<ProjectStatus, string> = { aktif: '#22c55e', beklemede: '#eab308', tamamlandi: '#3b82f6', arsiv: '#94a3b8' };
const PROJECT_STATUS_REGEX = /\[durum:(aktif|beklemede|tamamlandi|arsiv)\]/i;
const parseProjectStatus = (content: string): ProjectStatus => {
  const m = lastMatch(content, PROJECT_STATUS_REGEX.source);
  return m ? (m[1].toLowerCase() as ProjectStatus) : 'aktif';
};
const upsertProjectStatus = (content: string, status: ProjectStatus): string => {
  if (status === 'aktif') {
    // Aktif varsayılandır: etiketi tamamen kaldır (nota gereksiz iz bırakma).
    return content.replace(new RegExp(PROJECT_STATUS_REGEX.source, 'g'), '').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  }
  return upsertClientTag(content, PROJECT_STATUS_REGEX, `[durum:${status}]`);
};
// Bir not yalnızca TAM "#proje" etiketini taşıyorsa proje sayılır ("#projeler", "#proje-x" gibi başka etiketler
// ya da "#proje" kelimesini içeren metinler değil). Nokta ile başlayan gizli klasörlerdeki (.trash, .versions...) notlar dışlanır.
const PROJECT_TAG_REGEX = /(^|[\s,;(])#proje(?![0-9A-Za-zçğıöşüÇĞİÖŞÜ_-])/i;

// Projeye hızlı görev ekleme kutusu: tek satır + Enter/Ekle. Yalnızca EKLER; düzenlemek için nota gidilir.
function ProjectTaskAdder({ onAdd, projectName }: { onAdd: (text: string) => Promise<void>; projectName: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try { await onAdd(t); setText(''); } finally { setBusy(false); }
  };
  return (
    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', minWidth: 0 }}>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
        placeholder="Görev ekle…"
        title={`${projectName} projesine görev ekle`}
        style={{
          flex: 1, minWidth: 0, background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)',
          color: 'var(--text-primary)', borderRadius: '6px', padding: '6px 10px', fontSize: '12.5px'
        }}
      />
      <button
        type="button"
        onClick={submit}
        disabled={busy || !text.trim()}
        style={{
          display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0, whiteSpace: 'nowrap',
          background: 'var(--accent-color)', color: 'var(--on-accent)', border: 'none', borderRadius: '6px',
          padding: '6px 12px', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
          opacity: busy || !text.trim() ? 0.5 : 1
        }}
      >
        <Plus size={13} /> Ekle
      </button>
    </div>
  );
}

export default function ProjectsView({ navRequest, onNavHandled, timelineItems, notes, scannedContents, onChangeTaskStatus, onOpenNote, onSaveNote, clientsFolder = 'Müşteriler', onTasksAdded, onProjectContext, onSyncAssigned, onAssignedConfigChanged }: ProjectsViewProps) {
  const [assignedOpen, setAssignedOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'kanban' | 'clients'>('dashboard');
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const assignedBlocked = assignedOpen ? 0 : (loadAssignedState().blocked || []).length; // pencere kapalıyken bile "onay/kimlik bekliyor" uyarısı görünsün
  // Seçili projede "Plan" (yol haritası) görünümü: evre kartları ve dört durumlu işaretler; tercih hatırlanır
  const [showPlan, setShowPlan] = useState<boolean>(() => { try { return localStorage.getItem('projects-plan-v1') === '1'; } catch { return false; } });
  const choosePlan = (v: boolean) => { setShowPlan(v); try { localStorage.setItem('projects-plan-v1', v ? '1' : '0'); } catch { /* yoksay */ } };
  const planToggle = (
    <div role="group" aria-label="Proje görünümü" style={{ display: 'inline-flex', border: '1px solid var(--border-color)', borderRadius: '9px', overflow: 'hidden', margin: '6px 0 4px' }}>
      {([[false, 'Genel Bakış'], [true, 'Plan']] as [boolean, string][]).map(([v, label]) => (
        <button key={label} type="button" onClick={() => choosePlan(v)} aria-pressed={showPlan === v}
          style={{ padding: '6px 14px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', border: 'none', background: showPlan === v ? 'var(--accent-color)' : 'var(--bg-secondary)', color: showPlan === v ? 'var(--on-accent)' : 'var(--text-primary)' }}>{label}</button>
      ))}
    </div>
  );
  useEffect(() => { onProjectContext?.(selectedProject); }, [selectedProject]);

  // ---- Görev ekleri (bkz. services/taskAttachments.ts) ----
  const [attachTask, setAttachTask] = useState<TimelineItem | null>(null);
  const [claudeTask, setClaudeTask] = useState<{ task: TimelineItem; project: string; dir: string; folderName?: string; branch?: string; attachments: string[] } | null>(null);
  const [claudeNotice, setClaudeNotice] = useState('');
  const scannedRef = useRef(scannedContents);
  scannedRef.current = scannedContents;
  const linesCache = useRef(new Map<string, { src: string; lines: string[] }>());
  const linesOf = (path: string): string[] | null => {
    const src = scannedRef.current[path];
    if (src === undefined) return null;
    const c = linesCache.current.get(path);
    if (c && c.src === src) return c.lines;
    const lines = src.split('\n');
    linesCache.current.set(path, { src, lines });
    return lines;
  };
  const attachmentsOf = (task: TimelineItem): Attachment[] => {
    const ref = parseTaskId(task.id);
    const lines = ref ? linesOf(ref.path) : null;
    return ref && lines ? parseAttachments(lines, ref.idx) : [];
  };
  const projectOfTaskLine = (line: string, task: TimelineItem): string =>
    (line.match(/\[project:([^\]]+)\]/i) || [])[1] || selectedProject || task.note || 'proje';

  // ---- "Claude başlasın mı?" (bkz. services/claudeTask.ts) ----
  const noticeLater = (t: string) => { setClaudeNotice(t); setTimeout(() => setClaudeNotice(''), 5000); };
  const projectNameForTask = (line: string): string | null => {
    const slug = ((line.match(/\[project:([^\]]+)\]/i) || [])[1] || '').trim().toLocaleLowerCase('tr');
    const names = projectNotes.map(n => n.name.replace('.md', ''));
    const bySlug = slug ? names.find(n => n.toLocaleLowerCase('tr').replace(/\s+/g, '-') === slug) : undefined;
    return bySlug || selectedProject || null;
  };
  // manual=false: kart Devam Ediyor'a geçti (yalnızca klasörü seçilmiş, sorusu açık projelerde sorulur); manual=true: karttaki ✨ düğmesi (nedenini söyler).
  const askClaudeFor = async (task: TimelineItem, manual: boolean) => {
    if (!isClaudeTaskSupported()) { if (manual) noticeLater('Claude görevi yalnızca masaüstü uygulamasında çalışır.'); return; }
    const ref = parseTaskId(task.id);
    const line = ref ? (linesOf(ref.path) || [])[ref.idx] || '' : '';
    const project = ref ? projectNameForTask(line) : null;
    if (!project) { if (manual) noticeLater('Görevin projesi belirlenemedi.'); return; }
    const dir = getProjectFolder(project);
    if (!dir) { if (manual) noticeLater(`"${project}" için önce proje kartından "Klasör seç…" ile kod klasörünü seçin.`); return; }
    if (!manual && !isAskEnabled(project)) return;
    if (!(await isClaudeReady())) { if (manual) noticeLater('Claude Code bu bilgisayarda kurulu değil ya da giriş yapılmamış (Ayarlar > AI Mentor > Claude Code (yerel) > Kontrol et).'); return; }
    const info = await inspectProjectFolder(dir);
    if (!info.ok) { if (manual) noticeLater(info.error || 'Proje klasörü kullanılamıyor.'); return; }
    setClaudeTask({ task, project, dir, folderName: info.name, branch: info.branch, attachments: attachmentsOf(task).map(a => a.path) });
  };
  const handleStatusChange = (id: string, newStatus: string) => {
    const task = timelineItems.find(t => t.id === id);
    const prev = task ? (task.kanbanStatus || (task.isCompleted ? 'done' : task.status === 'in-progress' ? 'inprogress' : 'backlog')) : '';
    // Alt görevler bitmeden ana görev bitemez: kart sürüklense bile "Bitti"ye geçmez (yoksa ana iş
    // kapalı görünür ama içindeki işler açık kalırdı). Yalnızca doğrudan alt görevler sayılır;
    // seans satırları (derinlik 2) alt görevin kendi işidir.
    if (task && newStatus === 'done') {
      const open = timelineItems.filter(c => c.isTodo && c.isSubtask && c.parentId === id && (c.subtaskDepth ?? 1) < 2
        && !(c.kanbanStatus === 'done' || c.status === 'done' || (!c.kanbanStatus && !c.status && c.isCompleted)));
      if (open.length > 0) {
        noticeLater(`"${task.content}" bitirilemez: ${open.length} alt görev henüz bitmedi. Önce alt görevleri "Bitti"ye alın.`);
        return;
      }
    }
    onChangeTaskStatus(id, newStatus);
    if (task && newStatus === 'inprogress' && prev === 'backlog') void askClaudeFor(task, false);
  };

  const addAttachments = async (task: TimelineItem, files: File[]): Promise<string | null> => {
    if (!onSaveNote) return 'Kaydetme kullanılamıyor.';
    const ref = parseTaskId(task.id);
    const lines0 = ref ? linesOf(ref.path) : null;
    if (!ref || !lines0) return 'Bu görev bir nota bağlı değil, ek eklenemez.';
    if (!taskLineMatches(lines0[ref.idx], task.content)) return 'Görev satırı notta değişmiş görünüyor. Listeyi yenileyip tekrar deneyin.';
    const folder = attachmentFolder(projectOfTaskLine(lines0[ref.idx], task), parseAttachments(lines0, ref.idx));
    const entries: { name: string; path: string }[] = [];
    const problems: string[] = [];
    for (const f of files) {
      const bad = validateFile(f.name, f.size);
      if (bad) { problems.push(bad); continue; }
      try {
        const blob = await shrinkImage(f);
        const p = attachmentPath(folder, f.name);
        await platform.writeNote(p, await blobToDataUrl(blob));
        entries.push({ name: safeFileName(f.name), path: p });
      } catch (e: any) { problems.push(`"${f.name}" yazılamadı: ${String(e?.message || e)}`); }
    }
    if (entries.length > 0) {
      // Dosyalar yazılırken not değişmiş olabilir: güncel içerikle yeniden doğrula, olmazsa yazılanları geri al.
      const lines = linesOf(ref.path);
      if (!lines || !taskLineMatches(lines[ref.idx], task.content)) {
        await Promise.all(entries.map(e => platform.deletePath(e.path).catch(() => undefined)));
        return 'Görev satırı bu sırada değişti, ek eklenmedi. Tekrar deneyin.';
      }
      await onSaveNote(ref.path, insertAttachmentLines(lines, ref.idx, entries).join('\n'));
    }
    return problems.length ? problems.join(' ') : null;
  };
  const removeAttachment = async (task: TimelineItem, a: Attachment): Promise<void> => {
    if (!onSaveNote) return;
    const ref = parseTaskId(task.id);
    const lines = ref ? linesOf(ref.path) : null;
    if (!ref || !lines || !taskLineMatches(lines[ref.idx], task.content)) throw new Error('Görev satırı notta değişmiş görünüyor. Listeyi yenileyip tekrar deneyin.');
    await onSaveNote(ref.path, removeAttachmentLine(lines, ref.idx, a.path).join('\n'));
    if (isManagedAttachmentPath(a.path)) await platform.deletePath(a.path).catch(() => undefined);
  };
  useEffect(() => () => { onProjectContext?.(null); }, []);
  // Hızlı slot yönlendirmesi (ilk çizimde ve her yeni istekte uygulanır).
  useEffect(() => {
    if (!navRequest) return;
    setActiveTab(navRequest.view);
    setSelectedProject(navRequest.view === 'clients' ? null : navRequest.project);
    onNavHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navRequest?.nonce]);
  const [projectFilter, setProjectFilter] = useState<ProjectFilter>('open');
  const [colorPickerOpenFor, setColorPickerOpenFor] = useState<string | null>(null);

  // Kanban sütunları: proje bazında özelleştirilebilir, ayar "Sistem/Kanban.md" notunda tutulur. Özel ayarı
  // olmayan projeler (ve "Genel Bakış") varsayılan listeyi kullanır.
  const kanbanConfigText = scannedContents[KANBAN_CONFIG_PATH];
  const kanbanConfig = useMemo(() => parseKanbanConfig(kanbanConfigText), [kanbanConfigText]);
  const kanbanProjectKey = selectedProject ? selectedProject.toLowerCase() : null;
  const kanbanColumns = columnsForProject(kanbanConfig, selectedProject);
  const isKanbanCustomized = !!(kanbanProjectKey && kanbanConfig.projeler[kanbanProjectKey]);
  const saveKanbanColumns = async (cols: KanbanColumn[]) => {
    if (!onSaveNote) return;
    const next = { varsayilan: kanbanConfig.varsayilan, projeler: { ...kanbanConfig.projeler } };
    if (kanbanProjectKey) next.projeler[kanbanProjectKey] = cols; else next.varsayilan = cols;
    await onSaveNote(KANBAN_CONFIG_PATH, serializeKanbanConfig(next));
  };
  const resetKanbanColumns = async () => {
    if (!onSaveNote || !kanbanProjectKey) return;
    const projeler = { ...kanbanConfig.projeler };
    delete projeler[kanbanProjectKey];
    await onSaveNote(KANBAN_CONFIG_PATH, serializeKanbanConfig({ varsayilan: kanbanConfig.varsayilan, projeler }));
  };

  // 1. Identify all projects (Notes containing #proje)
  const projectNotes = notes.filter(note => {
    return isProjectNote(note.path, scannedContents[note.path]); // Projeler altındaki alt klasör notları (araştırma, DB kaydı…) proje sayılmaz
  });

  // Durum filtresi: varsayılan "Açık" (aktif + beklemede) — tamamlanan/arşivlenen projeler gizlenir.
  const projectStatusOf = (note: NoteItem): ProjectStatus => parseProjectStatus(scannedContents[note.path] || '');
  const projectIsFav = (note: NoteItem) => isFavoriteProject(scannedContents[note.path] || '');
  const noteMatchesFilter = (key: ProjectFilter, note: NoteItem) => {
    const st = projectStatusOf(note);
    if (key === 'all') return true;
    if (key === 'open') return st === 'aktif' || st === 'beklemede';
    if (key === 'fav') return (st === 'aktif' || st === 'beklemede') && projectIsFav(note);
    return st === key;
  };
  // Favoriler listenin başında (aralarında önceki sıra korunur)
  const visibleProjects = projectNotes.filter(n => noteMatchesFilter(projectFilter, n)).map((n, i) => ({ n, i }))
    .sort((a, b) => Number(projectIsFav(b.n)) - Number(projectIsFav(a.n)) || a.i - b.i).map(x => x.n);
  const projectFilterCounts = {
    open: projectNotes.filter(n => ['aktif', 'beklemede'].includes(projectStatusOf(n))).length,
    fav: projectNotes.filter(n => noteMatchesFilter('fav', n)).length,
    tamamlandi: projectNotes.filter(n => projectStatusOf(n) === 'tamamlandi').length,
    arsiv: projectNotes.filter(n => projectStatusOf(n) === 'arsiv').length,
    all: projectNotes.length
  };
  const toggleFavorite = async (note: NoteItem) => {
    const content = scannedContents[note.path];
    if (!onSaveNote || content === undefined) return;
    await onSaveNote(note.path, upsertFavorite(content, !isFavoriteProject(content)));
  };
  const setProjectStatus = async (note: NoteItem, status: ProjectStatus) => {
    const content = scannedContents[note.path];
    if (!onSaveNote || content === undefined) return;
    await onSaveNote(note.path, upsertProjectStatus(content, status));
  };
  // Proje sağlık radarı ("çeki düzen"): yalnızca Genel Bakış'ta ve "Açık" filtresindeyken hesaplanır. Yoksayılan öneri
  // 14 gün gizlenir (tarayıcıya özel).
  const RADAR_DISMISS_KEY = 'proje_radar_yoksay';
  const [radarDismissVersion, setRadarDismissVersion] = useState(0);
  const [radarShowAll, setRadarShowAll] = useState(false);
  const readDismissed = (): Record<string, number> => {
    try { return JSON.parse(localStorage.getItem(RADAR_DISMISS_KEY) || '{}') || {}; } catch { return {}; }
  };
  const radarItems: HealthItem[] = useMemo(() => {
    if (activeTab !== 'dashboard' || selectedProject || projectFilter !== 'open') return [];
    const dismissed = readDismissed();
    const limit = Date.now() - 14 * 24 * 3600 * 1000;
    return computeProjectHealth(
      projectNotes.map(n => ({ name: n.name, path: n.path, updatedAt: n.updatedAt, status: projectStatusOf(n) })),
      scannedContents
    ).filter(i => !(dismissed[`${i.path}|${i.rule}`] > limit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scannedContents, notes, activeTab, selectedProject, projectFilter, radarDismissVersion]);
  const dismissRadar = (i: HealthItem) => {
    const d = readDismissed();
    d[`${i.path}|${i.rule}`] = Date.now();
    try { localStorage.setItem(RADAR_DISMISS_KEY, JSON.stringify(d)); } catch { /* yoksay */ }
    setRadarDismissVersion(v => v + 1);
  };
  const RADAR_ACTION_LABELS: Record<HealthAction, string> = { tamamlandi: 'Tamamlandı yap', arsiv: 'Arşivle', beklemede: 'Beklemeye al' };
  const applyRadarAction = async (i: HealthItem, a: HealthAction) => {
    const note = projectNotes.find(n => n.path === i.path);
    if (note) await setProjectStatus(note, a);
  };

  // Projeye görev ekle: görev proje notunun SONUNA tek satır olarak yazılır (İş Planla ile aynı biçim:
  // [project:slug] etiketli). Düzenleme/ayrıntı için kullanıcı nota gider; burası yalnızca ekler.
  const addTaskToProject = async (note: NoteItem, text: string) => {
    const content = scannedContents[note.path];
    if (!onSaveNote || content === undefined) return;
    const title = text.replace(/\s+/g, ' ').trim();
    if (!title) return;
    const slug = note.name.replace(/\.md$/i, '').toLocaleLowerCase('tr').replace(/\s+/g, '-');
    await onSaveNote(note.path, `${content.replace(/\s+$/, '')}\n- [ ] ${title} [project:${slug}]\n`);
    onTasksAdded?.();
  };

  // 2. Identify all clients (Notes containing #müşteri)
  const clientNotes = notes.filter(note => {
    const content = scannedContents[note.path] || '';
    return content.toLowerCase().includes('#müşteri');
  });

  const projectNames = new Set(
    projectNotes.map(n => n.name.replace('.md', '').toLowerCase())
  );

  // Projede yazılan kodun ne için gerekli olduğunu açıklayan Türkçe yorum satırı (Kural 5):
  // BUG DÜZELTMESİ (kullanıcı geri bildirimi: "müşterinin altına direkt görev eklemek saçma,
  // müşterinin altında projeler var, o projelerin görevleri var"): Görev bir müşteriye değil
  // PROJEYE bağlanmalı — hiyerarşi Müşteri → Proje → Görev. Bir görev artık ya (a) doğrudan
  // proje notunun İÇİNDE bir satır olabilir (t.note === projectName, eski davranış) YA DA
  // (b) günlük nota yazılmış ama #proje-slug etiketiyle o projeye bağlanmış olabilir (bkz.
  // CalendarView.tsx'teki "Yeni Görev Ekle" modalındaki PROJE seçici). İkisi de aynı ilerleme
  // yüzdesine/Kanban listesine sayılır — TEK gerçek kopya (günlük nottaki satır), iki görünüm.
  // Alt görev satırlarına proje etiketi yazılmaz (girintiyle ebeveyne bağlıdır); bu yüzden
  // üst görev bir projedeyse alt görev de o projededir. Zincir yürümek için id → görev haritası
  // bir kez kurulur (büyük listelerde her çağrıda aranmasın).
  const timelineById = useMemo(() => {
    const m = new Map<string, TimelineItem>();
    timelineItems.forEach(t => m.set(t.id, t));
    return m;
  }, [timelineItems]);

  const ownsProjectTag = (t: TimelineItem, cleanProjectName: string) => {
    const slug = cleanProjectName.toLocaleLowerCase('tr').replace(/\s+/g, '-');
    // BUG DÜZELTMESİ: `tags` (not-geneli birleştirilmiş) yerine `ownTags` (SADECE bu
    // görevin kendi satırı) kullanılır — aksi halde aynı günlük nottaki BAŞKA bir görevin
    // proje etiketi, alakasız görevleri de o projeye sayarmış gibi gösterirdi.
    return !!((t.note && t.note.toLowerCase() === cleanProjectName.toLowerCase()) || (t.ownTags || t.tags).includes(slug));
  };

  // Tek süzgeç: hem Kanban listesi hem proje yüzdesi bunu kullanır (çift sayım/tutarsızlık olmasın).
  const isProjectTask = (t: TimelineItem, cleanProjectName: string) => {
    let cur: TimelineItem | undefined = t;
    // Sınır: bozuk/döngüsel parentId zinciri sonsuz döngüye girmesin.
    for (let i = 0; cur && i < 10; i++) {
      if (ownsProjectTag(cur, cleanProjectName)) return true;
      if (!cur.isSubtask || !cur.parentId) return false;
      cur = timelineById.get(cur.parentId);
    }
    return false;
  };

  const getProjectProgress = (noteName: string) => {
    const cleanName = noteName.replace('.md', '');
    const projectTasks = timelineItems.filter(t => t.isTodo && isProjectTask(t, cleanName));
    if (projectTasks.length === 0) return { total: 0, done: 0, percent: 0, blocked: 0 };

    const doneTasks = projectTasks.filter(t => t.status === 'done' || (!t.status && t.isCompleted));
    const blockedTasks = projectTasks.filter(t => t.kanbanStatus === 'blocked');
    return {
      total: projectTasks.length,
      done: doneTasks.length,
      percent: Math.round((doneTasks.length / projectTasks.length) * 100),
      blocked: blockedTasks.length
    };
  };

  // İSTEK: proje kartında "Son Hareketler" — o projenin klasöründeki Changelog.md dosyasının
  // en tepesindeki birkaç "### " başlıklı girişi küçük bir özet olarak gösterir. Dosya yoksa
  // hiçbir şey render edilmez (eski/küçük projelerde Changelog.md henüz kurulmamış olabilir).
  const getProjectChangelogPreview = (projectPath: string): string[] => {
    const folderPath = projectPath.replace(/\.md$/i, '');
    const changelogPath = `${folderPath}/Changelog.md`;
    const changelogNote = notes.find(n => n.path.toLowerCase() === changelogPath.toLowerCase());
    if (!changelogNote) return [];
    const content = scannedContents[changelogNote.path] || '';
    const entries = content.split(/\n---\n/).map(block => {
      const headerMatch = block.match(/###\s*.*?([0-9]{1,2}\s+\S+\s+[0-9]{4}[^\n\[]*)/);
      return headerMatch ? headerMatch[1].trim() : null;
    }).filter((x): x is string => !!x);
    return entries.slice(0, 3);
  };

  const getClientProjects = (clientName: string, clientPath: string) => {
    const cleanClientName = clientName.replace('.md', '').toLowerCase();
    const clientContent = scannedContents[clientPath] || '';

    return projectNotes.filter(proj => {
      const projCleanName = proj.name.replace('.md', '').toLowerCase();
      
      // Check if project note references client (e.g. #borusan, #borusan-proje or "Borusan")
      const projContent = scannedContents[proj.path] || '';
      const projRefClient = projContent.toLowerCase().includes(`#${cleanClientName}`) ||
                            projContent.toLowerCase().includes(`#${cleanClientName.replace(/\s+/g, '-')}`) ||
                            projContent.toLowerCase().includes(cleanClientName);
                            
      // Check if client note references project (e.g. [[Borusan Tasarım]] or just "Borusan Tasarım")
      const clientRefProj = clientContent.toLowerCase().includes(`[[${projCleanName}]]`) ||
                            clientContent.toLowerCase().includes(projCleanName);

      return projRefClient || clientRefProj;
    });
  };

  // BUG DÜZELTMESİ (kullanıcı geri bildirimi: "Kanban view'de subtaskları görmüyorum,
  // bitirdim şu aşamada şeklinde yönetebilmek için"): alt görevler ("İş Planla" ile
  // oluşturulanlar dahil, kendi [project:] etiketini taşırlar) eskiden !t.isSubtask ile
  // Kanban'dan tamamen dışlanıyordu — tek tek ilerleme takibi imkansızdı. Artık alt görevler
  // de kendi kartı olarak görünüyor, sürükleyip durumunu değiştirebilirsin.
  // İSTEK (kullanıcı: "session mantığının ayrı bir yapı olmasını istiyorum — Task > subtask >
  // session iç içe"): artık İş Planla bir alt görevin zamanlanmış seanslarını AYRI, alt
  // görevin ALTINA girintili gerçek checklist satırları olarak yazıyor (bkz. rewriteWorkItemChildren
  // aşağıda). Bunlar da teknik olarak "subtask" (isSubtask:true) ama Kanban'da kendi kartı OLMAMALI
  // — sadece bir seviye üstteki iş kalemi (subtaskDepth 1) kart olur, 2+ derinlikteki seans
  // satırları (subtaskDepth 2) burada FİLTRELENİR (onlar Takvim'de kendi kartları olarak görünür).
  const currentProjectTasks = (selectedProject
    ? timelineItems.filter(t => t.isTodo && isProjectTask(t, selectedProject))
    : timelineItems.filter(t => t.isTodo && visibleProjects.some(p => isProjectTask(t, p.name.replace('.md', ''))))
  ).filter(t => (t.subtaskDepth ?? 0) < 2);

  // Renk/icon seçimi, müşteri notunun İÇİNE [renk:hex]/[icon:emoji] etiketi olarak yazılır
  // (bkz. App.tsx'teki projectColors haritası — CalendarView bu etiketleri görev kartlarında
  // proje→müşteri bağlantısı üzerinden kullanır). "#" burada BİLEREK atılır (bkz. yukarıdaki
  // CLIENT_COLOR_REGEX yorumu) — genel etiket tarayıcısının bunu hashtag sanmaması için.
  const handleSetClientColor = async (clientPath: string, currentContent: string, color: string) => {
    if (!onSaveNote) return;
    const updated = upsertClientTag(currentContent, CLIENT_COLOR_REGEX, `[renk:${color.replace(/^#/, '')}]`);
    await onSaveNote(clientPath, updated);
  };
  const handleSetClientIcon = async (clientPath: string, currentContent: string, icon: string) => {
    if (!onSaveNote) return;
    const updated = upsertClientTag(currentContent, CLIENT_ICON_REGEX, `[icon:${icon}]`);
    await onSaveNote(clientPath, updated);
  };

  // BUG DÜZELTMESİ: Electron'da window.prompt() DESTEKLENMİYOR — alert()/confirm()'ün aksine
  // Electron'un varsayılan BrowserWindow'unda hiçbir yerel karşılığı yok, çağrıldığında
  // sessizce hiçbir şey yapmıyor ("tıklayınca bir şey olmadı"). Native prompt() yerine
  // uygulama içi küçük bir modal (aşağıda, createModal state'i) kullanıyoruz.
  const [createModal, setCreateModal] = useState<
    { type: 'client' } | { type: 'project'; clientName: string; clientPath: string } | null
  >(null);
  const [createModalInput, setCreateModalInput] = useState('');
  // Yeni projeye "Proje Başlangıç Kontrol Listesi" eklensin mi? Son seçim hatırlanır (varsayılan: evet).
  // Yeni proje şablonu: başlangıç kontrol listesi (eski davranış, varsayılan) · faz planı (Plan görünümüne hazır) · boş. Son seçim hatırlanır.
  type ProjectTpl = 'checklist' | 'faz' | 'bos';
  const [projectTpl, setProjectTpl] = useState<ProjectTpl>(() => {
    try { const v = localStorage.getItem('project_template_v2'); if (v === 'checklist' || v === 'faz' || v === 'bos') return v; return localStorage.getItem('project_kickoff_checklist_v1') === '0' ? 'bos' : 'checklist'; } catch { return 'checklist'; }
  });
  const changeProjectTpl = (v: ProjectTpl) => {
    setProjectTpl(v);
    try { localStorage.setItem('project_template_v2', v); } catch { /* yoksay */ }
  };

  // ============ İŞ PLANLA (esnek, tekrar-hesaplanabilir Gantt planlayıcı) ============
  // İSTEK (kullanıcı): "bir işin subtask'ları var, X iş günü içinde bitmesi lazım, işe
  // %Y dedike çalışacağım — takvime otomatik dağıtılsın, önizleme göster, Uygula deyince
  // yazsın, sonra istediğim an tarih/oranı değiştirip yeniden Uygula diyebileyim."
  // İSTEK 2 (kullanıcı geri bildirimi: "subtaskları istediğimiz zaman kaydedip
  // editleyebilelim, planlama ayrı olsun"): alt görevler artık EPHEMERAL React state değil —
  // her ekleme/silme/düzenleme ANINDA nota [hours:N] etiketli, TARİHSİZ birer satır olarak
  // yazılır (bkz. rewriteWorkItemChildren). "Zamanla" (Uygula) tamamen AYRI bir adım: sadece
  // zaten kayıtlı olan bu alt görevlere [due:]/[plannedtime:] ekler — tanımlamayı bozmaz.
  // İSTEK (kullanıcı geri bildirimi: "ben gerçek bir ayrım istiyorum, öğle arasındaki yeri
  // boş bırak, taskı ikiye ayır — istersem her birini ayrı ayrı kaydıracağım"): öğleyi aşan
  // bir alt görev takvimde İKİ AYRI, bağımsız KART olarak görünür — ama artık İKİ AYRI
  // SUBTASK olarak DEĞİL (bkz. aşağıdaki not).
  // İLK DENEME: tek satır + Calendar'ın [plan:] mekanizması → AYNI checkbox'ı paylaştığından
  // biri tamamlanınca ikisi de tamamlanmış görünüyordu (kullanıcı geri bildirimi).
  // İKİNCİ DENEME: öğleyi aşan görevi GERÇEKTEN iki ayrı subtask satırına bölmek → bu sefer
  // subtask LİSTESİ ikiye katlandı ("Şema Tasarım..." VE "Şema Tasarım... (öğleden sonra)"
  // iki AYRI iş kalemi gibi göründü), gerekli saat toplamı da ikiye katlandı ve sığmama
  // hatası yanlış çıktı (kullanıcı geri bildirimi: "subtaskları arttırmışsın, onlar SESSION
  // olmalıydı, taskı neden arttırdın").
  // ÜÇÜNCÜ DENEME: subtask'a `extraPlan` alanıyla EK bir [plan:] etiketi eklemek (Calendar'ın
  // isPlanOccurrence altyapısını yeniden kullanarak) → checkbox paylaşımı sorununu çözdü AMA
  // dönüşüm sonrası ortaya çıkan [session:] geçmiş kaydı kartı hâlâ aynı satırın PAYLAŞILAN
  // checkbox'ına bağlıydı ve aktif bir görev gibi görünüyordu (kullanıcı: "ilkine bastım
  // ikincisi de kapandı... task ve session olayı KESİN bir şekilde ayırt edilsin").
  // DÖRDÜNCÜ (kalıcı) ÇÖZÜM — kullanıcının kendi önerisi: gerçek 3 SEVİYELİ iç içe checklist.
  //   - [ ] İş (ana görev)
  //     - [ ] Alt görev (subtask, TEK satır, TEK checkbox, hours taşır — asla çoğalmaz)
  //       - [ ] 2026-08-27 09:00-12:00   (seans — kendi GERÇEK checkbox'ı, kendi satırı)
  //       - [ ] 2026-08-27 13:00-18:00   (ikinci seans — TAMAMEN bağımsız satır/checkbox)
  // Bu, App.tsx/CalendarView.tsx'in zaten var olan girinti-tabanlı (parentStack) tarayıcısını
  // kullanır — her satır (derinliği ne olursa olsun) KENDİ checkbox/due/plannedtime'ını taşır,
  // hiçbir özel "occurrence" mekanizmasına veya tag paylaşımına gerek YOK. Bir seansı tamamlamak
  // sadece O satırın checkbox'ını işaretler; subtask'ın kendi checkbox'ı ayrı, elle kapatılır.
  // Kanban'da sadece subtask (derinlik 1) kart olur, seans satırları (derinlik 2) filtrelenir —
  // bkz. currentProjectTasks'taki subtaskDepth kontrolü.
  interface PlannerSession { dateStr: string; startTime: string; endTime: string; }
  // İSTEK (kullanıcı: "peki subtaskı nasıl tam olarak işaretliyoruz"): önceden bu modalda
  // subtask'ın KENDİ tamamlanma durumu hiç görünmüyordu/değiştirilemiyordu — sadece Kanban
  // tahtasından (kartı "Bitti" sütununa sürükleyerek) ya da notun kendisinden mümkündü.
  // Artık isChecked buradan da (bkz. aşağıdaki checkbox) doğrudan işaretlenebiliyor.
  interface PlannerSubtask { id: string; name: string; hours: number; sessions: PlannerSession[]; isChecked: boolean; }
  const [plannerProject, setPlannerProject] = useState<{ path: string; name: string } | null>(null);
  const [plannerTaskName, setPlannerTaskName] = useState('');
  const [plannerSubtasks, setPlannerSubtasks] = useState<PlannerSubtask[]>([]);
  const [plannerNewSubtaskName, setPlannerNewSubtaskName] = useState('');
  const [plannerNewSubtaskHours, setPlannerNewSubtaskHours] = useState('4');
  const [plannerShowSchedule, setPlannerShowSchedule] = useState(false);

  const escapeRegExp = (s: string) => s.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');

  // Projenin notunda zaten kayıtlı, alt görevleri olan "iş"lerin adları — modalı açarken
  // hızlıca seçip devam edebilmek için (bkz. aşağıdaki "Mevcut İşler" çip listesi).
  const getProjectWorkItemNames = (path: string, projectSlug: string): string[] => {
    const content = scannedContents[path] || '';
    const lines = content.split('\n');
    const names: string[] = [];
    for (let i = 0; i < lines.length - 1; i++) {
      // BUG DÜZELTMESİ (kullanıcı geri bildirimi: "Mevcut işlerde sadece ana tasklar
      // gözükmeli"): eskiden \s* ile başlayan regex, GİRİNTİLİ alt görev satırlarını da
      // "iş" (ebeveyn) sanıyordu — bir alt görev, kendinden SONRAKİ alt görevi (o da
      // [hours:] taşıdığı için) "benim çocuğum" gibi yanlış yorumluyordu. Ebeveyn satır
      // GİRİNTİSİZ (en fazla tire öncesi birkaç boşluk) olmak ZORUNDA — iki+ boşlukla
      // başlayan satırlar (alt görevler) burada asla eşleşmemeli.
      if (/^\s{2,}/.test(lines[i])) continue;
      const m = lines[i].match(/^[*\-]\s+\[[ xX\/]\]\s+(.*?)\s*\[(?:project|proje):([a-z0-9\-]+)\]/i);
      if (!m || m[2].toLowerCase() !== projectSlug) continue;
      if (/^\s{2,}[*\-]\s+\[[ xX\/]\][^\n]*\[hours:/i.test(lines[i + 1])) {
        names.push(m[1].replace(/\[[^\]]+\]/g, '').trim());
      }
    }
    return Array.from(new Set(names));
  };

  // Bir "iş"in nottaki İÇİNDE zaten kayıtlı alt görevlerini (varsa seanslarıyla) okur — modal
  // açılırken veya iş adı bir mevcut işle eşleşince kullanılır. Girinti TAM olarak ayırt edilir:
  // subtask = 2 boşluk, seans = 4 boşluk (bkz. yukarıdaki "3 seviyeli yapı" yorumu) — \s{2,}
  // (2+) KULLANILMAZ, aksi halde seans satırları yanlışlıkla yeni birer subtask sanılır.
  const loadWorkItemSubtasks = (path: string, taskName: string): PlannerSubtask[] => {
    const content = scannedContents[path] || '';
    const lines = content.split('\n');
    const parentRegex = new RegExp(`^[*\\-]\\s+\\[[ xX\\/]\\]\\s+${escapeRegExp(taskName)}\\s*\\[`, 'i');
    const parentIdx = lines.findIndex(l => parentRegex.test(l));
    if (parentIdx === -1) return [];
    const result: PlannerSubtask[] = [];
    let i = parentIdx + 1;
    while (i < lines.length && /^ {2,}[*\-]\s+\[[ xX\/]\]/.test(lines[i])) {
      const subMatch = lines[i].match(/^ {2}[*\-]\s+\[([ xX\/])\]\s+(.*)$/);
      if (subMatch) {
        const isChecked = subMatch[1].toLowerCase() === 'x';
        const rawText = subMatch[2];
        const hoursMatch = rawText.match(/\[hours:([\d.]+)\]/i);
        // Geriye dönük uyumluluk: v1.26.2-1.26.4'te subtask satırının KENDİSİ [due:]/
        // [plannedtime:]/[plan:] taşıyordu (bkz. yukarıdaki "İKİNCİ/ÜÇÜNCÜ DENEME" notu) —
        // eski diskteki bu format burada otomatik SEANS'a göçürülür; bir sonraki
        // rewriteWorkItemChildren çağrısında yeni (iç içe satır) formatla yeniden yazılır.
        const legacyDue = rawText.match(/\[due:(\d{4}-\d{2}-\d{2})\]/i);
        const legacyTime = rawText.match(/\[(?:plannedtime|time):(\d{2}:\d{2})-(\d{2}:\d{2})\]/i);
        const legacyPlan = rawText.match(/\[plan:(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})-(\d{2}:\d{2})\]/i);
        const sessions: PlannerSession[] = [];
        if (legacyDue && legacyTime) sessions.push({ dateStr: legacyDue[1], startTime: legacyTime[1], endTime: legacyTime[2] });
        if (legacyPlan) sessions.push({ dateStr: legacyPlan[1], startTime: legacyPlan[2], endTime: legacyPlan[3] });
        result.push({
          id: `sub-${i}-${Date.now()}-${Math.random()}`,
          name: rawText.replace(/\[[^\]]+\]/g, '').trim(),
          hours: hoursMatch ? parseFloat(hoursMatch[1]) : 4,
          sessions,
          isChecked
        });
      } else if (result.length > 0) {
        // TAM 4 boşluklu bir SEANS satırı — az önce push edilen subtask'a ait.
        const sessMatch = lines[i].match(/^ {4}[*\-]\s+\[[ xX\/]\]\s+.*?(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})-(\d{2}:\d{2})/);
        if (sessMatch) {
          result[result.length - 1].sessions.push({ dateStr: sessMatch[1], startTime: sessMatch[2], endTime: sessMatch[3] });
        }
      }
      i++;
    }
    return result;
  };

  // Tek çekirdek yazma fonksiyonu — ebeveyn "iş" satırını korur (yoksa oluşturur), alt görev +
  // seans BLOĞUNU verilen listeden YENİDEN üretir. Hem "Alt Görev Ekle/Sil/Düzenle" hem
  // "Zamanla → Uygula" AYNI fonksiyonu çağırır; farkları sadece subtask'ların `sessions`
  // dizisinin dolu olup olmadığıdır. Her subtask KENDİ satırı, her seans subtask'ın ALTINA
  // girintili KENDİ satırı olarak yazılır — hiçbiri paylaşılan bir checkbox/tag TAŞIMAZ.
  const rewriteWorkItemChildren = async (subtasks: PlannerSubtask[], parentDue?: string) => {
    if (!plannerProject || !onSaveNote || !plannerTaskName.trim()) return;
    const projectSlug = plannerProject.name.toLocaleLowerCase('tr').replace(/\s+/g, '-');
    const content = scannedContents[plannerProject.path] || '';
    const lines = content.split('\n');
    const parentRegex = new RegExp(`^[*\\-]\\s+\\[[ xX\\/]\\]\\s+${escapeRegExp(plannerTaskName)}\\s*\\[`, 'i');
    const parentIdx = lines.findIndex(l => parentRegex.test(l));

    // BUG DÜZELTMESİ: eskiden her yeniden yazımda TÜM satırlar "- [ ]" (işaretsiz) olarak
    // SIFIRDAN üretiliyordu — bir alt görevi/seansı tamamlanmış işaretleyip SONRA başka bir
    // şey eklesen/düzenlesen, tamamlanma (checkbox + [started:]/[completed:]/[outcome:])
    // SESSİZCE kayboluyordu. Artık her satırın MEVCUT checkbox işareti ve bilinmeyen etiketleri
    // İSİM/SEANS eşleştirmesiyle korunuyor (konum değil — araya yeni bir satır eklendiğinde
    // konum kayması yanlış satırı eşleştirmesin diye).
    // Mevcut bloğu subtask satırları VE altlarındaki seans satırları olarak grupla.
    type ExistingGroup = { subLine: string; sessionLines: string[] };
    const existingGroups: ExistingGroup[] = [];
    if (parentIdx !== -1) {
      let i = parentIdx + 1;
      while (i < lines.length && /^ {2,}[*\-]\s+\[[ xX\/]\]/.test(lines[i])) {
        if (/^ {2}[*\-]\s+\[[ xX\/]\]/.test(lines[i])) {
          existingGroups.push({ subLine: lines[i], sessionLines: [] });
        } else if (existingGroups.length > 0) {
          existingGroups[existingGroups.length - 1].sessionLines.push(lines[i]);
        }
        i++;
      }
    }
    const byName = new Map<string, ExistingGroup[]>();
    existingGroups.forEach(g => {
      const m = g.subLine.match(/^ {2}[*\-]\s+\[[ xX\/]\]\s+(.*)$/);
      if (!m) return;
      const cleanName = m[1].replace(/\[[^\]]+\]/g, '').trim().toLowerCase();
      if (!byName.has(cleanName)) byName.set(cleanName, []);
      byName.get(cleanName)!.push(g);
    });

    const childLines: string[] = [];
    subtasks.forEach(s => {
      const bucket = byName.get(s.name.trim().toLowerCase());
      const old = bucket && bucket.length ? bucket.shift() : undefined;
      const oldSubMatch = old ? old.subLine.match(/^ {2}[*\-]\s+\[[ xX\/]\]\s*(.*)$/) : null;
      // İSTEK ("subtaskı nasıl tam olarak işaretliyoruz"): checkbox artık ESKİ satırdan
      // pasifçe KORUNMUYOR — bu modaldaki checkbox tıklaması dahil, `s.isChecked` STATE'İNDEN
      // aktif olarak YAZILIYOR (hours/due gibi planlayıcının yönettiği diğer alanlarla tutarlı).
      const subPrefix = `  - [${s.isChecked ? 'x' : ' '}]`;
      const preservedSub = (oldSubMatch ? oldSubMatch[1] : '')
        .replace(/\[hours:[\d.]+\]/gi, '')
        .replace(/\[due:\d{4}-\d{2}-\d{2}\]/gi, '')
        .replace(/\[(?:plannedtime|time|window):\d{2}:\d{2}-\d{2}:\d{2}\]/gi, '')
        .replace(/\[plan:\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}-\d{2}:\d{2})?\]/gi, '')
        .replace(/\[(?:project|proje):[^\]]+\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      let subLine = preservedSub && preservedSub.toLowerCase().includes(s.name.toLowerCase())
        ? `${subPrefix} ${preservedSub}`
        : `${subPrefix} ${s.name}${preservedSub ? ' ' + preservedSub : ''}`;
      subLine += ` [hours:${s.hours}] [project:${projectSlug}]`;
      childLines.push(subLine);

      // Seans satırları — mevcut olanları TARİH+SAAT imzasıyla eşleştirip checkbox/tag korur,
      // eşleşmeyen (yeni) seanslar işaretsiz olarak eklenir.
      const oldSessions = old ? [...old.sessionLines] : [];
      s.sessions.forEach(sess => {
        const sig = `${sess.dateStr} ${sess.startTime}-${sess.endTime}`;
        const matchIdx = oldSessions.findIndex(l => l.includes(sig));
        const oldSessLine = matchIdx !== -1 ? oldSessions.splice(matchIdx, 1)[0] : undefined;
        const oldSessMatch = oldSessLine ? oldSessLine.match(/^( {4}[*\-]\s+\[[ xX\/]\])\s*(.*)$/) : null;
        const sessPrefix = oldSessMatch ? oldSessMatch[1] : '    - [ ]';
        // BUG DÜZELTMESİ (kullanıcı geri bildirimi: "taskların hem başında hem sonunda
        // yazıyor, Teklif Ekranı Liste 2026-09-02 09:00-12:00 Teklif Ekranı Liste gibi"):
        // eski satırın gövdesi zaten "{isim} {tarih} {saat}" biçiminde YAZILMIŞTI — burada
        // due/plannedtime/project/sig etiketleri temizleniyordu ama satırın BAŞINDAKİ isim
        // metni TEMİZLENMİYORDU, o da `preservedSess` içinde kalıp aşağıda isim İKİNCİ KEZ
        // (sonuna) ekleniyordu. Artık isim de (büyük/küçük harf duyarsız) ayıklanıyor.
        const preservedSess = (oldSessMatch ? oldSessMatch[2] : '')
          .replace(/\[due:\d{4}-\d{2}-\d{2}\]/gi, '')
          .replace(/\[(?:plannedtime|time|window):\d{2}:\d{2}-\d{2}:\d{2}\]/gi, '')
          .replace(/\[(?:project|proje):[^\]]+\]/gi, '')
          .replace(new RegExp(escapeRegExp(sig), 'i'), '')
          .replace(new RegExp(escapeRegExp(s.name), 'i'), '')
          .replace(/\s+/g, ' ')
          .trim();
        let sessLine = `${sessPrefix} ${s.name} ${sig}`;
        if (preservedSess) sessLine += ` ${preservedSess}`;
        sessLine += ` [due:${sess.dateStr}] [plannedtime:${sess.startTime}-${sess.endTime}] [project:${projectSlug}]`;
        childLines.push(sessLine);
      });
    });

    let newLines: string[];
    if (parentIdx === -1) {
      let parentLine = `- [ ] ${plannerTaskName} [project:${projectSlug}]`;
      if (parentDue) parentLine += ` [due:${parentDue}]`;
      newLines = [...lines, '', parentLine, ...childLines];
    } else {
      let childEnd = parentIdx + 1;
      while (childEnd < lines.length && /^ {2,}[*\-]\s+\[[ xX\/]\]/.test(lines[childEnd])) childEnd++;
      let parentLine = lines[parentIdx];
      if (parentDue) {
        parentLine = parentLine.replace(/\s*\[due:\d{4}-\d{2}-\d{2}\]/gi, '').trimEnd() + ` [due:${parentDue}]`;
      }
      newLines = [...lines.slice(0, parentIdx), parentLine, ...childLines, ...lines.slice(childEnd)];
    }
    await onSaveNote(plannerProject.path, newLines.join('\n'));
  };
  // İSTEK (kullanıcı geri bildirimi: "neden son tarihi ben seçiyorum, otomatik belirlemesi
  // lazım, bana kaç gün diye sormalı"): kullanıcı bir TARİH değil, "kaç iş günü içinde"
  // sorusuna cevap verir — bitiş tarihi bundan HESAPLANIR ve kendisine gösterilir.
  const [plannerDeadlineDays, setPlannerDeadlineDays] = useState('10');
  // İSTEK (kullanıcı geri bildirimi: "başlangıç tarihini belirleyebilmem lazım, birkaç gün
  // önce başlamış olabilirim, default today gelsin"): "kaç iş günü" sayımı varsayılan olarak
  // bugünden başlar ama kullanıcı geriye/ileriye alabilir (işe zaten başlamıştıysa).
  const todayStr = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const [plannerStartDate, setPlannerStartDate] = useState(todayStr);
  const [plannerDedication, setPlannerDedication] = useState(80);
  // İSTEK (kullanıcı geri bildirimi: "bana sorularak belirlensin, birden fazla seçenek
  // olsun"): dedike oranının nasıl uygulanacağı HER SEFERİNDE bu seçiciyle sorulur —
  // sabit bir mantığa kilitlenmiyoruz.
  const [plannerMode, setPlannerMode] = useState<'skip-days' | 'shorten-hours'>('skip-days');

  // İSTEK (kullanıcı geri bildirimi: "9-18 arası dedim, 12-13 öğle arasını da hesaba
  // katarak 9-18 olacak şekilde yap"): 09:00-18:00 arası TAKVİM penceresi, ama 12:00-13:00
  // öğle arası GERÇEK çalışma kapasitesine dahil DEĞİL — bir gün 9 saatlik bir aralık gibi
  // GÖRÜNÜR (09-18) ama içinde 8 saatlik gerçek iş barındırır. Bkz. hourOffsetToClockTime.
  const DAY_START_HOUR = 9;
  const DAY_END_HOUR = 18;
  const LUNCH_START_HOUR = 12;
  const LUNCH_END_HOUR = 13;
  const FULL_DAY_HOURS = (DAY_END_HOUR - DAY_START_HOUR) - (LUNCH_END_HOUR - LUNCH_START_HOUR);

  // Günün başından itibaren GERÇEK çalışma saati cinsinden bir ofseti (öğle arası HARİÇ
  // tutularak), gerçek saat:dakikaya çevirir — örn. offsetHours=3 → 12:00 (öğleye kadar
  // sabah dolmuş), offsetHours=3.5 → 13:30 (öğle arası atlanıp öğleden sonraya geçilmiş).
  const hourOffsetToClockTime = (offsetHours: number): number => {
    const morningCapacity = LUNCH_START_HOUR - DAY_START_HOUR;
    if (offsetHours <= morningCapacity) return DAY_START_HOUR + offsetHours;
    return LUNCH_END_HOUR + (offsetHours - morningCapacity);
  };

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const formatDateStr = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  // "Kaç iş günü içinde?" sorusundan bitiş tarihini hesaplar — İSTEK: bugünden değil,
  // kullanıcının belirlediği BAŞLANGIÇ tarihinden itibaren (işe birkaç gün önce başlamış
  // olabilir), sadece hafta içi günleri sayarak.
  const addBusinessDays = (startDateStr: string, days: number): Date => {
    const d = new Date(`${startDateStr}T00:00:00`);
    if (isNaN(d.getTime())) d.setTime(new Date().setHours(0, 0, 0, 0));
    let added = 0;
    while (added < days) {
      d.setDate(d.getDate() + 1);
      const dow = d.getDay();
      if (dow !== 0 && dow !== 6) added++;
    }
    return d;
  };

  const plannerDeadlineDaysNum = Math.max(1, parseInt(plannerDeadlineDays, 10) || 1);
  const plannerDeadline = useMemo(
    () => formatDateStr(addBusinessDays(plannerStartDate, plannerDeadlineDaysNum)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plannerDeadlineDaysNum, plannerStartDate, plannerProject?.path]
  );

  // BAŞLANGIÇ tarihinden (dahil) verilen bitiş tarihine (dahil) kadar SADECE hafta içi
  // (Pzt-Cum) günler.
  const getWeekdaysUntil = (deadlineStr: string): Date[] => {
    if (!deadlineStr) return [];
    const days: Date[] = [];
    const cursor = new Date(`${plannerStartDate}T00:00:00`);
    if (isNaN(cursor.getTime())) cursor.setTime(new Date().setHours(0, 0, 0, 0));
    const end = new Date(`${deadlineStr}T00:00:00`);
    if (isNaN(end.getTime()) || end < cursor) return [];
    while (cursor <= end) {
      const dow = cursor.getDay(); // 0=Paz, 6=Cmt
      if (dow !== 0 && dow !== 6) days.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return days;
  };

  interface PlannerPlacement {
    subtaskId: string; label: string; dateStr: string; startTime: string; endTime: string;
    // İSTEK (kullanıcı geri bildirimi: "üstteki parçayı tamamlandı işaretleyince alttaki de
    // tamamlandı oluyor, böyle olmamalı"): önceki [plan:] tabanlı deneme AYNI satırı (aynı
    // TEK checkbox'ı) iki karta bölüyordu — biri tamamlanınca ikisi de tamamlanmış görünüyordu.
    // Artık öğleyi aşan bir görev GERÇEKTEN İKİ AYRI satıra (iki bağımsız checkbox) bölünür —
    // bkz. handleApplyPlanner'daki afternoonSplit kullanımı.
    afternoonSplit?: { hours: number; startTime: string; endTime: string };
  }
  interface PlannerSchedule {
    placements: PlannerPlacement[];
    usedDays: string[];
    totalRequiredHours: number;
    totalAvailableHours: number;
    fits: boolean;
    shortfallHours: number;
  }

  // Çekirdek dağıtım algoritması — hem önizleme hem "Uygula" AYNI fonksiyonu kullanır ki
  // ikisi arasında hiçbir tutarsızlık olmasın (gördüğün önizleme birebir yazılan şeydir).
  const computePlannerSchedule = (): PlannerSchedule => {
    const weekdays = getWeekdaysUntil(plannerDeadline);
    const totalRequiredHours = plannerSubtasks.reduce((sum, s) => sum + (s.hours || 0), 0);

    let usedDays: Date[];
    let dailyCapacity: number;
    if (plannerMode === 'skip-days') {
      // %80 → ~5 günden 4'ü kullanılır (1 gün tamamen boş) — kullanılan günler eşit
      // aralıklarla seçilir (hep en sona/en başa yığılmasın diye).
      const useCount = Math.max(0, Math.round(weekdays.length * (plannerDedication / 100)));
      usedDays = [];
      if (useCount > 0 && weekdays.length > 0) {
        for (let i = 0; i < useCount; i++) {
          const idx = Math.min(weekdays.length - 1, Math.floor((i * weekdays.length) / useCount));
          usedDays.push(weekdays[idx]);
        }
        usedDays = Array.from(new Set(usedDays.map(d => d.getTime()))).map(t => new Date(t)).sort((a, b) => a.getTime() - b.getTime());
      }
      dailyCapacity = FULL_DAY_HOURS;
    } else {
      usedDays = weekdays;
      dailyCapacity = FULL_DAY_HOURS * (plannerDedication / 100);
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const hourToTime = (h: number) => {
      const hh = Math.floor(h);
      const mm = Math.round((h - hh) * 60 / 15) * 15;
      return mm === 60 ? `${pad(hh + 1)}:00` : `${pad(hh)}:${pad(mm)}`;
    };

    // İSTEK (kullanıcı geri bildirimi: "yarım saatlik iş planlamak istiyorum, iki güne
    // yaymaya çalışıyor"): ÖNCEKİ sürüm her alt görevi KENDİ gününde, günün BAŞINDAN
    // başlatıyordu — küçük (0.2sa/0.3sa gibi) alt görevler için bu, her biri için TAM BİR GÜN
    // harcamak anlamına geliyordu. Artık alt görevler GÜNÜN KAPASİTESİ doluncaya kadar AYNI
    // GÜNE ardışık olarak paketlenir (running-fill) — bir görev günün kalanına sığmıyorsa
    // SONRAKİ güne geçilir. Öğle kotasını aşan (tek bir alt görevin KENDİSİ öğleyi aşan)
    // durum hâlâ GERÇEKTEN iki ayrı satıra bölünür (bkz. handleApplyPlanner'daki
    // afternoonSplit) — ama artık bu, günün HANGİ noktasında başlarsa başlasın (09:00'dan
    // değil, o ana kadar paketlenmiş diğer görevlerin bıraktığı yerden) doğru hesaplanıyor.
    // İSTEK 2 (kullanıcı: "bugün sabah 9'a task koymaya çalışıyor ki koyamaz, saat şuan 13"):
    // BAŞLANGIÇ günü BUGÜNSE, o günün dolgusu 09:00'dan değil, ŞU ANKİ gerçek saatten
    // (15dk'ya yuvarlanmış) başlar — geçmişe görev konulamaz. Bugünün mesai saati zaten
    // bittiyse (18:00 sonrası) bugün tamamen atlanır.
    const MORNING_CAPACITY = LUNCH_START_HOUR - DAY_START_HOUR;
    const offsetToTimeStr = (offsetHours: number) => hourToTime(hourOffsetToClockTime(offsetHours));

    // Bugünün "şu ana kadar dolu" ofseti — hourOffsetToClockTime'ın TERSİ. now, öğleden
    // önceyse doğrudan gündüz-başından fark; öğle arasındaysa (12-13) sabah kotasında
    // bekletilir (öğle bitince devam edilir gibi); öğleden sonraysa sabah kotası + o andan
    // beri geçen gerçek çalışma saati.
    const nowDate = new Date();
    const nowHourFrac = nowDate.getHours() + nowDate.getMinutes() / 60;
    let nowOffsetToday = 0;
    if (nowHourFrac <= DAY_START_HOUR) nowOffsetToday = 0;
    else if (nowHourFrac < LUNCH_START_HOUR) nowOffsetToday = nowHourFrac - DAY_START_HOUR;
    else if (nowHourFrac < LUNCH_END_HOUR) nowOffsetToday = MORNING_CAPACITY;
    else nowOffsetToday = MORNING_CAPACITY + (nowHourFrac - LUNCH_END_HOUR);
    nowOffsetToday = Math.ceil(nowOffsetToday * 4) / 4; // en yakın 15dk'ya yuvarla (yukarı)

    let dayIdx = 0;
    const startsToday = usedDays.length > 0 && format(usedDays[0]) === todayStr;
    let usedInDay = startsToday ? Math.min(dailyCapacity, nowOffsetToday) : 0;
    // Bugünün mesaisi zaten tamamen bittiyse bugünü atla.
    if (usedInDay >= dailyCapacity && startsToday) {
      dayIdx = 1;
      usedInDay = 0;
    }
    // "Kullanılabilir" toplam, bugünün ZATEN GEÇMİŞ olan kısmını (yukarıdaki nowOffsetToday
    // dolgusu) düşer — aksi halde bugünün elde olmayan saatleri de kapasiteye dahil sayılıp
    // "sığıyor" yanlış hesaplanabilirdi.
    const totalAvailableHours = usedDays.length * dailyCapacity - (startsToday ? Math.min(dailyCapacity, nowOffsetToday) : 0);

    const placements: PlannerPlacement[] = [];
    for (const sub of plannerSubtasks) {
      const hours = Math.max(0.25, sub.hours || 0);
      // Bugünkü (veya herhangi bir günün) kalan kapasitesine sığmıyorsa VE gün zaten
      // kısmen doluysa (bomboş bir güne bile sığmayacak kadar büyükse zorunlu kalır) yeni
      // güne geç.
      while (dayIdx < usedDays.length && usedInDay > 0 && usedInDay + hours > dailyCapacity) {
        dayIdx++;
        usedInDay = 0;
      }
      if (dayIdx >= usedDays.length) break; // sığmıyor — shortfall'a yansıyacak

      const dateStr = format(usedDays[dayIdx]);
      const startOffset = usedInDay;
      const endOffset = usedInDay + hours;

      if (startOffset < MORNING_CAPACITY && endOffset > MORNING_CAPACITY) {
        // Bu alt görevin KENDİSİ öğle kotasını aşıyor — GERÇEKTEN iki ayrı satıra bölünür.
        placements.push({
          subtaskId: sub.id,
          label: sub.name,
          dateStr,
          startTime: offsetToTimeStr(startOffset),
          endTime: offsetToTimeStr(MORNING_CAPACITY),
          afternoonSplit: {
            hours: endOffset - MORNING_CAPACITY,
            startTime: offsetToTimeStr(MORNING_CAPACITY),
            endTime: offsetToTimeStr(endOffset)
          }
        });
      } else {
        placements.push({
          subtaskId: sub.id,
          label: sub.name,
          dateStr,
          startTime: offsetToTimeStr(startOffset),
          endTime: offsetToTimeStr(endOffset)
        });
      }
      usedInDay = endOffset;
    }

    const fits = placements.length > 0 && plannerSubtasks.every(s => placements.some(p => p.subtaskId === s.id)) && totalRequiredHours <= totalAvailableHours;

    return {
      placements,
      usedDays: usedDays.map(d => format(d)),
      totalRequiredHours,
      totalAvailableHours,
      fits,
      shortfallHours: Math.max(0, totalRequiredHours - totalAvailableHours)
    };

    function format(d: Date): string {
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
  };

  const plannerSchedule = useMemo(
    () => (plannerProject ? computePlannerSchedule() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plannerProject, plannerSubtasks, plannerDeadline, plannerDedication, plannerMode]
  );

  // "Zamanla → Uygula" — AYRI bir adım: alt görev TANIMLARINI (isim/saat) değiştirmez, sadece
  // her birinin `sessions` dizisini hesaplanan yerleştirmeyle değiştirir. İstediğin an tarih/
  // oranı değiştirip yeniden Uygula'ya basınca aynı satırlar güncellenir (bkz. yukarıdaki
  // rewriteWorkItemChildren'daki tarih+saat imzasıyla eşleştirme — yeniden yazılmaz).
  const handleApplyPlanner = async () => {
    if (!plannerProject || !plannerSchedule || !onSaveNote) return;
    // Öğleyi aşan bir yerleştirme SUBTASK'ı ÇOĞALTMAZ — aynı subtask'a, kendi ALTINDA
    // girintili, TAMAMEN bağımsız checkbox'lı ikinci bir SEANS satırı eklenir (bkz. yukarıdaki
    // PlannerSubtask yorumundaki "DÖRDÜNCÜ (kalıcı) ÇÖZÜM").
    const updated: PlannerSubtask[] = plannerSubtasks.map(s => {
      const p = plannerSchedule.placements.find(pl => pl.subtaskId === s.id);
      if (!p) return s;
      const sessions: PlannerSession[] = [{ dateStr: p.dateStr, startTime: p.startTime, endTime: p.endTime }];
      if (p.afternoonSplit) {
        sessions.push({ dateStr: p.dateStr, startTime: p.afternoonSplit.startTime, endTime: p.afternoonSplit.endTime });
      }
      return { ...s, sessions };
    });
    setPlannerSubtasks(updated);
    await rewriteWorkItemChildren(updated, plannerDeadline);
  };

  // İSTEK: "Yeni Müşteri" — klasör iskeleti: {clientsFolder}/{MüşteriAdı}/{MüşteriAdı}.md,
  // içine #müşteri etiketi yazılır. Alt "Projeler" klasörü, ilk proje eklendiğinde kendiliğinden
  // oluşur (writeNote ara klasörleri otomatik oluşturuyor — bkz. electron/main.cjs mkdirSync
  // recursive) — baştan boş bir klasör yaratmaya gerek yok.
  const handleCreateClient = async (name: string) => {
    if (!onSaveNote) return;
    const cleanName = name.trim();
    if (!cleanName) return;
    const path = `${clientsFolder}/${cleanName}/${cleanName}.md`;
    if (notes.some(n => n.path.toLowerCase() === path.toLowerCase())) {
      alert(`"${cleanName}" adında bir müşteri zaten var.`);
      return;
    }
    await onSaveNote(path, `# ${cleanName}\n\n#müşteri\n`);
  };

  // İSTEK (kullanıcı: "yeni bir proje ile uğraşırken yapmam gereken şeyler oluyor —
  // kapsam, mimari, güvenlik, erişimler vs. — proje açtığımda otomatik gelsin"): her yeni
  // projenin notuna, projeyle BİRLİKTE yaşayan bir "Proje Başlangıç Kontrol Listesi" bölümü
  // otomatik ekleniyor — ayrı bir dosyaya bakmaya gerek kalmadan, ilerledikçe burada
  // işaretlenir. Bilerek [project:] etiketi TAŞIMIYOR (İş Planla/Kanban'a karışmasın diye —
  // bu, planlama değil, başlangıç kontrol listesi).

  // İSTEK: "Yeni Proje" (bir müşteri kartından) — {clientsFolder}/{MüşteriAdı}/Projeler/{ProjeAdı}.md,
  // içine hem #proje HEM müşterinin slug'ı (#{musteri-adi}) etiketi yazılır — mevcut proje→müşteri
  // bağlama kuralıyla (CLIENT_COLOR_REGEX'in üstündeki getClientProjects mantığı) AYNI kural.
  const handleCreateProject = async (clientName: string, clientPath: string, name: string) => {
    if (!onSaveNote) return;
    const cleanName = name.trim();
    if (!cleanName) return;
    const clientSlug = clientName.toLocaleLowerCase('tr').replace(/\s+/g, '-');
    // Müşterinin GERÇEK klasörü: müşteri notunun bulunduğu klasör ("Zorlu Enerji/Zorlu_Enerji.md" -> "Zorlu Enerji").
    // Not adı klasör adından farklı olabilir (boşluk/alt çizgi); eskiden not adından yol kurulup ikinci bir klasör açılıyordu.
    // Not doğrudan kök klasörde duruyorsa (müşteri klasörü yok) eski kural geçerli.
    const dir = clientPath.includes('/') ? clientPath.slice(0, clientPath.lastIndexOf('/')) : '';
    const clientDir = dir && dir.toLowerCase() !== clientsFolder.toLowerCase() ? dir : `${clientsFolder}/${clientName}`;
    const path = `${clientDir}/Projeler/${cleanName}.md`;
    if (notes.some(n => n.path.toLowerCase() === path.toLowerCase())) {
      alert(`"${cleanName}" adında bir proje zaten var.`);
      return;
    }
    await onSaveNote(path, `# ${cleanName}\n\n#proje #${clientSlug}\n${projectTpl === 'checklist' ? PROJECT_KICKOFF_CHECKLIST : projectTpl === 'faz' ? '\n' + FAZ_PLAN_SKELETON : ''}`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-primary)' }}>
      {/* Header */}
      <div className="projects-header" style={{ padding: '20px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '20px' }}>
            <Briefcase size={24} color="var(--accent-color)" />
            Proje Yönetimi
          </h2>
          <p style={{ margin: '4px 0 0 0', color: 'var(--text-muted)', fontSize: '13px' }}>
            #proje veya #müşteri etiketi içeren notlar otomatik olarak burada listelenir.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => setActiveTab('dashboard')}
            style={{
              padding: '8px 16px', borderRadius: '6px', cursor: 'pointer',
              background: activeTab === 'dashboard' ? 'var(--accent-color)' : 'var(--bg-secondary)',
              color: activeTab === 'dashboard' ? 'var(--on-accent)' : 'var(--text-primary)',
              border: 'none', display: 'flex', alignItems: 'center', gap: '6px'
            }}
          >
            <LayoutDashboard size={16} /> Dashboard
          </button>
          <button
            onClick={() => setActiveTab('kanban')}
            style={{
              padding: '8px 16px', borderRadius: '6px', cursor: 'pointer',
              background: activeTab === 'kanban' ? 'var(--accent-color)' : 'var(--bg-secondary)',
              color: activeTab === 'kanban' ? 'var(--on-accent)' : 'var(--text-primary)',
              border: 'none', display: 'flex', alignItems: 'center', gap: '6px'
            }}
          >
            <Target size={16} /> Kanban
          </button>
          <button
            onClick={() => setActiveTab('clients')}
            style={{
              padding: '8px 16px', borderRadius: '6px', cursor: 'pointer',
              background: activeTab === 'clients' ? 'var(--accent-color)' : 'var(--bg-secondary)',
              color: activeTab === 'clients' ? 'var(--on-accent)' : 'var(--text-primary)',
              border: 'none', display: 'flex', alignItems: 'center', gap: '6px'
            }}
          >
            <Users size={16} /> Müşteriler
          </button>
          {isAssignedSupported() && onSyncAssigned && (
            <button
              onClick={() => setAssignedOpen(true)}
              title={assignedBlocked ? `${assignedBlocked} kaynak onay ya da kimlik bekliyor: yazılmadı. Açıp bakın.` : 'Şirket proje yönetim uygulamasından size atanan işleri çek'}
              style={{ padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              Atanan işler{assignedBlocked ? <span style={{ marginLeft: '6px', color: 'var(--warning-color)', fontWeight: 700 }} aria-label="onay bekliyor">⚠ {assignedBlocked}</span> : null}
            </button>
          )}
        </div>
      </div>
      {assignedOpen && onSyncAssigned && (
        <AssignedTasksModal
          onSyncNow={onSyncAssigned} onConfigChanged={() => onAssignedConfigChanged?.()} onClose={() => setAssignedOpen(false)} contents={scannedContents} saveNote={onSaveNote}
          catalog={(() => {
            // Müşteri = {clientsFolder}/<Müşteri>/ altında not bulunan klasör; proje = <Müşteri>/Projeler/<Ad>.md
            const root = `${clientsFolder}/`.toLowerCase();
            const map = new Map<string, Set<string>>();
            notes.forEach(n => {
              if (!/\.md$/i.test(n.path) || !n.path.toLowerCase().startsWith(root)) return;
              const parts = n.path.slice(root.length).split('/');
              if (parts.length < 2) return;
              const set = map.get(parts[0]) || new Set<string>();
              if (parts.length === 3 && parts[1].toLowerCase() === 'projeler' && /\.md$/i.test(parts[2])) set.add(parts[2].replace(/\.md$/i, ''));
              map.set(parts[0], set);
            });
            return [...map.entries()].map(([name, ps]) => ({ name, projects: [...ps].sort((a, b) => a.localeCompare(b, 'tr')) })).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
          })()}
        />
      )}

      {/* Content */}
      <div className="projects-content" style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
        
        {/* Sidebar for Projects */}
        {activeTab !== 'clients' && (
          <div className="projects-sidebar" style={{ width: '250px', borderRight: '1px solid var(--border-color)', overflowY: 'auto', padding: '16px', background: 'var(--bg-secondary)' }}>
            <h3 style={{ fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.5px', marginBottom: '12px' }}>PROJELER ({visibleProjects.length})</h3>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
              {([['open', 'Açık'], ['fav', '★ Favoriler'], ['tamamlandi', 'Tamamlandı'], ['arsiv', 'Arşiv'], ['all', 'Tümü']] as [ProjectFilter, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setProjectFilter(key);
                    // Seçili proje yeni filtreyle gizleniyorsa seçimi kaldır.
                    if (selectedProject) {
                      const sel = projectNotes.find(n => n.name.replace('.md', '') === selectedProject);
                      if (sel && !noteMatchesFilter(key, sel)) setSelectedProject(null);
                    }
                  }}
                  style={{
                    fontSize: '11px', padding: '3px 9px', borderRadius: '12px', cursor: 'pointer',
                    border: '1px solid var(--border-color)',
                    background: projectFilter === key ? 'var(--accent-color)' : 'var(--bg-tertiary)',
                    color: projectFilter === key ? 'var(--on-accent)' : 'var(--text-secondary)'
                  }}
                >
                  {label} ({projectFilterCounts[key]})
                </button>
              ))}
            </div>
            
            <div 
              onClick={() => setSelectedProject(null)}
              style={{
                padding: '10px 12px',
                borderRadius: '6px',
                cursor: 'pointer',
                marginBottom: '8px',
                background: selectedProject === null ? 'var(--bg-hover)' : 'transparent',
                color: selectedProject === null ? 'var(--text-primary)' : 'var(--text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <Folder size={16} /> Tüm Görevler
            </div>

            {visibleProjects.map(note => {
              const cleanName = note.name.replace('.md', '');
              const { percent } = getProjectProgress(note.name);
              const listStatus = projectStatusOf(note);
              return (
                <div
                  key={note.path}
                  onClick={() => setSelectedProject(cleanName)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    marginBottom: '8px',
                    background: selectedProject === cleanName ? 'var(--bg-hover)' : 'transparent',
                    color: selectedProject === cleanName ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <Briefcase size={16} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: '13px' }}>
                      {cleanName}
                    </span>
                    {listStatus !== 'aktif' && (
                      <span style={{ marginLeft: 'auto', fontSize: '10px', color: PROJECT_STATUS_COLORS[listStatus] }}>{PROJECT_STATUS_LABELS[listStatus]}</span>
                    )}
                    {onSaveNote && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); toggleFavorite(note); }}
                        title={projectIsFav(note) ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                        aria-label={projectIsFav(note) ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                        style={{ marginLeft: listStatus !== 'aktif' ? '4px' : 'auto', background: 'none', border: 'none', padding: '0 2px', cursor: 'pointer', fontSize: '15px', lineHeight: 1, color: projectIsFav(note) ? 'var(--yellow)' : 'var(--text-muted)', opacity: projectIsFav(note) ? 1 : 0.45 }}
                      >
                        {projectIsFav(note) ? '★' : '☆'}
                      </button>
                    )}
                  </div>
                  
                  {/* Progress bar mini */}
                  <div style={{ height: '4px', background: 'var(--border-color)', borderRadius: '2px', overflow: 'hidden' }}>
                    <div style={{ height: '100%', background: percent === 100 ? 'var(--green-alt)' : 'var(--accent-color)', width: `${percent}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Main View Area */}
        <div className="projects-main-view" style={{ flex: 1, overflow: 'hidden' }}>
          {activeTab === 'dashboard' && selectedProject && showPlan && (() => {
            const pn = projectNotes.find(n => n.name.replace('.md', '') === selectedProject);
            return (
              <div style={{ padding: '24px', overflowY: 'auto', height: '100%' }}>
                {planToggle}
                <ProjectPlanView name={selectedProject} takipProje={selectedProject} content={pn ? scannedContents[pn.path] || '' : ''} onSaveNote={pn && onSaveNote ? (t) => onSaveNote(pn.path, t) : undefined} />
              </div>
            );
          })()}
          {activeTab === 'dashboard' && !(selectedProject && showPlan) && (
            <div style={{ padding: '24px', overflowY: 'auto', height: '100%' }}>
              <h2>{selectedProject ? selectedProject : 'Genel Bakış'}</h2>
              {selectedProject && planToggle}

              {radarItems.length > 0 && (
                <div style={{ marginTop: '16px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '12px', padding: '14px 16px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.5px', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '10px' }}>
                    Çeki düzen önerileri ({radarItems.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {(radarShowAll ? radarItems : radarItems.slice(0, 5)).map(i => (
                      <div key={`${i.path}|${i.rule}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px', padding: '8px 10px', background: 'var(--bg-tertiary)', borderRadius: '8px', borderLeft: `3px solid ${i.severity === 1 ? '#ef4444' : i.severity === 2 ? '#eab308' : 'var(--border-color)'}` }}>
                        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                          <button
                            type="button"
                            onClick={() => setSelectedProject(i.name)}
                            style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-primary)', fontWeight: 700, fontSize: '13px', cursor: 'pointer', textAlign: 'left', overflowWrap: 'anywhere' }}
                          >
                            {i.name}
                          </button>
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>{i.text}</div>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {onSaveNote && i.actions.map(a => (
                            <button
                              key={a}
                              type="button"
                              onClick={() => applyRadarAction(i, a)}
                              style={{ fontSize: '11px', fontWeight: 700, padding: '4px 9px', borderRadius: '6px', cursor: 'pointer', whiteSpace: 'nowrap', background: 'var(--accent-glow)', color: 'var(--accent-color)', border: '1px solid rgba(var(--purple-rgb), 0.3)' }}
                            >
                              {RADAR_ACTION_LABELS[a]}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => dismissRadar(i)}
                            title="14 gün gösterme"
                            style={{ fontSize: '11px', padding: '4px 9px', borderRadius: '6px', cursor: 'pointer', whiteSpace: 'nowrap', background: 'var(--bg-hover)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)' }}
                          >
                            Yoksay
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {radarItems.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setRadarShowAll(v => !v)}
                      style={{ marginTop: '10px', background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '12px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                    >
                      {radarShowAll ? 'Daha az göster' : `Tümünü göster (${radarItems.length})`}
                    </button>
                  )}
                </div>
              )}
              
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '20px', marginTop: '24px' }}>
                {(selectedProject ? projectNotes.filter(n => n.name.replace('.md', '').toLowerCase() === selectedProject.toLowerCase()) : visibleProjects).map(note => {
                  const stats = getProjectProgress(note.name);
                  const cardStatus = projectStatusOf(note);
                  const changelogPreview = getProjectChangelogPreview(note.path);
                  return (
                    <div key={note.path} style={{ background: 'var(--bg-secondary)', padding: '20px', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 12px', marginBottom: '16px' }}>
                        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 140px', minWidth: 0 }}>
                          <Briefcase size={18} style={{ flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={note.name.replace('.md', '')}>
                            {note.name.replace('.md', '')}
                          </span>
                        </h3>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                          {onSaveNote && stats.total > 0 && stats.percent === 100 && cardStatus === 'aktif' && (
                            <button
                              type="button"
                              onClick={() => setProjectStatus(note, 'tamamlandi')}
                              title="Tüm görevler bitti — projeyi Tamamlandı olarak işaretle (varsayılan listeden gizlenir)"
                              style={{ fontSize: '11px', fontWeight: 700, color: 'var(--blue)', background: 'rgba(var(--blue-rgb), 0.12)', border: 'none', padding: '3px 8px', borderRadius: '10px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                            >
                              ✓ Tamamlandı yap
                            </button>
                          )}
                          {onSaveNote && (
                            <select
                              value={cardStatus}
                              onChange={(e) => setProjectStatus(note, e.target.value as ProjectStatus)}
                              title="Proje durumu"
                              style={{
                                fontSize: '11px', fontWeight: 700, padding: '3px 6px', borderRadius: '6px', cursor: 'pointer', whiteSpace: 'nowrap',
                                background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', color: PROJECT_STATUS_COLORS[cardStatus]
                              }}
                            >
                              {(Object.keys(PROJECT_STATUS_LABELS) as ProjectStatus[]).map(k => (
                                <option key={k} value={k}>{PROJECT_STATUS_LABELS[k]}</option>
                              ))}
                            </select>
                          )}
                          {stats.blocked > 0 && (
                            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--danger-color)', background: 'rgba(var(--danger-rgb), 0.12)', padding: '3px 8px', borderRadius: '10px', whiteSpace: 'nowrap' }}>
                              🔴 Bloklu: {stats.blocked}
                            </span>
                          )}
                          {onSaveNote && (
                            <button
                              type="button"
                              onClick={() => {
                                setPlannerProject({ path: note.path, name: note.name.replace('.md', '') });
                                setPlannerTaskName('');
                                setPlannerSubtasks([]);
                                setPlannerNewSubtaskName('');
                                setPlannerNewSubtaskHours('4');
                                setPlannerDeadlineDays('10');
                                setPlannerStartDate(todayStr);
                                setPlannerDedication(80);
                                setPlannerMode('skip-days');
                                setPlannerShowSchedule(false);
                              }}
                              title="İş Planla — Gantt tarzı otomatik takvim dağıtımı"
                              style={{
                                display: 'flex', alignItems: 'center', gap: '4px',
                                background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)',
                                borderRadius: '6px', color: 'var(--accent-color)', cursor: 'pointer', whiteSpace: 'nowrap',
                                fontSize: '11px', fontWeight: 700, padding: '3px 8px'
                              }}
                            >
                              <Gauge size={12} /> İş Planla
                            </button>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '13px' }}>
                        <span>İlerleme</span>
                        <span>{stats.percent}% ({stats.done}/{stats.total})</span>
                      </div>

                      <div style={{ height: '8px', background: 'var(--bg-hover)', borderRadius: '4px', overflow: 'hidden', marginBottom: changelogPreview.length > 0 ? '16px' : '0' }}>
                        <div style={{ height: '100%', background: stats.percent === 100 ? 'var(--green-alt)' : 'var(--accent-color)', width: `${stats.percent}%`, transition: 'width 0.3s ease' }} />
                      </div>

                      {changelogPreview.length > 0 && (
                        <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
                          <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--text-muted)', marginBottom: '6px' }}>Son Hareketler</div>
                          <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {changelogPreview.map((entry, i) => <li key={i}>{entry}</li>)}
                          </ul>
                        </div>
                      )}

                      <ProjectFolderRow project={note.name.replace('.md', '')} />

                      {onSaveNote && (
                        <div style={{ marginTop: '14px' }}>
                          <ProjectTaskAdder projectName={note.name.replace('.md', '')} onAdd={(t) => addTaskToProject(note, t)} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'kanban' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              {onSaveNote && selectedProject && (() => {
                const selNote = projectNotes.find(n => n.name.replace('.md', '') === selectedProject);
                return selNote ? (
                  <div style={{ padding: '12px 16px 0 16px' }}>
                    <ProjectTaskAdder projectName={selectedProject} onAdd={(t) => addTaskToProject(selNote, t)} />
                  </div>
                ) : null;
              })()}
              <div style={{ flex: 1, minHeight: 0 }}>
            <KanbanBoard
              tasks={currentProjectTasks}
              columns={kanbanColumns}
              onChangeTaskStatus={handleStatusChange}
              onOpenNote={onOpenNote}
              onSaveColumns={onSaveNote ? saveKanbanColumns : undefined}
              isCustomized={isKanbanCustomized}
              onResetColumns={resetKanbanColumns}
              scopeLabel={selectedProject
                ? `${selectedProject}: ${isKanbanCustomized ? 'bu projeye özel sütunlar' : 'varsayılan sütunlar'}`
                : 'Genel görünüm: varsayılan sütunlar'}
              attachmentCount={onSaveNote ? (t) => attachmentsOf(t).length : undefined}
              onAttach={onSaveNote ? (t) => setAttachTask(t) : undefined}
              onAttachFiles={onSaveNote ? (t, files) => { setAttachTask(t); void addAttachments(t, files); } : undefined}
              onClaude={isClaudeTaskSupported() ? (t) => { void askClaudeFor(t, true); } : undefined}
            />
            {claudeTask && (
              <ClaudeTaskModal
                taskTitle={claudeTask.task.content}
                project={claudeTask.project}
                folderName={claudeTask.folderName}
                branch={claudeTask.branch}
                dir={claudeTask.dir}
                attachments={claudeTask.attachments}
                onNeverAsk={() => setAskEnabled(claudeTask.project, false)}
                onApplied={() => { if (kanbanColumns.some(c => c.key === 'test')) onChangeTaskStatus(claudeTask.task.id, 'test'); }}
                onClose={() => setClaudeTask(null)}
              />
            )}
            {claudeNotice && (
              <div style={{ position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)', zIndex: 99999, maxWidth: 'min(520px, calc(100vw - 32px))', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '10px 16px', fontSize: '12.5px', color: 'var(--text-primary)', boxShadow: '0 8px 24px rgba(var(--sh-rgb), 0.4)' }}>{claudeNotice}</div>
            )}
            {attachTask && (
              <TaskAttachmentsModal
                taskTitle={attachTask.content}
                attachments={attachmentsOf(attachTask)}
                onAdd={(files) => addAttachments(attachTask, files)}
                onRemove={(a) => removeAttachment(attachTask, a)}
                onClose={() => setAttachTask(null)}
              />
            )}
              </div>
            </div>
          )}

          {activeTab === 'clients' && (
            <div style={{ padding: '24px', overflowY: 'auto', height: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0 }}>Müşteri Listesi</h2>
                {onSaveNote && (
                  <button
                    type="button"
                    onClick={() => { setCreateModalInput(''); setCreateModal({ type: 'client' }); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '6px',
                      background: 'var(--accent-color)', color: 'var(--on-accent)', border: 'none',
                      borderRadius: '8px', padding: '8px 14px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer'
                    }}
                  >
                    <Plus size={14} /> Yeni Müşteri
                  </button>
                )}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '20px', marginTop: '24px' }}>
                {clientNotes.map(client => {
                  const cleanClientName = client.name.replace('.md', '');
                  const linkedProjects = getClientProjects(client.name, client.path);
                  const clientContent = scannedContents[client.path] || '';
                  const clientColor = parseClientColor(clientContent);
                  const clientIcon = parseClientIcon(clientContent);
                  const isPickerOpen = colorPickerOpenFor === client.path;

                  return (
                    <div
                      key={client.path}
                      style={{
                        background: 'var(--bg-secondary)',
                        padding: '20px',
                        borderRadius: '12px',
                        border: '1px solid var(--border-color)',
                        borderLeft: `4px solid ${clientColor}`
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => setColorPickerOpenFor(isPickerOpen ? null : client.path)}
                            title="Renk ve icon seç"
                            style={{
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              width: '26px', height: '26px', borderRadius: '50%',
                              background: clientColor, border: 'none', cursor: onSaveNote ? 'pointer' : 'default',
                              fontSize: '13px'
                            }}
                          >
                            {clientIcon}
                          </button>
                          {cleanClientName}
                        </h3>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)', background: 'var(--bg-hover)', padding: '2px 8px', borderRadius: '12px' }}>
                            {linkedProjects.length} Proje
                          </span>
                          {onSaveNote && (
                            <button
                              type="button"
                              onClick={() => { setCreateModalInput(''); setCreateModal({ type: 'project', clientName: cleanClientName, clientPath: client.path }); }}
                              title="Bu müşteriye yeni proje ekle"
                              style={{
                                display: 'flex', alignItems: 'center', gap: '4px',
                                background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)',
                                borderRadius: '6px', color: 'var(--accent-color)', cursor: 'pointer', whiteSpace: 'nowrap',
                                fontSize: '11px', fontWeight: 700, padding: '3px 8px'
                              }}
                            >
                              <Plus size={11} /> Proje
                            </button>
                          )}
                        </div>
                      </div>

                      {isPickerOpen && onSaveNote && (
                        <div style={{ marginBottom: '14px', padding: '10px', background: 'var(--bg-tertiary)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                            {CLIENT_PALETTE.map(c => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => handleSetClientColor(client.path, clientContent, c)}
                                style={{
                                  width: '20px', height: '20px', borderRadius: '50%', background: c,
                                  border: clientColor === c ? '2px solid var(--text-primary)' : '2px solid transparent', cursor: 'pointer'
                                }}
                              />
                            ))}
                          </div>
                          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                            {CLIENT_ICON_CHOICES.map(ic => (
                              <button
                                key={ic}
                                type="button"
                                onClick={() => handleSetClientIcon(client.path, clientContent, ic)}
                                style={{
                                  width: '24px', height: '24px', borderRadius: '4px', fontSize: '13px',
                                  background: clientIcon === ic ? 'var(--bg-hover)' : 'transparent',
                                  border: '1px solid var(--border-color)', cursor: 'pointer'
                                }}
                              >
                                {ic}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {linkedProjects.length > 0 ? (
                          linkedProjects.map(proj => {
                            const stats = getProjectProgress(proj.name);
                            return (
                              <div key={proj.path} style={{ fontSize: '13px', background: 'var(--bg-hover)', padding: '10px', borderRadius: '6px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                  <span style={{ fontWeight: 500 }}>{proj.name.replace('.md', '')}</span>
                                  <span style={{ color: 'var(--text-muted)' }}>{stats.percent}%</span>
                                </div>
                                <div style={{ height: '4px', background: 'var(--border-color)', borderRadius: '2px', overflow: 'hidden' }}>
                                  <div style={{ height: '100%', background: stats.percent === 100 ? 'var(--green-alt)' : 'var(--accent-color)', width: `${stats.percent}%` }} />
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                            Bağlı proje bulunamadı. Projenin içine #{cleanClientName.toLowerCase()} yazarak bağlayabilirsin.
                          </div>
                        )}
                      </div>

                      {(() => {
                        // Projede yazılan kodun ne için gerekli olduğunu açıklayan Türkçe yorum satırı (Kural 5):
                        // Müşteri kartında görevleri DOĞRUDAN göstermiyoruz artık (kullanıcı geri bildirimi:
                        // hiyerarşi Müşteri → Proje → Görev olmalı, müşteriye direkt görev bağlamak anlamsız).
                        // Bunun yerine, bağlı projelerin ilerlemesini (getProjectProgress zaten hem proje
                        // notu İÇİNDEKİ hem #proje-slug etiketli günlük-not görevlerini sayıyor) toplayıp
                        // müşteri düzeyinde tek bir özet gösteriyoruz.
                        const totals = linkedProjects.reduce((acc, proj) => {
                          const s = getProjectProgress(proj.name);
                          return { total: acc.total + s.total, done: acc.done + s.done };
                        }, { total: 0, done: 0 });
                        if (totals.total === 0) return null;
                        const pct = Math.round((totals.done / totals.total) * 100);
                        return (
                          <div style={{ marginTop: '16px', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
                              <span style={{ color: 'var(--text-secondary)' }}>Toplam Görev İlerlemesi</span>
                              <span style={{ fontWeight: 600 }}>{pct}% ({totals.done}/{totals.total})</span>
                            </div>
                            <div style={{ height: '5px', background: 'var(--border-color)', borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{ height: '100%', background: pct === 100 ? 'var(--green-alt)' : 'var(--accent-color)', width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
                {clientNotes.length === 0 && (
                  <div style={{ color: 'var(--text-muted)', fontStyle: 'italic', gridColumn: '1/-1' }}>
                    Henüz müşteri notu oluşturulmadı. Bir not açıp içine #müşteri yazarak müşteri profili oluşturabilirsin.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {plannerProject && plannerSchedule && (
        <div
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(var(--sh-rgb), 0.6)', backdropFilter: 'blur(8px)', zIndex: 2100,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
          }}
          onClick={() => setPlannerProject(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '640px', maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto',
              background: 'var(--bg-secondary)', border: '1px solid var(--border-color)',
              borderRadius: '12px', padding: '22px', boxShadow: '0 20px 40px rgba(var(--sh-rgb), 0.5)', color: 'var(--text-primary)'
            }}
          >
            <h3 style={{ margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Gauge size={18} /> İş Planla — {plannerProject.name}
            </h3>
            <p style={{ margin: '0 0 16px 0', fontSize: '12px', color: 'var(--text-muted)' }}>
              Bir iş için alt görevleri, son tarihi ve dedike oranını gir — önizlemede nasıl dağıldığını gör, beğenince Uygula'ya bas.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '14px' }}>
              <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)' }}>İŞ ADI</label>
              <input
                type="text"
                value={plannerTaskName}
                onChange={(e) => setPlannerTaskName(e.target.value)}
                placeholder="Örn: Esnek Teklif"
                style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', padding: '8px 12px', fontSize: '13px', outline: 'none' }}
              />
              {(() => {
                const projectSlug = plannerProject.name.toLocaleLowerCase('tr').replace(/\s+/g, '-');
                const existing = getProjectWorkItemNames(plannerProject.path, projectSlug).filter(n => n !== plannerTaskName);
                if (existing.length === 0) return null;
                return (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '2px' }}>
                    <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', alignSelf: 'center' }}>Mevcut işler:</span>
                    {existing.map(n => (
                      <button key={n} type="button"
                        onClick={() => { setPlannerTaskName(n); setPlannerSubtasks(loadWorkItemSubtasks(plannerProject.path, n)); setPlannerShowSchedule(false); }}
                        style={{ fontSize: '11px', padding: '3px 9px', borderRadius: '10px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', color: 'var(--accent-color)', cursor: 'pointer' }}>
                        {n}
                      </button>
                    ))}
                  </div>
                );
              })()}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '14px' }}>
              <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)' }}>ALT GÖREVLER (tahmini saat ile — eklendiği anda kaydedilir)</label>
              {plannerSubtasks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '4px' }}>
                  {plannerSubtasks.map((s, i) => (
                    <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--bg-tertiary)', borderRadius: '6px', padding: '6px 10px' }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', width: '16px' }}>{i + 1}.</span>
                      {/* İSTEK ("peki subtaskı nasıl tam olarak işaretliyoruz"): önceden bu
                          modalda subtask'ın kendi tamamlanma durumu hiç görünmüyordu — sadece
                          Kanban'dan ("Bitti" sütununa sürükleyerek) ya da notun kendisinden
                          mümkündü. Artık buradan da doğrudan işaretlenebiliyor. */}
                      <button
                        type="button"
                        title={s.isChecked ? 'Bu iş bitti — geri al' : 'Bu işi bitti olarak işaretle'}
                        onClick={() => {
                          const updated = plannerSubtasks.map(x => x.id === s.id ? { ...x, isChecked: !x.isChecked } : x);
                          setPlannerSubtasks(updated);
                          rewriteWorkItemChildren(updated);
                        }}
                        style={{ background: 'transparent', border: 'none', color: s.isChecked ? 'var(--green-alt)' : 'var(--text-muted)', cursor: 'pointer', display: 'flex', flexShrink: 0 }}
                      >
                        {s.isChecked ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                      </button>
                      <span style={{ flex: 1, fontSize: '13px', textDecoration: s.isChecked ? 'line-through' : 'none', color: s.isChecked ? 'var(--text-muted)' : undefined }}>{s.name}</span>
                      {/* İSTEK (kullanıcı: "session mantığının ayrı bir yapı olmasını istiyorum"):
                          her seans artık gerçek, bağımsız bir alt-alt satır (kendi checkbox'ı) —
                          burada sadece kaç tane planlandığını ve ilkinin tarihini özetliyoruz. */}
                      {s.sessions.length > 0 && (
                        <>
                          <span title={s.sessions.map(sess => `${sess.dateStr} ${sess.startTime}-${sess.endTime}`).join(' + ')} style={{ fontSize: '10px', color: 'var(--green-alt)', background: 'rgba(76,175,80,0.12)', padding: '2px 6px', borderRadius: '8px' }}>
                            📅 {s.sessions[0].dateStr.slice(5)}{s.sessions.length > 1 ? ` +${s.sessions.length - 1} seans` : ''}
                          </span>
                          <button
                            type="button"
                            title="Takvimden geri çek (tüm seansları iptal et)"
                            onClick={() => {
                              const updated = plannerSubtasks.map(x => x.id === s.id ? { ...x, sessions: [] } : x);
                              setPlannerSubtasks(updated);
                              rewriteWorkItemChildren(updated);
                            }}
                            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', fontSize: '12px' }}
                          >
                            ↩
                          </button>
                        </>
                      )}
                      <input
                        type="number"
                        min="0.5"
                        step="0.5"
                        value={s.hours}
                        onChange={(e) => {
                          const hours = parseFloat(e.target.value) || 0.5;
                          const updated = plannerSubtasks.map(x => x.id === s.id ? { ...x, hours } : x);
                          setPlannerSubtasks(updated);
                          rewriteWorkItemChildren(updated);
                        }}
                        style={{ width: '52px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '6px', color: 'var(--text-primary)', padding: '3px 6px', fontSize: '12px', outline: 'none' }}
                      />
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>sa</span>
                      <button type="button" onClick={() => {
                        const updated = plannerSubtasks.filter(x => x.id !== s.id);
                        setPlannerSubtasks(updated);
                        rewriteWorkItemChildren(updated);
                      }}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  value={plannerNewSubtaskName}
                  onChange={(e) => setPlannerNewSubtaskName(e.target.value)}
                  placeholder="Alt görev adı..."
                  disabled={!plannerTaskName.trim()}
                  style={{ flex: 1, background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', padding: '8px 12px', fontSize: '13px', outline: 'none' }}
                />
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={plannerNewSubtaskHours}
                  onChange={(e) => setPlannerNewSubtaskHours(e.target.value)}
                  style={{ width: '70px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', padding: '8px 10px', fontSize: '13px', outline: 'none' }}
                />
                <button
                  type="button"
                  disabled={!plannerNewSubtaskName.trim() || !plannerTaskName.trim()}
                  onClick={() => {
                    const hours = parseFloat(plannerNewSubtaskHours) || 1;
                    const updated = [...plannerSubtasks, { id: `${Date.now()}-${Math.random()}`, name: plannerNewSubtaskName.trim(), hours, sessions: [], isChecked: false }];
                    setPlannerSubtasks(updated);
                    rewriteWorkItemChildren(updated);
                    setPlannerNewSubtaskName('');
                    setPlannerNewSubtaskHours('4');
                  }}
                  style={{ background: 'var(--accent-color)', border: 'none', borderRadius: '8px', color: 'var(--on-accent)', padding: '8px 12px', fontSize: '12.5px', fontWeight: 700, cursor: plannerNewSubtaskName.trim() ? 'pointer' : 'not-allowed', opacity: plannerNewSubtaskName.trim() ? 1 : 0.5 }}
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            {/* İSTEK ("subtaskları istediğimiz zaman kaydedip editleyebilelim, planlama ayrı
                olsun"): zamanlama artık AYRI, bilinçli bir adım — alt görev tanımlamaktan
                bağımsız olarak istediğin an açıp yeniden hesaplayabilirsin. */}
            {plannerSubtasks.length > 0 && (
              <button type="button" onClick={() => setPlannerShowSchedule(v => !v)}
                style={{
                  display: 'flex', alignItems: 'center', gap: '6px', width: '100%', justifyContent: 'center',
                  background: plannerShowSchedule ? 'var(--accent-color)' : 'var(--bg-tertiary)',
                  color: plannerShowSchedule ? 'var(--on-accent)' : 'var(--text-secondary)',
                  border: '1px solid var(--border-color)', borderRadius: '8px', padding: '10px', marginBottom: '14px',
                  fontSize: '13px', fontWeight: 700, cursor: 'pointer'
                }}>
                📅 {plannerShowSchedule ? 'Zamanlamayı Gizle' : 'Zamanla'}
              </button>
            )}

            {plannerShowSchedule && plannerSubtasks.length > 0 && (
            <>
            <div style={{ display: 'flex', gap: '14px', marginBottom: '14px' }}>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)' }}>BAŞLANGIÇ TARİHİ</label>
                <input
                  type="date"
                  value={plannerStartDate}
                  onChange={(e) => setPlannerStartDate(e.target.value || todayStr)}
                  style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', padding: '8px 12px', fontSize: '13px', outline: 'none' }}
                />
                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>İşe zaten başlamışsan geriye alabilirsin — varsayılan bugün.</span>
              </div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)' }}>KAÇ İŞ GÜNÜ İÇİNDE?</label>
                <input
                  type="number"
                  min="1"
                  value={plannerDeadlineDays}
                  onChange={(e) => setPlannerDeadlineDays(e.target.value)}
                  style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', padding: '8px 12px', fontSize: '13px', outline: 'none' }}
                />
                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  Son tarih: <strong style={{ color: 'var(--text-secondary)' }}>{new Date(`${plannerDeadline}T00:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '14px', marginBottom: '14px' }}>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)' }}>DEDİKE % ({plannerDedication})</label>
                <input
                  type="range"
                  min="10"
                  max="100"
                  step="5"
                  value={plannerDedication}
                  onChange={(e) => setPlannerDedication(parseInt(e.target.value, 10))}
                  style={{ width: '100%' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '18px' }}>
              <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)' }}>DEDİKE %, TAKVİMDE NASIL UYGULANSIN?</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" onClick={() => setPlannerMode('skip-days')}
                  style={{
                    flex: 1, padding: '10px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer',
                    background: plannerMode === 'skip-days' ? 'var(--accent-color)' : 'var(--bg-tertiary)',
                    color: plannerMode === 'skip-days' ? 'var(--on-accent)' : 'var(--text-secondary)', border: '1px solid var(--border-color)'
                  }}>
                  📅 Haftada gün atla<br /><span style={{ fontSize: '10.5px', fontWeight: 400, opacity: 0.85 }}>Kullanılan günler tam 09-18</span>
                </button>
                <button type="button" onClick={() => setPlannerMode('shorten-hours')}
                  style={{
                    flex: 1, padding: '10px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer',
                    background: plannerMode === 'shorten-hours' ? 'var(--accent-color)' : 'var(--bg-tertiary)',
                    color: plannerMode === 'shorten-hours' ? 'var(--on-accent)' : 'var(--text-secondary)', border: '1px solid var(--border-color)'
                  }}>
                  ⏱️ Her gün saati kısalt<br /><span style={{ fontSize: '10.5px', fontWeight: 400, opacity: 0.85 }}>Hiçbir gün tamamen boş kalmaz</span>
                </button>
              </div>
            </div>

            {/* Önizleme (Gantt-tarzı gün ızgarası) */}
            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '14px', marginBottom: '16px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '8px', textTransform: 'uppercase' }}>Önizleme</div>
              {!plannerDeadline ? (
                <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', fontStyle: 'italic' }}>Bir son tarih seç.</div>
              ) : plannerSubtasks.length === 0 ? (
                <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', fontStyle: 'italic' }}>Henüz alt görev eklenmedi.</div>
              ) : plannerSchedule.usedDays.length === 0 ? (
                <div style={{ fontSize: '12.5px', color: 'var(--danger-color)' }}>Bu tarih aralığında kullanılabilir hafta içi gün yok.</div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: `140px repeat(${plannerSchedule.usedDays.length}, 34px)`, gap: '2px', minWidth: 'max-content' }}>
                    <div />
                    {plannerSchedule.usedDays.map(d => (
                      <div key={d} style={{ fontSize: '9.5px', color: 'var(--text-muted)', textAlign: 'center', writingMode: 'vertical-rl', height: '36px' }}>
                        {d.slice(5)}
                      </div>
                    ))}
                    {plannerSubtasks.map(sub => (
                      <React.Fragment key={sub.id}>
                        <div style={{ fontSize: '11.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' }}>{sub.name}</div>
                        {plannerSchedule.usedDays.map(d => {
                          const p = plannerSchedule.placements.find(pl => pl.subtaskId === sub.id && pl.dateStr === d);
                          // İSTEK (kullanıcı geri bildirimi: "burada iki adet blok görmeyi
                          // beklerdim, biri 9-12 diğeri 13-18, şuan sadece 9-12 görünüyor —
                          // tabi bu iki subtask demek değil, sessionları ifade eder tek
                          // subtask karşısında"): öğleyi aşan bir yerleştirmenin ek seansı
                          // (afternoonSplit) önizlemede de İKİNCİ, ayrı renkli bir bar olarak
                          // görünür — tek subtask satırında iki bağımsız seans bloğu.
                          if (p && p.afternoonSplit) {
                            return (
                              <div key={d} style={{ height: '22px', borderRadius: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                <div title={`${p.startTime}-${p.endTime}`} style={{ flex: 1, background: 'var(--accent-color)', borderRadius: '3px 3px 0 0' }} />
                                <div title={`${p.afternoonSplit.startTime}-${p.afternoonSplit.endTime} (ek seans)`} style={{ flex: 1, background: '#ffa726', borderRadius: '0 0 3px 3px' }} />
                              </div>
                            );
                          }
                          return (
                            <div key={d} title={p ? `${p.startTime}-${p.endTime}` : ''} style={{
                              height: '22px', borderRadius: '4px',
                              background: p ? 'var(--accent-color)' : 'var(--bg-tertiary)'
                            }} />
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              )}
              {plannerSubtasks.length > 0 && plannerDeadline && (
                <div style={{ marginTop: '10px', fontSize: '12px', color: plannerSchedule.fits ? 'var(--text-secondary)' : 'var(--danger-color)' }}>
                  Gerekli: {plannerSchedule.totalRequiredHours}sa · Kullanılabilir: {Math.round(plannerSchedule.totalAvailableHours * 10) / 10}sa
                  {!plannerSchedule.fits && ` — bu tempoyla ${Math.round(plannerSchedule.shortfallHours * 10) / 10} saat sığmıyor, son tarihi ilerlet veya dedike %'ni artır.`}
                </div>
              )}
            </div>
            </>
            )}

            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" onClick={() => setPlannerProject(null)}
                style={{ flex: 1, background: 'var(--bg-hover)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-secondary)', padding: '10px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                Kapat
              </button>
              {plannerShowSchedule && (
                <button
                  type="button"
                  disabled={!plannerTaskName.trim() || !plannerDeadline || plannerSubtasks.length === 0}
                  onClick={handleApplyPlanner}
                  style={{
                    flex: 1, background: 'var(--accent-color)', border: 'none', borderRadius: '8px', color: 'var(--on-accent)',
                    padding: '10px', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                    opacity: (!plannerTaskName.trim() || !plannerDeadline || plannerSubtasks.length === 0) ? 0.5 : 1
                  }}
                >
                  Uygula — Takvime Yaz
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {createModal && (
        <div
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(var(--sh-rgb), 0.6)', backdropFilter: 'blur(8px)', zIndex: 2000,
            display: 'flex', alignItems: 'center', justifyContent: 'center'
          }}
          onClick={() => setCreateModal(null)}
        >
          <div
            style={{
              width: '340px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)',
              borderRadius: '12px', padding: '20px', boxShadow: '0 20px 40px rgba(var(--sh-rgb), 0.5)', color: 'var(--text-strong)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 14px 0', fontSize: '15px', fontWeight: 700 }}>
              {createModal.type === 'client' ? 'Yeni Müşteri' : `"${createModal.clientName}" için Yeni Proje`}
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!createModalInput.trim()) return;
                if (createModal.type === 'client') {
                  await handleCreateClient(createModalInput);
                } else {
                  await handleCreateProject(createModal.clientName, createModal.clientPath, createModalInput);
                }
                setCreateModal(null);
                setCreateModalInput('');
              }}
            >
              <input
                type="text"
                autoFocus
                value={createModalInput}
                onChange={(e) => setCreateModalInput(e.target.value)}
                placeholder={createModal.type === 'client' ? 'Müşteri adı...' : 'Proje adı...'}
                style={{
                  width: '100%', padding: '8px 12px', fontSize: '13px', marginBottom: '16px',
                  background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px',
                  color: 'var(--text-primary)', outline: 'none', boxSizing: 'border-box'
                }}
              />
              {createModal.type === 'project' && (
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', margin: '-4px 0 16px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                  <span>Şablon</span>
                  <select value={projectTpl} onChange={(e) => changeProjectTpl(e.target.value as ProjectTpl)} aria-label="Proje şablonu"
                    style={{ padding: '8px 10px', fontSize: '13px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none', cursor: 'pointer' }}>
                    <option value="checklist">Başlangıç kontrol listesi (kapsam, mimari, güvenlik…)</option>
                    <option value="faz">Faz planı (Plan görünümüne hazır evreler)</option>
                    <option value="bos">Boş proje</option>
                  </select>
                </label>
              )}
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setCreateModal(null)}
                  style={{
                    flex: 1, background: 'var(--bg-hover)', border: '1px solid var(--border-color)', borderRadius: '8px',
                    color: 'var(--text-secondary)', padding: '10px', fontSize: '13px', fontWeight: 600, cursor: 'pointer'
                  }}
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={!createModalInput.trim()}
                  style={{
                    flex: 1, background: 'var(--accent-color)', border: 'none', borderRadius: '8px',
                    color: 'var(--on-accent)', padding: '10px', fontSize: '13px', fontWeight: 600,
                    cursor: createModalInput.trim() ? 'pointer' : 'not-allowed', opacity: createModalInput.trim() ? 1 : 0.5
                  }}
                >
                  Oluştur
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
