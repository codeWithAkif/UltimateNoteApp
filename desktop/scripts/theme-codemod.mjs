#!/usr/bin/env node
// Ham renkleri ortak tema değişkenlerine (src/theme/tokens.css) çevirir ve kapsama raporu verir.
//   node scripts/theme-codemod.mjs            → yalnızca rapor (dosya yazmaz)
//   node scripts/theme-codemod.mjs --write    → dönüştürür
//   node scripts/theme-codemod.mjs --write src/components/KanbanBoard.tsx   → yalnız o dosya(lar)
// Güvence: her dönüşüm koyu temadaki değerle ESKİ ham renge geri çözülür ve karşılaştırılır; uyuşmazsa dosya yazılmaz.
// Dönüştürülmeyenler (SVG öznitelikleri, palet dizileri, birleştirmeli renkler, sahne ekranları) nedeniyle rapor edilir.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const WRITE = process.argv.includes('--write');
const ARGS = process.argv.slice(2).filter(a => !a.startsWith('--') && !/^(anahtarsız\(palet\/mantık\)|kod|stil-değil\(veri nesnesi\)|svg-öznitelik|tabloda-yok|beyaz-yüzey)$/.test(a));

// Kendi koyu "sahne" görünümü olan ekranlar: ham renkleri (örn. beyaz yıkamalar) açık temada tersine dönerse bozulur. Şimdilik dışarıda; sahne değişkenleriyle ayrıca ele alınır.
const SCENE = new Set(['components/StudyTable.tsx', 'components/NoteSpace.tsx', 'components/HoloDesk.tsx', 'components/JarvisCore.tsx', 'components/VoiceMode.tsx', 'components/DeskObjects.tsx', 'components/DevMachine.tsx', 'components/AdventureView.tsx', 'components/CityBuilderView.tsx', 'components/HunterView.tsx', 'components/MindmapView.tsx', 'components/BudgetCharts.tsx', 'components/DiaryView.tsx', 'theme/tokens.css']);

const RE = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[\d.]+\s*)?\)/g;
const hex2 = (n) => (+n).toString(16).padStart(2, '0');
const parse = (c) => {
  c = c.toLowerCase().replace(/\s+/g, '');
  let m = /^#([0-9a-f]{3})$/.exec(c); if (m) { const h = m[1].split('').map(x => x + x).join(''); return { hex: '#' + h, a: 1 }; }
  m = /^#([0-9a-f]{6})$/.exec(c); if (m) return { hex: c, a: 1 };
  m = /^#([0-9a-f]{6})([0-9a-f]{2})$/.exec(c); if (m) return { hex: '#' + m[1], a: Math.round((parseInt(m[2], 16) / 255) * 1000) / 1000 };
  m = /^rgba?\((\d+),(\d+),(\d+)(?:,([\d.]+))?\)$/.exec(c); if (m) return { hex: '#' + hex2(m[1]) + hex2(m[2]) + hex2(m[3]), a: m[4] === undefined ? 1 : parseFloat(m[4]) };
  return null;
};

// ---- eşleme tabloları (koyu temadaki değerler = eski ham renkler)
const OPAQUE = { '#ef4444': '--danger-color', '#f59e0b': '--warning-color', '#10b981': '--success-color', '#6366f1': '--accent-color', '#22c55e': '--green', '#3b82f6': '--blue', '#f97316': '--orange', '#eab308': '--yellow', '#06b6d4': '--cyan', '#8b5cf6': '--violet', '#a855f7': '--purple', '#818cf8': '--accent-soft', '#a5b4fc': '--accent-softer', '#f87171': '--danger-soft', '#34d399': '--success-soft', '#94a3b8': '--text-soft', '#64748b': '--text-dim', '#e2e8f0': '--text-strong-2',
  '#121214': '--bg-primary', '#18181b': '--bg-secondary', '#202024': '--bg-tertiary', '#2d2d34': '--bg-hover', '#27272a': '--border-color', '#3f3f46': '--border-focus', '#f4f4f5': '--text-primary', '#a1a1aa': '--text-secondary', '#71717a': '--text-muted',
  '#1c1c24': '--surface-input', '#141419': '--surface-deep', '#e1e1e6': '--text-body', '#cbd5e1': '--text-faint', '#4ade80': '--green-soft', '#22d3ee': '--cyan-soft', '#fbbf24': '--amber', '#4caf50': '--green-alt', '#ff6b35': '--orange-hot', '#ea580c': '--orange-deep', '#f43f5e': '--rose', '#c084fc': '--purple-soft', '#60a5fa': '--blue-soft', '#059669': '--success-deep', '#16a34a': '--green-deep', '#fca5a5': '--danger-softer', '#86efac': '--green-softer', '#a78bfa': '--violet-soft' };
const CHANNEL = { '#ffffff': '--ov-rgb', '#000000': '--sh-rgb', '#0f172a': '--ink-rgb', '#6366f1': '--accent-rgb', '#ef4444': '--danger-rgb', '#10b981': '--success-rgb', '#f59e0b': '--warning-rgb', '#22c55e': '--green-rgb', '#3b82f6': '--blue-rgb', '#f97316': '--orange-rgb', '#eab308': '--yellow-rgb', '#06b6d4': '--cyan-rgb', '#8b5cf6': '--violet-rgb', '#a855f7': '--purple-rgb', '#00c8ff': '--neon-rgb', '#4ade80': '--green-soft-rgb', '#22d3ee': '--cyan-soft-rgb', '#141419': '--surface-deep-rgb', '#18181b': '--bg-secondary-rgb', '#fbbf24': '--amber-rgb' };
const DARK_VAL = { // koyu temada değişkenin değeri (doğrulama için)
  '--danger-color': '#ef4444', '--warning-color': '#f59e0b', '--success-color': '#10b981', '--accent-color': '#6366f1', '--green': '#22c55e', '--blue': '#3b82f6', '--orange': '#f97316', '--yellow': '#eab308', '--cyan': '#06b6d4', '--violet': '#8b5cf6', '--purple': '#a855f7', '--accent-soft': '#818cf8', '--accent-softer': '#a5b4fc', '--danger-soft': '#f87171', '--success-soft': '#34d399', '--text-soft': '#94a3b8', '--text-dim': '#64748b', '--text-strong-2': '#e2e8f0', '--text-strong': '#ffffff', '--on-accent': '#ffffff',
  '--ov-rgb': '#ffffff', '--sh-rgb': '#000000', '--ink-rgb': '#0f172a', '--accent-rgb': '#6366f1', '--danger-rgb': '#ef4444', '--success-rgb': '#10b981', '--warning-rgb': '#f59e0b', '--green-rgb': '#22c55e', '--blue-rgb': '#3b82f6', '--orange-rgb': '#f97316', '--yellow-rgb': '#eab308', '--cyan-rgb': '#06b6d4', '--violet-rgb': '#8b5cf6', '--purple-rgb': '#a855f7', '--neon-rgb': '#00c8ff',
  '--bg-primary': '#121214', '--bg-secondary': '#18181b', '--bg-tertiary': '#202024', '--bg-hover': '#2d2d34', '--border-color': '#27272a', '--border-focus': '#3f3f46', '--text-primary': '#f4f4f5', '--text-secondary': '#a1a1aa', '--text-muted': '#71717a',
  '--surface-input': '#1c1c24', '--surface-deep': '#141419', '--text-body': '#e1e1e6', '--text-faint': '#cbd5e1', '--green-soft': '#4ade80', '--cyan-soft': '#22d3ee', '--amber': '#fbbf24', '--green-alt': '#4caf50', '--orange-hot': '#ff6b35', '--orange-deep': '#ea580c', '--rose': '#f43f5e', '--purple-soft': '#c084fc', '--blue-soft': '#60a5fa', '--success-deep': '#059669', '--green-deep': '#16a34a', '--danger-softer': '#fca5a5', '--green-softer': '#86efac', '--violet-soft': '#a78bfa',
  '--green-soft-rgb': '#4ade80', '--cyan-soft-rgb': '#22d3ee', '--surface-deep-rgb': '#141419', '--bg-secondary-rgb': '#18181b', '--amber-rgb': '#fbbf24' };
const CSS_KEYS = new Set(['color', 'background', 'backgroundcolor', 'background-color', 'border', 'bordercolor', 'border-color', 'bordertop', 'borderbottom', 'borderleft', 'borderright', 'border-top', 'border-bottom', 'border-left', 'border-right', 'boxshadow', 'box-shadow', 'textshadow', 'text-shadow', 'outline', 'outlinecolor', 'outline-color', 'caretcolor', 'caret-color', 'accentcolor', 'accent-color', 'borderlefcolor', 'filter', 'backgroundimage', 'background-image', 'webkittextfillcolor', '-webkit-text-fill-color', 'columnrulecolor']);
const SVG_ATTRS = new Set(['fill', 'stroke', 'stopcolor', 'stop-color', 'floodcolor', 'lightingcolor']);

const sat = (hex) => { const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; return mx === mn ? { s: 0, l } : { s: (mx - mn) / (1 - Math.abs(2 * l - 1)), l }; };

// ---- TS/TSX için minimal gezgin: her konumun "dize içinde mi" olduğunu bulur
function scanStrings(text) {
  const inStr = new Uint8Array(text.length); // 0 kod/yorum, 1 dize (tırnak), 2 şablon metni, 3 yorum
  let i = 0, n = text.length; const tplStack = []; let depth = 0;
  const eol = (k) => { while (k < n && text[k] !== '\n') k++; return k; };
  while (i < n) {
    const ch = text[i], nx = text[i + 1];
    if (ch === '/' && nx === '/') { const e = eol(i); inStr.fill(3, i, e); i = e; continue; }
    if (ch === '/' && nx === '*') { const e = text.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; inStr.fill(3, i, end); i = end; continue; }
    if (ch === "'" || ch === '"') { // tek satırlık dize; kapanmazsa JSX metnindeki kesme işareti sayılır
      let k = i + 1; while (k < n && text[k] !== ch && text[k] !== '\n') { if (text[k] === '\\') k++; k++; }
      if (text[k] === ch) { inStr.fill(1, i + 1, k); i = k + 1; } else i++;
      continue;
    }
    if (ch === '`') { // şablon: ${…} içi kod
      let k = i + 1;
      while (k < n) {
        if (text[k] === '\\') { inStr[k] = 2; inStr[k + 1] = 2; k += 2; continue; }
        if (text[k] === '`') break;
        if (text[k] === '$' && text[k + 1] === '{') { // ifade: eşleşen } bulunana kadar kod (iç içe şablon sınırlı desteklenir)
          let d = 1, q = k + 2; while (q < n && d > 0) { if (text[q] === '{') d++; else if (text[q] === '}') d--; else if (text[q] === '`') { const e = text.indexOf('`', q + 1); q = e < 0 ? n : e; } q++; }
          k = q; continue;
        }
        inStr[k] = 2; k++;
      }
      i = k + 1; continue;
    }
    i++;
  }
  return inStr;
}

const lineStart = (t, i) => t.lastIndexOf('\n', i - 1) + 1;
const keyBefore = (t, i) => { // eşleşmeden önce, aynı değer içinde en yakın "anahtar:" ve yazı biçimi
  const ls = lineStart(t, i), before = t.slice(ls, i);
  const sm = /\.style\.([A-Za-z]+)\s*=\s*[^=]*$/.exec(before); if (sm) return sm[1].toLowerCase(); // el.style.background = '…'
  const sa = /\.style\[['"]([A-Za-z-]+)['"]\]\s*=\s*[^=]*$/.exec(before); if (sa) return sa[1].toLowerCase();
  const re = /([A-Za-z-]+)\s*:\s*/g; let m, last = null; while ((m = re.exec(before))) last = m;
  if (!last) return null;
  const between = before.slice(last.index + last[0].length);
  if (/[;}]/.test(between) && !/\(/.test(between)) return null; // başka bildirime/nesneye geçilmiş
  return last[1].toLowerCase();
};
const segment = (t, i) => { // eşleşmenin içinde bulunduğu { … } (stil nesnesi ya da CSS kuralı); en çok 3000 karakter geriye/ileriye bakılır
  const lo = Math.max(0, i - 3000), hi = Math.min(t.length, i + 3000);
  let d = 0, a = i; while (a > lo) { const c = t[a - 1]; if (c === '}') d++; else if (c === '{') { if (d === 0) break; d--; } a--; }
  let e = i; d = 0; while (e < hi) { const c = t[e]; if (c === '{') d++; else if (c === '}') { if (d === 0) break; d--; } e++; }
  return t.slice(a, e);
};
const LAYOUT = /(padding|margin|display|fontSize|fontWeight|borderRadius|width|height|flex|gap|cursor|position|transition|alignItems|justifyContent|overflow|lineHeight|textAlign|minWidth|maxWidth|zIndex|flexDirection|whiteSpace|textTransform|letterSpacing|textDecoration|opacity|boxSizing|font-size|font-weight|border-radius|align-items|justify-content|line-height|text-align|min-width|max-width|z-index|flex-direction|white-space|letter-spacing|text-decoration|box-sizing)\s*:/g;
// `const xColor = cond ? '#a' : '#b';` biçimli yerel değişken: yalnız stil nesnesi değeri olarak kullanılıyorsa (rengi hesaplamıyor/birleştirmiyorsa) stil sayılır
const NL = String.fromCharCode(10);
const varUsageOk = (t, from, name) => {
  const body = t.slice(from, Math.min(t.length, from + 9000)), re = new RegExp('(?<![\\w.])' + name + '(?![\\w])', 'g'); let m, n = 0;
  while ((m = re.exec(body))) {
    n++;
    const pre = body.slice(Math.max(0, m.index - 14), m.index), post = body.slice(m.index + name.length, m.index + name.length + 12);
    if (!/([A-Za-z-]+\s*:\s*|\?\s*|:\s*)$/.test(pre) || /^\s*[+*/]|^[0-9a-fA-F]{2}['"`]/.test(post) || /\+\s*$/.test(pre) || /^\s*\(/.test(post)) return false;
  }
  return n > 0;
};
const varStyleKey = (t, i) => {
  let st = lineStart(t, i);
  for (let probe = 0; probe < 6; probe++) {
    const e = t.indexOf(NL, st), line = t.slice(st, e < 0 ? t.length : e);
    const dm = /^\s*(?:const|let)\s+(\w+)\s*(?::[^=]+)?=/.exec(line);
    if (dm) return /colo|bg|border|shadow|tint|fill|stroke|background/i.test(dm[1]) && varUsageOk(t, st + line.length, dm[1]) ? 'color' : null;
    const pl = t.lastIndexOf(NL, st - 2); if (pl < 0) return null; st = pl + 1;
  }
  return null;
};
const styleHead = (t, i) => { // nesnenin hemen öncesi: style={{ , style={ , : React.CSSProperties = , xxxStyle = , sx=
  const lo = Math.max(0, i - 3000); let d = 0, a = i; while (a > lo) { const c = t[a - 1]; if (c === '}') d++; else if (c === '{') { if (d === 0) break; d--; } a--; }
  let head = t.slice(Math.max(0, a - 90), a); return /(style\s*=\s*\{?\s*(\w+\s*\?\s*)?\{?\s*$|CSSProperties[^=;]*=\s*$|[A-Za-z]*[Ss]tyles?\s*(:[^=]+)?=\s*$|\?\s*$|:\s*$)/.test(head.replace(/\s+$/, ' '))
    && (/style/i.test(head) || /CSSProperties/.test(head)); };
const styleLike = (t, i) => { if (styleHead(t, i)) return true; const seg = segment(t, i); const found = new Set(); let m; LAYOUT.lastIndex = 0; while ((m = LAYOUT.exec(seg))) found.add(m[1]); return found.size >= 2; };
const coloredBg = (seg) => { // aynı stil bloğunda renkli (doygun/vurgu) bir arka plan var mı
  const re = /background(?:Color|-color|Image|-image)?\s*:\s*([^;}\n]*)/gi; let m;
  while ((m = re.exec(seg))) {
    const v = m[1];
    if (/var\(--(?:accent|danger|success|warning|green|blue|orange|yellow|cyan|violet|purple)(?!-rgb\)[^)]*\)\s*,?\s*0?\.0)/.test(v) && !/rgba\(var\(--\w+-rgb\),\s*0?\.[0-3]\d*\)/.test(v)) return true;
    for (const c of v.match(new RegExp(RE.source, 'g')) || []) { const p = parse(c); if (p && p.a >= 0.6) { const { s, l } = sat(p.hex); if (s > 0.3 && l > 0.15 && l < 0.85) return true; } }
    if (/gradient/.test(v)) return true;
  }
  return false;
};

function convert(file, text, stats) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/'), isCss = /\.css$/.test(file);
  const inStr = isCss ? null : scanStrings(text);
  const edits = []; const skip = (why, c) => { (stats.skip[why] ||= []).push(c); if (process.argv.includes('--samples') && why === (process.argv[process.argv.indexOf('--samples') + 1])) { const ln = text.slice(0, RE.lastIndex).split('\n').length; console.log('  [' + why + '] ' + rel + ':' + ln + '  ' + text.split('\n')[ln - 1].trim().slice(0, 150)); } if (why === 'tabloda-yok') { const q = parse(c)?.hex + (parse(c)?.a < 1 ? '@' + parse(c).a : ''); (stats.miss[q] ||= {})[rel] = ((stats.miss[q] ||= {})[rel] || 0) + 1; } };
  let m; RE.lastIndex = 0;
  while ((m = RE.exec(text))) {
    const raw = m[0], i = m.index, p = parse(raw); if (!p) continue; stats.total++;
    if (!isCss) { if (inStr[i] === 3) { stats.comment++; continue; } if (inStr[i] === 0) { skip('kod', raw); continue; } }
    else { // CSS: yorum ve özel özellik tanımı (--x: …) atlanır
      const ls = lineStart(text, i), line = text.slice(ls, text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i));
      if (/^\s*--[\w-]+\s*:/.test(line) || /^\s*\/\*|^\s*\*/.test(line)) { stats.comment++; continue; }
      const ob = text.lastIndexOf('{', i), cb = text.lastIndexOf('}', i), pb = ob < 0 ? -1 : text.lastIndexOf('}', ob);
      const sel = ob > cb ? text.slice(Math.max(0, pb + 1), ob) : '';
      if (/\.light-theme|:root/.test(sel)) { skip('tema-bloğu', raw); continue; }
    }
    let key = keyBefore(text, i);
    let trusted = false; // JS stil ataması (el.style.x = '…') ve yalnız stil olarak kullanılan yerel değişken: nesne bağlamı aranmaz
    if (!isCss) {
      const pre = text.slice(lineStart(text, i), i);
      if (/\.style(\.[A-Za-z]+|\[['"][A-Za-z-]+['"]\])\s*=\s*[^=]*$/.test(pre)) trusted = true;
      else if (!key) { const vk = varStyleKey(text, i); if (vk) { key = vk; trusted = true; } }
    }
    // SVG öznitelikleri (fill="#fff"): var() özniteliklerde güvenilir değil → elle
    if (!isCss) { const ls = lineStart(text, i), pre = text.slice(ls, i), am = /([A-Za-z-]+)=["']?[^"']*$/.exec(pre); if (am && SVG_ATTRS.has(am[1].toLowerCase())) { skip('svg-öznitelik', raw); continue; } }
    const keyOk = key && (CSS_KEYS.has(key) || /^(border|outline)[a-z-]*color$/.test(key));
    if (!keyOk) { skip(key ? `anahtar:${key}` : 'anahtarsız(palet/mantık)', raw); continue; }
    // Veri nesnelerindeki `color:` (grafik paleti, kategori rengi) JS'te birleştirilip hesaplanabilir: yalnız gerçek STİL nesnelerinde (yanında yerleşim/yazı özellikleri olan) çevrilir
    if (!isCss && !trusted && !styleLike(text, i)) { skip('stil-değil(veri nesnesi)', raw); continue; }
    // birleştirme: '#xxxxxx' + '33'  /  `${c}…`
    if (!isCss) { const after = text.slice(i + raw.length, i + raw.length + 6), pre = text.slice(Math.max(0, i - 6), i); if (/^['"`]\s*\+/.test(after) || /\+\s*['"`]$/.test(pre)) { skip('birleştirme', raw); continue; } }
    let expr = null, kind = '';
    if (p.a < 1) { const ch = CHANNEL[p.hex]; if (ch) { expr = `rgba(var(${ch}), ${p.a})`; kind = 'kanal'; } }
    else if (p.hex === '#ffffff') {
      if (key === 'color' || key === 'caretcolor' || key === '-webkit-text-fill-color' || key === 'webkittextfillcolor') { expr = coloredBg(segment(text, i)) ? 'var(--on-accent)' : 'var(--text-strong)'; kind = 'beyaz-metin'; }
      else { skip('beyaz-yüzey', raw); continue; }
    } else if (OPAQUE[p.hex]) { expr = `var(${OPAQUE[p.hex]})`; kind = 'düz'; }
    if (!expr) { skip('tabloda-yok', raw); continue; }
    // doğrulama: koyu değerle geri çöz
    const back = (() => { let mm = /^rgba\(var\((--[\w-]+)\), ([\d.]+)\)$/.exec(expr); if (mm) return { hex: DARK_VAL[mm[1]], a: parseFloat(mm[2]) }; mm = /^var\((--[\w-]+)\)$/.exec(expr); return mm ? { hex: DARK_VAL[mm[1]], a: 1 } : null; })();
    if (!back || back.hex !== p.hex || Math.abs(back.a - p.a) > 1e-9) { skip('doğrulama-hatası', raw); continue; }
    edits.push({ i, len: raw.length, expr }); stats.conv++; stats.byKind[kind] = (stats.byKind[kind] || 0) + 1;
  }
  let out = text; for (const e of edits.sort((a, b) => b.i - a.i)) out = out.slice(0, e.i) + e.expr + out.slice(e.i + e.len);
  return { out, n: edits.length, rel };
}

const walk = (d, acc = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, acc); else if (/\.(tsx?|css)$/.test(e.name)) acc.push(p); } return acc; };
let files = walk(ROOT); if (ARGS.length) files = ARGS.map(a => path.resolve(a));
const total = { total: 0, conv: 0, comment: 0, skip: {}, byKind: {} }, perFile = [], sceneLeft = {};
for (const f of files) {
  const rel = path.relative(ROOT, f).replace(/\\/g, '/'); let text = fs.readFileSync(f, 'utf8'); const crlf = text.includes('\r\n'); if (crlf) text = text.replace(/\r\n/g, '\n');
  if (SCENE.has(rel)) { const n = (text.match(RE) || []).length; if (n) sceneLeft[rel] = n; continue; }
  const stats = { total: 0, conv: 0, comment: 0, skip: {}, byKind: {}, miss: {} }; const r = convert(f, text, stats);
  total.total += stats.total; total.conv += stats.conv; total.comment += stats.comment;
  for (const [k, v] of Object.entries(stats.skip)) (total.skip[k] ||= []).push(...v);
  for (const [k, v] of Object.entries(stats.byKind)) total.byKind[k] = (total.byKind[k] || 0) + v;
  for (const [c, fm] of Object.entries(stats.miss)) { total.miss ||= {}; for (const [f2, n] of Object.entries(fm)) { (total.miss[c] ||= {})[f2] = n; } }
  if (stats.total) perFile.push({ rel, total: stats.total, conv: stats.conv, left: stats.total - stats.conv - stats.comment });
  if (WRITE && r.n > 0) fs.writeFileSync(f, (crlf ? r.out.replace(/\n/g, '\r\n') : r.out), 'utf8');
}
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
console.log(`${WRITE ? 'DÖNÜŞTÜRÜLDÜ' : 'RAPOR (yazılmadı)'} · kod renkleri: ${total.total} · dönüştürülen: ${total.conv} (%${pct(total.conv, total.total - total.comment)}) · yorumlar: ${total.comment}`);
console.log('dönüşüm türleri:', JSON.stringify(total.byKind));
console.log('atlananlar (neden → adet):'); Object.entries(total.skip).sort((a, b) => b[1].length - a[1].length).forEach(([k, v]) => { const top = Object.entries(v.reduce((a, c) => { const q = parse(c)?.hex || c; a[q] = (a[q] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, n]) => `${c}×${n}`).join(' '); console.log('  ', String(v.length).padStart(5), k, '·', top); });
console.log('sahne ekranları (şimdilik dışarıda):', JSON.stringify(sceneLeft));
console.log('dosya başına kalan (ilk 14):'); perFile.sort((a, b) => b.left - a.left).slice(0, 14).forEach(f => console.log('  ', String(f.left).padStart(5), `/${f.total}`, f.rel));

if (process.argv.includes('--miss') && total.miss) { console.log('tabloda olmayan renkler (renk · toplam · en çok dosyalar):'); Object.entries(total.miss).map(([c, fm]) => [c, Object.values(fm).reduce((x, y) => x + y, 0), fm]).sort((a, b) => b[1] - a[1]).slice(0, 45).forEach(([c, n, fm]) => console.log('  ', c.padEnd(16), String(n).padStart(3), Object.entries(fm).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f2, k]) => f2.replace('components/', '') + '×' + k).join(' '))); }
