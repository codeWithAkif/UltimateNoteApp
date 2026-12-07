import React from 'react';
import { THEMES, setThemeId, setFx, useThemeId, useFx } from '../theme/themeStore';

// Ayarlar > Görünüm: tema galerisi. Kart, temanın koyu ve açık renklerini ve yazı/onay kutusu karakterini gösterir; seçince anında uygulanır.
// Koyu/açık mod, kenar çubuğundaki mevcut düğmeyle değişir (her tema ikisini de taşır).

const Dots = ({ c }: { c: [string, string, string, string] }) => (
  <span style={{ display: 'inline-flex', gap: 3 }} aria-hidden="true">
    {c.map((x, i) => <i key={i} style={{ width: 16, height: 16, borderRadius: 4, background: x, border: '1px solid rgba(var(--ov-rgb), 0.25)', display: 'inline-block' }} />)}
  </span>
);

export default function ThemeGallery() {
  const cur = useThemeId(), fx = useFx();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, margin: '6px 0 10px' }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)', letterSpacing: '.04em' }}>Tema</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }} role="radiogroup" aria-label="Tema">
        {THEMES.map(t => {
          const on = t.id === cur;
          return (
            <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => setThemeId(t.id)}
              style={{ textAlign: 'left', cursor: 'pointer', padding: '10px 12px', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--text-primary)', background: on ? 'rgba(var(--accent-rgb), 0.12)' : 'var(--bg-tertiary)', border: `1.5px solid ${on ? 'var(--accent-color)' : 'var(--border-color)'}` }}>
              <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <b style={{ fontSize: 13 }}>{t.name}</b>
                {on && <span style={{ fontSize: 10, color: 'var(--accent-color)', fontWeight: 700 }}>seçili</span>}
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.35 }}>{t.hint}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 10.5, color: 'var(--text-secondary)' }}>Koyu <Dots c={t.d} /></span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 10.5, color: 'var(--text-secondary)' }}>Açık <Dots c={t.l} /></span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Yazı: {t.fonts}</span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Onay kutusu: {t.cbLabel}</span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Efekt: {t.fx}</span>
            </button>
          );
        })}
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
        <input type="checkbox" checked={fx} onChange={(e) => setFx(e.target.checked)} style={{ accentColor: 'var(--accent-color)' }} />
        Parıltı ve gölge efektleri (kapatmak telefonda pili ve performansı korur)
      </label>
      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Koyu/açık modu kenar çubuğundaki ay/güneş düğmesiyle değiştirirsiniz; her tema ikisini de taşır.</span>
    </div>
  );
}
