import React, { useState, useEffect, useRef, useMemo } from 'react';
import NoteFactoryView from './NoteFactoryView';
import type { Track } from './MusicPlayerView';
import {
  Play, Pause, RotateCcw, Clock, CheckSquare, FileText, BarChart2, GripVertical, Music, Plus, Check, SkipForward, SkipBack, AlertTriangle, Sun, Sparkles, RefreshCw
} from 'lucide-react';
import { generateWeeklySummary, isGeminiConfigured } from '../services/geminiMentor';
import Hourglass from './Hourglass';

const POMODORO_TOTAL_SECONDS = 25 * 60;

interface DashboardViewProps {
  onProcessInput: (input: any) => Promise<any>;
  folders: string[];
  notes: any[];
  tags: string[];
  fileContents: Record<string, string>;
  onSelectNote: (path: string) => void;
  onSaveNote: (path: string, content: string) => Promise<void>;
  
  // Music player props
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayPause: () => void;
  onNext: () => void;
  onPrev: () => void;

  // Projede yazılan kodun ne için gerekli olduğunu açıklayan Türkçe yorum satırı (Kural 5):
  // Global Pomodoro sayacının props'ları.
  pomodoroSeconds: number;
  isPomodoroRunning: boolean;
  onTogglePomodoro: () => void;
  onResetPomodoro: () => void;
  // BUG DÜZELTMESİ: native window.confirm() yerine App.tsx'teki paylaşılan uygulama-içi
  // onay modalını kullanır (confirm() gerçek bir pencere blur/focus olayı tetiklemediği
  // için odağa dayalı temizleme mekanizmaları silme onayı sırasında hiç çalışmıyordu).
  onRequestConfirm?: (message: string, onConfirm: () => void) => void;
}

export default function DashboardView({
  onProcessInput,
  folders,
  notes,
  tags,
  fileContents,
  onSelectNote,
  onSaveNote,
  currentTrack,
  isPlaying,
  onPlayPause,
  onNext,
  onPrev,
  pomodoroSeconds,
  isPomodoroRunning,
  onTogglePomodoro,
  onResetPomodoro,
  onRequestConfirm
}: DashboardViewProps) {
  
  // Widget sıralama durumunu localStorage'dan al veya varsayılanı kullan
  const [widgetOrder, setWidgetOrder] = useState<string[]>(() => {
    const saved = localStorage.getItem('dashboard_widget_order_v2');
    const order = saved ? JSON.parse(saved) : ['todayReview', 'weeklySummary', 'pomodoro', 'recentNotes', 'taskSummary', 'productivity', 'musicPlayer'];
    const filtered = order.filter((id: string) => id !== 'notfactory');
    // Daha önce kaydedilmiş sıralamalarda yeni "todayReview" widget'ı yoksa başa ekle.
    if (!filtered.includes('todayReview')) {
      filtered.unshift('todayReview');
    }
    // Aynı şekilde, önceden kaydedilmiş sıralamalarda yeni "weeklySummary" widget'ı
    // yoksa (mevcut kullanıcılar) todayReview'dan hemen sonraya ekle.
    if (!filtered.includes('weeklySummary')) {
      const idx = filtered.indexOf('todayReview');
      filtered.splice(idx >= 0 ? idx + 1 : 0, 0, 'weeklySummary');
    }
    return filtered;
  });

  const [draggedOverId, setDraggedOverId] = useState<string | null>(null);
  
  // Projede yazılan kodun ne için gerekli olduğunu açıklayan Türkçe yorum satırı (Kural 5):
  // Yazma hızları sıfırlandığında Gösterge Paneli bileşeninin anında güncellenmesini sağlayan tetikleyici state.
  const [resetTrigger, setResetTrigger] = useState(0);

  // Quick Todo States
  const [todoInput, setTodoInput] = useState('');
  const [todoSuccess, setTodoSuccess] = useState(false);

  const formatTime = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Son güncellenen notları sırala (excalidraw hariç)
  const recentNotes = useMemo(() => {
    return [...notes]
      .filter(n => n.type === 'note')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 5);
  }, [notes]);

  // Gelen kutusundaki tamamlanmamış görevleri tara
  const pendingInboxTasks = useMemo(() => {
    const inboxContent = fileContents['inbox.md'] || '';
    const lines = inboxContent.split('\n');
    const tasks: string[] = [];
    let isInTable = false;
    lines.forEach(line => {
      const trimmed = line.trim();
      if (trimmed.toLowerCase().startsWith('tablo:')) {
        isInTable = true;
        return;
      }
      if (isInTable) {
        if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('---') || trimmed.toLowerCase().startsWith('tablo:')) {
          isInTable = false;
        } else {
          return;
        }
      }
      if (trimmed.startsWith('- [ ]')) {
        const text = line.replace(/[-*+]\s+\[\s*\]/, '').trim();
        if (text) tasks.push(text);
      }
    });
    return tasks.slice(0, 5);
  }, [fileContents]);

  // Günlük Özet: geciken görevler + bugüne düşen görevler (tüm notlar taranır)
  const todayReview = useMemo(() => {
    const dueRegex = /\[due:(\d{4}-\d{2}-\d{2})(?:\s\d{2}:\d{2})?\]/;
    const cleanText = (raw: string) => raw
      .replace(/\[due:\d{4}-\d{2}-\d{2}(?:\s\d{2}:\d{2})?\]/g, '')
      .replace(/\[(?:plannedtime|time|window):\d{2}:\d{2}-\d{2}:\d{2}\]/g, '')
      .replace(/\[(?:priority|p):[a-zçığşü]+\]/gi, '')
      .replace(/\[repeat:[a-zçığşü]+\]/gi, '')
      .replace(/\[(?:started|baslangic|başlangıç|başlama):[^\]]+\]/gi, '')
      .replace(/\[(?:completed|tamamlanma):[^\]]+\]/gi, '')
      .replace(/\[status:[a-z0-9_-]+\]/gi, '')
      .replace(/\[flag:[a-z]+\]/gi, '')
      .replace(/\[type:(?:bug|feature|chore)\]/gi, '')
      .replace(/\[(?:outcome|dakiklik):[^\]]+\]/gi, '')
      .replace(/\[(?:project|proje):[^\]]+\]/gi, '')
      .replace(/\[başlama:[^\]]+\]/gi, '')
      .replace(/#[a-zA-Z0-9_çığşüöÇİĞŞÜÖ]+/g, '')
      .trim();

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayStr = `${todayStart.getFullYear()}-${String(todayStart.getMonth() + 1).padStart(2, '0')}-${String(todayStart.getDate()).padStart(2, '0')}`;

    interface DueTask { path: string; noteName: string; text: string; dueDate: string; }
    const overdue: DueTask[] = [];
    const dueToday: DueTask[] = [];

    notes.filter(n => n.type === 'note').forEach(note => {
      const content = fileContents[note.path] || '';
      const noteName = note.name || note.path.split('/').pop() || note.path;
      content.split('\n').forEach(line => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('- [ ]')) return;
        const dm = trimmed.match(dueRegex);
        if (!dm) return;
        const entry = { path: note.path, noteName, text: cleanText(trimmed.substring(5)), dueDate: dm[1] };
        if (dm[1] === todayStr) dueToday.push(entry);
        else if (dm[1] < todayStr) overdue.push(entry);
      });
    });

    overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return { overdue, dueToday };
  }, [notes, fileContents]);

  // Verimlilik Analiz Verileri
  const stats = useMemo(() => {
    let completed = 0;
    let pending = 0;
    let totalWords = 0;
    notes.filter(n => n.type === 'note').forEach(n => {
      const content = fileContents[n.path] || '';
      totalWords += content.trim().split(/\s+/).filter(w => w.length > 0).length;
      let isInTable = false;
      content.split('\n').forEach(l => {
        const trimmed = l.trim();
        if (trimmed.toLowerCase().startsWith('tablo:')) {
          isInTable = true;
          return;
        }
        if (isInTable) {
          if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('---') || trimmed.toLowerCase().startsWith('tablo:')) {
            isInTable = false;
          } else {
            return;
          }
        }
        if (trimmed.startsWith('- [x]') || trimmed.startsWith('- [X]')) completed++;
        else if (trimmed.startsWith('- [ ]')) pending++;
      });
    });
    return { completed, pending, totalWords, totalNotes: notes.filter(n => n.type === 'note').length };
  }, [notes, fileContents]);

  // Projede yazılan kodun ne için gerekli olduğunu açıklayan Türkçe yorum satırı (Kural 5):
  // Haftalık AI özeti için ham veri: son 7 gün içinde düzenlenen notlar + o notlardaki
  // tamamlanmış görev sayısı. Bu SADECE yerel (API çağrısı olmayan) bir özet — asıl AI
  // çağrısı bunun metne çevrilmiş halini (weeklyDigestText) TEK SEFER kullanır.
  const weeklyDigest = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentlyEdited = notes.filter(n => n.type === 'note' && n.updatedAt >= sevenDaysAgo);
    let completedTasksInRecent = 0;
    recentlyEdited.forEach(n => {
      const content = fileContents[n.path] || '';
      content.split('\n').forEach(l => {
        const trimmed = l.trim();
        if (trimmed.startsWith('- [x]') || trimmed.startsWith('- [X]')) completedTasksInRecent++;
      });
    });
    return { recentlyEdited, completedTasksInRecent };
  }, [notes, fileContents]);

  const weeklyDigestText = useMemo(() => {
    const { recentlyEdited, completedTasksInRecent } = weeklyDigest;
    if (recentlyEdited.length === 0) return '';
    const noteList = recentlyEdited.slice(0, 20).map(n => n.name).join(', ');
    return `Son 7 günde düzenlenen not sayısı: ${recentlyEdited.length}. Düzenlenen notlardan bazıları: ${noteList}. Bu notlar içindeki tamamlanmış (işaretlenmiş) görev sayısı: ${completedTasksInRecent}.`;
  }, [weeklyDigest]);

  const getWeekStartKey = (): string => {
    const now = new Date();
    const day = now.getDay();
    const diff = (day === 0 ? -6 : 1) - day;
    const monday = new Date(now);
    monday.setDate(now.getDate() + diff);
    monday.setHours(0, 0, 0, 0);
    return monday.toISOString().split('T')[0];
  };

  const [weeklySummaryText, setWeeklySummaryText] = useState<string | null>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem('weekly_summary_cache') || 'null');
      if (cached && cached.weekKey === getWeekStartKey()) return cached.summary;
      return null;
    } catch (e) {
      return null;
    }
  });
  const [isGeneratingWeeklySummary, setIsGeneratingWeeklySummary] = useState(false);
  const [weeklySummaryError, setWeeklySummaryError] = useState<string | null>(null);

  const handleGenerateWeeklySummary = async () => {
    if (!weeklyDigestText || isGeneratingWeeklySummary) return;
    setIsGeneratingWeeklySummary(true);
    setWeeklySummaryError(null);
    try {
      const { summary } = await generateWeeklySummary(weeklyDigestText);
      setWeeklySummaryText(summary);
      localStorage.setItem('weekly_summary_cache', JSON.stringify({ weekKey: getWeekStartKey(), summary }));
    } catch (err: any) {
      setWeeklySummaryError(err?.message || 'Özet oluşturulamadı.');
    } finally {
      setIsGeneratingWeeklySummary(false);
    }
  };

  // Quick Todo form submit
  const handleQuickTodoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!todoInput.trim()) return;

    const inboxPath = 'inbox.md';
    const currentInbox = fileContents[inboxPath] || '';
    const updated = currentInbox ? `${currentInbox.trimEnd()}\n- [ ] ${todoInput.trim()}\n` : `- [ ] ${todoInput.trim()}\n`;
    await onSaveNote(inboxPath, updated);
    setTodoInput('');
    setTodoSuccess(true);
    setTimeout(() => setTodoSuccess(false), 2000);
  };

  // HTML5 Drag and Drop Handlers
  const handleDragStart = (e: React.DragEvent, id: string) => {
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    setDraggedOverId(id);
  };

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    setDraggedOverId(null);
    const sourceId = e.dataTransfer.getData('text/plain');
    if (sourceId === targetId) return;

    const sourceIdx = widgetOrder.indexOf(sourceId);
    const targetIdx = widgetOrder.indexOf(targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;

    const newOrder = [...widgetOrder];
    newOrder.splice(sourceIdx, 1);
    newOrder.splice(targetIdx, 0, sourceId);

    setWidgetOrder(newOrder);
    localStorage.setItem('dashboard_widget_order_v2', JSON.stringify(newOrder));
  };

  // Render Widget Content
  const renderWidgetContent = (id: string) => {
    switch (id) {
      case 'notfactory':
        return (
          <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <Plus size={16} style={{ color: 'var(--accent)' }} />
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Hızlı Giriş</span>
            </div>
            <div style={{ flex: 1 }}>
              <NoteFactoryView
                onProcessInput={onProcessInput}
                folders={folders}
                notes={notes}
                tags={tags}
              />
            </div>
          </div>
        );

      case 'todayReview': {
        const { overdue, dueToday } = todayReview;
        const isEmpty = overdue.length === 0 && dueToday.length === 0;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sun size={16} style={{ color: 'var(--warning-color)' }} />
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Bugün</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, overflowY: 'auto', maxHeight: '220px' }}>
              {isEmpty ? (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>Geciken veya bugüne düşen görev yok. 🎉</div>
              ) : (
                <>
                  {overdue.map((t, idx) => (
                    <div
                      key={`o-${idx}`}
                      onClick={() => onSelectNote(t.path)}
                      style={{ display: 'flex', flexDirection: 'column', gap: '2px', cursor: 'pointer', padding: '6px 8px', borderRadius: '6px', background: 'rgba(var(--danger-rgb), 0.06)' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <AlertTriangle size={11} style={{ color: 'var(--danger-color)', flexShrink: 0 }} />
                        <span style={{ fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.text || '(başlıksız görev)'}</span>
                      </div>
                      <span style={{ fontSize: '10px', color: 'var(--danger-color)', marginLeft: '17px' }}>{t.dueDate} · {t.noteName}</span>
                    </div>
                  ))}
                  {dueToday.map((t, idx) => (
                    <div
                      key={`t-${idx}`}
                      onClick={() => onSelectNote(t.path)}
                      style={{ display: 'flex', flexDirection: 'column', gap: '2px', cursor: 'pointer', padding: '6px 8px', borderRadius: '6px', background: 'rgba(var(--warning-rgb), 0.06)' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Sun size={11} style={{ color: 'var(--warning-color)', flexShrink: 0 }} />
                        <span style={{ fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.text || '(başlıksız görev)'}</span>
                      </div>
                      <span style={{ fontSize: '10px', color: 'var(--warning-color)', marginLeft: '17px' }}>{t.noteName}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        );
      }

      case 'weeklySummary': {
        if (!isGeminiConfigured()) return null;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Sparkles size={16} style={{ color: 'var(--purple-soft)' }} />
                <span style={{ fontSize: '13px', fontWeight: 600 }}>Haftalık Özet</span>
              </div>
              {weeklySummaryText && (
                <button
                  onClick={handleGenerateWeeklySummary}
                  disabled={isGeneratingWeeklySummary}
                  title="Özeti yenile"
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                >
                  <RefreshCw size={12} className={isGeneratingWeeklySummary ? 'animate-spin' : ''} />
                </button>
              )}
            </div>

            {weeklyDigest.recentlyEdited.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>Bu hafta henüz düzenlenen not yok.</div>
            ) : weeklySummaryError ? (
              <div style={{ fontSize: '11.5px', color: 'var(--danger-color)' }}>{weeklySummaryError}</div>
            ) : weeklySummaryText ? (
              <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.6, color: 'var(--text-primary)' }}>{weeklySummaryText}</p>
            ) : (
              <button
                onClick={handleGenerateWeeklySummary}
                disabled={isGeneratingWeeklySummary}
                style={{
                  padding: '8px 14px', borderRadius: '6px', border: '1px dashed var(--border-color)',
                  background: 'transparent', color: 'var(--text-secondary)', fontSize: '12px', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px'
                }}
              >
                <Sparkles size={12} />
                {isGeneratingWeeklySummary ? 'Oluşturuluyor...' : 'Bu Haftayı Özetle'}
              </button>
            )}
          </div>
        );
      }

      case 'pomodoro':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', height: '100%', justifyContent: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={16} style={{ color: 'var(--accent)' }} />
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Odaklanma Sayacı</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', background: 'var(--bg-tertiary)', padding: '16px', borderRadius: '8px' }}>
              <Hourglass remainingFraction={pomodoroSeconds / POMODORO_TOTAL_SECONDS} active={isPomodoroRunning} size={30} />
              <div style={{ fontSize: '32px', fontWeight: 700, fontFamily: 'monospace' }}>
                {formatTime(pomodoroSeconds)}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={onTogglePomodoro}
                  style={{
                    background: 'var(--accent)',
                    border: 'none',
                    borderRadius: '50%',
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: 'white'
                  }}
                >
                  {isPomodoroRunning ? <Pause size={14} fill="white" /> : <Play size={14} fill="white" style={{ marginLeft: '2px' }} />}
                </button>
                <button
                  onClick={onResetPomodoro}
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '50%',
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: 'var(--text-primary)'
                  }}
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            </div>
          </div>
        );

      case 'recentNotes':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FileText size={16} style={{ color: 'var(--warning-color)' }} />
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Son Düzenlenen Notlar</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {recentNotes.map((note, index) => (
                <div
                  key={index}
                  onClick={() => onSelectNote(note.path)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: 'rgba(var(--ov-rgb), 0.02)',
                    border: '1px solid rgba(var(--ov-rgb), 0.04)',
                    cursor: 'pointer',
                    fontSize: '12px',
                    transition: 'all 0.2s ease'
                  }}
                  className="recent-note-row"
                >
                  <span style={{ fontWeight: 500 }}>📄 {note.name}</span>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    {new Date(note.updatedAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );

      case 'taskSummary':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckSquare size={16} style={{ color: 'var(--success-color)' }} />
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Gelen Kutusu Görevleri</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
              {pendingInboxTasks.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>Planlanmış görev yok</div>
              ) : (
                pendingInboxTasks.map((task, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', padding: '6px 8px', borderRadius: '4px', background: 'rgba(var(--ov-rgb), 0.01)' }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--success-color)' }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{task}</span>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleQuickTodoSubmit} style={{ display: 'flex', gap: '6px', marginTop: 'auto' }}>
              <input
                type="text"
                placeholder="Hızlı todo ekle..."
                value={todoInput}
                onChange={(e) => setTodoInput(e.target.value)}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: '4px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-tertiary)',
                  color: 'var(--text-primary)',
                  fontSize: '11px',
                  outline: 'none'
                }}
              />
              <button
                type="submit"
                style={{
                  background: 'var(--accent)',
                  border: 'none',
                  borderRadius: '4px',
                  color: 'white',
                  padding: '4px 10px',
                  cursor: 'pointer',
                  fontSize: '11px',
                  fontWeight: 500
                }}
              >
                Ekle
              </button>
            </form>
          </div>
        );

      case 'productivity':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <BarChart2 size={16} style={{ color: 'var(--violet)' }} />
                <span style={{ fontSize: '13px', fontWeight: 600 }}>Verimlilik Özet</span>
              </div>
              <button
                onClick={() => {
                  const message = 'Yazma hızı istatistiklerini sıfırlamak istediğinize emin misiniz?';
                  const resetStats = () => {
                    localStorage.removeItem('typing_max_wpm');
                    localStorage.removeItem('typing_total_time_ms');
                    localStorage.removeItem('typing_total_chars');
                    setResetTrigger(prev => prev + 1);
                  };
                  if (onRequestConfirm) {
                    onRequestConfirm(message, resetStats);
                  } else if (confirm(message)) {
                    resetStats();
                  }
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '11px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  transition: 'all 0.2s',
                  fontWeight: '500'
                }}
                onMouseEnter={(e) => e.currentTarget.style.color = '#ff4a5a'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
              >
                Hızları Sıfırla
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div style={{ background: 'rgba(var(--ov-rgb), 0.02)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(var(--ov-rgb), 0.04)' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TOPLAM GÖREV</div>
                <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '2px' }}>{stats.completed + stats.pending}</div>
              </div>
              <div style={{ background: 'rgba(var(--ov-rgb), 0.02)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(var(--ov-rgb), 0.04)' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TAMAMLANAN</div>
                <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '2px', color: 'var(--success-color)' }}>{stats.completed}</div>
              </div>
              <div style={{ background: 'rgba(var(--ov-rgb), 0.02)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(var(--ov-rgb), 0.04)' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TOPLAM KELİME</div>
                <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '2px' }}>{stats.totalWords.toLocaleString()}</div>
              </div>
              <div style={{ background: 'rgba(var(--ov-rgb), 0.02)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(var(--ov-rgb), 0.04)' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TOPLAM NOT</div>
                <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '2px', color: 'var(--violet)' }}>{stats.totalNotes}</div>
              </div>
              
              {/* Projede yazılan kodun ne için gerekli olduğunu açıklayan Türkçe yorum satırı (Kural 5):
                  Dinamik yazma hızı istatistikleri (En Yüksek WPM ve Ortalama WPM). */}
              <div style={{ background: 'rgba(var(--ov-rgb), 0.02)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(var(--ov-rgb), 0.04)' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>EN YÜKSEK HIZ</div>
                <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '2px', color: 'var(--warning-color)' }}>
                  {localStorage.getItem('typing_max_wpm') || '0'} WPM
                </div>
              </div>
              <div style={{ background: 'rgba(var(--ov-rgb), 0.02)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(var(--ov-rgb), 0.04)' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ORTALAMA HIZ</div>
                <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '2px', color: 'var(--blue)' }}>
                  {(() => {
                    const totalChars = Number(localStorage.getItem('typing_total_chars') || '0');
                    const totalTimeMs = Number(localStorage.getItem('typing_total_time_ms') || '0');
                    return totalTimeMs > 0 ? Math.round((totalChars * 12000) / totalTimeMs) : 0;
                  })()} WPM
                </div>
              </div>
            </div>
          </div>
        );

      case 'musicPlayer':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%', justifyContent: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Music size={16} style={{ color: 'var(--accent)' }} />
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Müzik Oynatıcı</span>
            </div>
            {currentTrack ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center', background: 'rgba(var(--sh-rgb), 0.15)', padding: '12px', borderRadius: '8px' }}>
                <div style={{ fontSize: '11px', fontWeight: 500, maxWidth: '240px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  🎵 {currentTrack.name}
                </div>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <button onClick={onPrev} style={{ background: 'transparent', border: 'none', color: 'var(--text-body)', cursor: 'pointer' }}><SkipBack size={14} /></button>
                  <button
                    onClick={onPlayPause}
                    style={{
                      background: 'var(--accent)',
                      border: 'none',
                      borderRadius: '50%',
                      width: '28px',
                      height: '28px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      color: 'white'
                    }}
                  >
                    {isPlaying ? <Pause size={12} fill="white" /> : <Play size={12} fill="white" style={{ marginLeft: '1px' }} />}
                  </button>
                  <button onClick={onNext} style={{ background: 'transparent', border: 'none', color: 'var(--text-body)', cursor: 'pointer' }}><SkipForward size={14} /></button>
                </div>
              </div>
            ) : (
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>Müzik Kutusu sekmesinden müzik başlatın</div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      width: '100%',
      background: 'var(--bg-main)',
      color: 'var(--text-primary)',
      boxSizing: 'border-box',
      overflowY: 'auto'
    }}>
      {/* Dashboard Grid Container */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
        gap: '20px',
        padding: '24px'
      }}>
        {widgetOrder.map((id) => {
          if (id === 'weeklySummary' && !isGeminiConfigured()) return null;
          const isOver = draggedOverId === id;
          return (
            <div
              key={id}
              draggable="true"
              onDragStart={(e) => handleDragStart(e, id)}
              onDragOver={(e) => handleDragOver(e, id)}
              onDrop={(e) => handleDrop(e, id)}
              style={{
                background: 'var(--bg-sidebar)',
                border: isOver ? '1px dashed var(--accent)' : '1px solid rgba(var(--ov-rgb), 0.05)',
                borderRadius: '12px',
                padding: '16px 20px 20px 20px',
                minHeight: '180px',
                display: 'flex',
                flexDirection: 'column',
                position: 'relative',
                transform: isOver ? 'scale(0.98)' : 'scale(1)',
                transition: 'all 0.2s ease',
                boxShadow: '0 4px 6px -1px rgba(var(--sh-rgb), 0.1), 0 2px 4px -1px rgba(var(--sh-rgb), 0.06)'
              }}
            >
              {/* Drag Handle Top Bar */}
              <div style={{
                display: 'flex',
                justifyContent: 'flex-end',
                height: '14px',
                marginBottom: '4px',
                cursor: 'grab'
              }}>
                <GripVertical size={14} style={{ color: 'var(--text-muted)', opacity: 0.4 }} />
              </div>
              
              {/* Widget Main Content */}
              <div style={{ flex: 1 }}>
                {renderWidgetContent(id)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
