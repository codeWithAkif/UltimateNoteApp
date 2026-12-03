import { fitCal, mapFeat, srcFeat, quadExpand, type CalPoint, type FaceCal, type FaceFeat, type GazeSrc, type RidgeModel } from './face';

// Kayıttan kalibrasyon. İki veri kaynağı vardır, ikisi de aynı motora girer:
//  (1) Top takibi: ekranda bilinen bir yolda giden topu gözle izlerken kare özellikleri kaydedilir (etiket = topun o anki konumu). En temiz veri.
//  (2) Fare: kullanıcı çalışırken fareyi bakışının peşinden sürer (etiket = fare konumu). Daha gürültülü.
// Kayıt kusurludur: göz hedefin biraz gerisinde kalır, kullanıcı ara ara başka yere bakar. Bu yüzden (a) gecikme verilerden seçilir, (b) en kötü uyan örnekler
// elenerek (kırpmalı uyum) yeniden uydurulur, (c) göz sinyali ve model boyutu BLOKLU çapraz doğrulamayla seçilir: ardışık kareler birbirine çok benzediği için
// sıradan (çift/tek) ayırma sonucu olduğundan iyi gösterirdi; bu yüzden zaman olarak bitişik 5 sn'lik bloklar bütünüyle sınama tarafına ayrılır.

export interface RecFrame { t: number; f: FaceFeat }
export interface RecMouse { t: number; x: number; y: number }
/** Eğitim örneği: yüz özellikleri + gerçek ekran konumu + grup (zaman bloğu; çapraz doğrulama grupları bölmez) */
export interface Sample { f: FaceFeat; x: number; y: number; g: number }
export interface FitResult {
  cal: FaceCal; src: GazeSrc; k: number; /** modelin okunur adı (panelde gösterilir) */ model: string; used: number; total: number;
  mean: number; // eğitim hatası (kırpmalı ortalama, px)
  cv: number; // yeni (hiç görmediği) zaman bloklarında tahmini hata (px): gerçek başarı ölçüsü
  region: (number | null)[]; // REG_ROWS×REG_COLS hata haritası (px, satır satır): hangi bölge zayıf
  lag: number; // hedef-bakış gecikmesi (ms)
}
export const REG_COLS = 5, REG_ROWS = 3;
const CHUNK_MS = 5000, FOLDS = 4;

const robustMean = (e: number[], keep = 0.75) => { if (!e.length) return Infinity; const s = [...e].sort((a, b) => a - b), n = Math.max(1, Math.floor(s.length * keep)); return s.slice(0, n).reduce((a, b) => a + b, 0) / n; };

/** Kareleri, (t − gecikme) anındaki hedef konumla eşler. posAt null dönerse kare atılır. Gecikme: göz hedefi biraz geriden izler. */
export function buildSamples(frames: RecFrame[], posAt: (t: number) => { x: number; y: number } | null, lag: number, maxN: number, t0: number, gBase = 0): Sample[] {
  const stride = Math.max(1, Math.ceil(frames.length / maxN)), out: Sample[] = [];
  for (let i = 0; i < frames.length; i += stride) {
    const p = posAt(frames[i].t - lag); if (!p) continue;
    out.push({ f: frames[i].f, x: p.x, y: p.y, g: gBase + Math.floor((frames[i].t - t0) / CHUNK_MS) });
  }
  return out;
}

/** Kırpmalı uyum: en kötü uyan %25 elenir, kalanla yeniden uydurulur (2 tur). */
function trimFit(pts: CalPoint[], W: number, H: number, k: number, src: GazeSrc, rounds = 2): { cal: FaceCal | null; kept: number; errs: number[] } {
  const q = pts.map(p => ({ ...p, f: srcFeat(src, p.f) }));
  let cur = q, r = fitCal(cur, W, H, k);
  for (let t = 0; t < rounds && r.cal; t++) {
    const e = q.map(p => { const m = mapFeat(r.cal!, p.f); return Math.hypot(m.x - p.x, m.y - p.y); });
    const thr = [...e].sort((a, b) => a - b)[Math.floor(e.length * 0.75)];
    cur = q.filter((_, i) => e[i] <= thr);
    const nr = fitCal(cur, W, H, k); if (!nr.cal) break; r = nr;
  }
  if (!r.cal) return { cal: null, kept: 0, errs: [] };
  const cal = r.cal;
  const errs = q.map(p => { const m = mapFeat(cal, p.f); return Math.hypot(m.x - p.x, m.y - p.y); });
  cal.src = src;
  return { cal, kept: cur.length, errs };
}


// ---- ridge (çok sinyalli) model: gerçek kayıtta tek bir göz sinyaliyle sınırlı modelden (≈129 px) belirgin iyi çıktı (doğrusal 12 özellik ≈119, ikinci derece ≈110 px)
const solveLin = (A: number[][], b: number[]) => { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; const d0 = M[c][c] || 1e-12; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d0; for (let q = c; q <= n; q++) M[r][q] -= f * M[c][q]; } } return M.map((r, i) => r[n] / (r[i] || 1e-12)); };
function ridgeSolve(rows: number[][], y: number[], lam: number) {
  const k = rows[0].length, n = rows.length, mu = new Array(k).fill(0), sd = new Array(k).fill(1);
  for (let j = 0; j < k; j++) { mu[j] = rows.reduce((a, r) => a + r[j], 0) / n; sd[j] = Math.sqrt(rows.reduce((a, r) => a + (r[j] - mu[j]) ** 2, 0) / n) || 1; }
  const ym = y.reduce((a, b) => a + b, 0) / n, A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (let t = 0; t < n; t++) { const r = rows[t], z = r.map((v, j) => (v - mu[j]) / sd[j]); for (let i = 0; i < k; i++) { b[i] += z[i] * (y[t] - ym); for (let j = 0; j < k; j++) A[i][j] += z[i] * z[j]; } }
  for (let i = 0; i < k; i++) A[i][i] += lam * n;
  return { mu, sd, w: solveLin(A, b), ym };
}
/** Kırpmalı ridge uyumu (en kötü %22 örnek elenir, 3 tur) */
function trimRidge(train: Sample[], keys: string[], quad: boolean, lam: number): FaceCal | null {
  if (train.length < 40) return null;
  const row = (f: FaceFeat) => { const v = keys.map(k => ((f as any)[k] as number | undefined) ?? 0); return quad ? quadExpand(v) : v; };
  let cur = train, m: ReturnType<typeof ridgeSolve> | null = null, my: ReturnType<typeof ridgeSolve> | null = null;
  for (let r = 0; r < 3; r++) {
    const rows = cur.map(p => row(p.f)); m = ridgeSolve(rows, cur.map(p => p.x), lam); my = ridgeSolve(rows, cur.map(p => p.y), lam);
    const mdl: RidgeModel = { keys, quad, mu: m.mu, sd: m.sd, wx: m.w, wy: my.w, bx: m.ym, by: my.ym };
    const e = train.map(p => { const q = evalR(mdl, p.f); return Math.hypot(q.x - p.x, q.y - p.y); }), thr = [...e].sort((a, b) => a - b)[Math.floor(e.length * 0.78)];
    cur = train.filter((_, i) => e[i] <= thr); if (cur.length < 40) break;
  }
  if (!m || !my) return null;
  return { ax: [], ay: [], rr: { keys, quad, mu: m.mu, sd: m.sd, wx: m.w, wy: my.w, bx: m.ym, by: my.ym } };
}
const evalR = (m: RidgeModel, f: FaceFeat) => mapFeat({ ax: [], ay: [], rr: m }, f);

const BASE_KEYS = ['nx', 'ny', 'yaw', 'pitch', 'roll', 'open', 'gx', 'gy', 'g2x', 'g2y', 'bx', 'by'], HP_KEYS = ['hyw', 'hpt', 'hrl', 'tx', 'ty', 'tz'];
const QUAD_KEYS = ['nx', 'ny', 'yaw', 'pitch', 'g2x', 'g2y', 'bx', 'by', 'gx', 'gy'], QUAD_HP = ['hyw', 'hpt', 'hrl', 'g2x', 'g2y', 'bx', 'by', 'gx', 'gy'];

/** Örneklerden model çıkarır. Adaylar: klasik (göz sinyali i/a/b × 4/7/10 katsayı) ve ridge (doğrusal tüm özellikler, ikinci derece iki özellik kümesi).
 *  Seçim BLOKLU çapraz doğrulamayla yapılır. Gerçek kayıtta ridge adayları klasiğe göre ~%10-20 daha iyiydi. */
export function fitSamples(samples: Sample[], W: number, H: number, lag = 0): FitResult | null {
  if (samples.length < 60) return null;
  const all = (k: string) => samples.every(p => typeof (p.f as any)[k] === 'number');
  const has = (s: GazeSrc) => s === 'i' || samples.every(p => (s === 'a' ? p.f.g2x !== undefined : p.f.bx !== undefined));
  const hp = HP_KEYS.every(all), keysAll = [...BASE_KEYS, ...(hp ? HP_KEYS : [])].filter(all);
  interface Cand { name: string; k: number; src: GazeSrc; fit: (tr: Sample[]) => FaceCal | null }
  const cands: Cand[] = [];
  for (const src of ['i', 'a', 'b'] as GazeSrc[]) { if (!has(src)) continue; for (const k of [4, 7, 10]) cands.push({ name: `klasik · ${GAZE_LABEL[src]} · ${k} katsayı`, k, src, fit: tr => trimFit(tr, W, H, k, src).cal }); }
  if (keysAll.length >= 8) {
    cands.push({ name: `ridge · doğrusal · ${keysAll.length} özellik${hp ? ' (3B baş duruşu dahil)' : ''}`, k: 0, src: 'a', fit: tr => trimRidge(tr, keysAll, false, 1e-3) });
    const q1 = QUAD_KEYS.filter(all); if (q1.length >= 6) cands.push({ name: `ridge · ikinci derece · ${q1.length} özellik`, k: 0, src: 'a', fit: tr => trimRidge(tr, q1, true, 1e-3) });
    if (hp) { const q2 = QUAD_HP.filter(all); cands.push({ name: `ridge · ikinci derece · 3B baş duruşu + göz (${q2.length} özellik)`, k: 0, src: 'a', fit: tr => trimRidge(tr, q2, true, 1e-3) }); }
  }
  const fold = (p: Sample) => ((p.g % FOLDS) + FOLDS) % FOLDS;
  let best: { c: Cand; cv: number; errs: { p: Sample; e: number }[] } | null = null;
  for (const c of cands) {
    const errs: { p: Sample; e: number }[] = [];
    for (let f = 0; f < FOLDS; f++) {
      const train = samples.filter(p => fold(p) !== f), test = samples.filter(p => fold(p) === f);
      if (train.length < 40 || test.length < 10) continue;
      const cal = c.fit(train); if (!cal) continue;
      for (const p of test) { const m = mapFeat(cal, p.f); errs.push({ p, e: Math.hypot(m.x - p.x, m.y - p.y) }); }
    }
    if (errs.length < samples.length * 0.5) continue;
    const cv = robustMean(errs.map(x => x.e), 0.8);
    if (!best || cv < best.cv) best = { c, cv, errs };
  }
  if (!best) return null;
  const cal = best.c.fit(samples); if (!cal) return null;
  if (!cal.rr) cal.src = best.c.src;
  const fe = samples.map(p => { const m = mapFeat(cal, p.f); return Math.hypot(m.x - p.x, m.y - p.y); });
  const sum = new Array(REG_COLS * REG_ROWS).fill(0).map(() => [] as number[]);
  for (const { p, e } of best.errs) { const c = Math.min(REG_COLS - 1, Math.max(0, Math.floor((p.x / W) * REG_COLS))), r = Math.min(REG_ROWS - 1, Math.max(0, Math.floor((p.y / H) * REG_ROWS))); sum[r * REG_COLS + c].push(e); }
  return { cal, src: best.c.src, k: best.c.k, model: best.c.name, used: Math.round(samples.length * 0.78), total: samples.length, mean: robustMean(fe), cv: best.cv, region: sum.map(a => (a.length >= 5 ? robustMean(a, 0.8) : null)), lag };
}
const GAZE_LABEL: Record<GazeSrc, string> = { i: 'iris (kapak)', a: 'iris (eksen)', b: 'bakış skoru' };

// ---------------------------------------------------------------- fare kaydı
const mousePos = (mouse: RecMouse[]) => (tm: number): { x: number; y: number } | null => {
  let lo = 0, hi = mouse.length - 1; if (hi < 0 || mouse[0].t > tm) return null;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (mouse[mid].t <= tm) lo = mid; else hi = mid - 1; }
  const a = mouse[lo], b = mouse[lo + 1];
  if (tm - a.t > 500) return null; // fare 0,5 sn'den uzun durmuşsa kullanıcı muhtemelen başka yere bakıyor: örnek atılır
  if (b && b.t - a.t < 150) { const u = (tm - a.t) / (b.t - a.t); return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }; }
  return { x: a.x, y: a.y };
};

/** Kayıttan kalibrasyon çıkarır. Başarısızsa neden: 'az' (az örnek) | 'yayilim' (hedef ekranın geniş bölümüne gitmedi / uyum kurulamadı) */
export function fitRecorded(frames: RecFrame[], mouse: RecMouse[], W: number, H: number): { res: FitResult | null; why?: 'az' | 'yayilim' } {
  if (!frames.length || !mouse.length) return { res: null, why: 'az' };
  const t0 = frames[0].t, pos = mousePos(mouse);
  const lag = pickLag(frames, pos, [0, 100, 200, 300, 400, 500], W, H, t0);
  if (lag === null) return { res: null, why: frames.length < 120 ? 'az' : 'yayilim' };
  const res = fitSamples(buildSamples(frames, pos, lag, 400, t0), W, H, lag);
  return res ? { res } : { res: null, why: 'yayilim' };
}

function pickLag(frames: RecFrame[], pos: (t: number) => { x: number; y: number } | null, lags: number[], W: number, H: number, t0: number): number | null {
  let lag: number | null = null, bestE = Infinity;
  for (const l of lags) {
    const s = buildSamples(frames, pos, l, 300, t0); if (s.length < 80) continue;
    // Yalnız iris sinyaliyle bakmak gecikmeyi yanlış seçtirebilir (iris zayıfsa hiçbir gecikme iyi görünmez): her aday sinyalle denenir, en iyisi sayılır.
    for (const src of ['i', 'a', 'b'] as GazeSrc[]) {
      if (src !== 'i' && !s.every(p => (src === 'a' ? p.f.g2x !== undefined : p.f.bx !== undefined))) continue;
      const r = trimFit(s, W, H, 4, src); if (!r.cal) continue;
      const e = robustMean(r.errs); if (e < bestE) { bestE = e; lag = l; }
    }
  }
  return lag;
}

/** Tanı: her özelliğin hedef konumla korelasyonu (|r|, 0..1) ve yalnız baş / yalnız göz / ikisi birlikte doğrusal modelin açıkladığı varyans (R²).
 *  Gerçek kayıtta hangi sinyalin bilgi taşıdığını ve modelin neden zayıf kaldığını gösterir. */
export interface Diag { corr: { name: string; rx: number; ry: number }[]; r2: { head: number; eye: number; both: number } }
export function diagnose(samples: Sample[], src: GazeSrc): Diag {
  const corr1 = (a: number[], b: number[]) => { const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n; let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; } return saa > 0 && sbb > 0 ? Math.abs(sab / Math.sqrt(saa * sbb)) : 0; };
  const X = samples.map(p => p.x), Y = samples.map(p => p.y), col = (k: keyof FaceFeat) => samples.map(p => (p.f[k] as number | undefined) ?? 0);
  const rows: [string, keyof FaceFeat, keyof FaceFeat][] = [['burun konumu', 'nx', 'ny'], ['baş dönüşü', 'yaw', 'pitch'], ['iris (kapak)', 'gx', 'gy'], ['iris (eksen)', 'g2x', 'g2y'], ['bakış skoru', 'bx', 'by']];
  const corr = rows.filter(([, kx]) => samples.every(p => p.f[kx] !== undefined)).map(([name, kx, ky]) => ({ name, rx: corr1(col(kx), X), ry: corr1(col(ky), Y) }));
  const r2 = (cal: FaceCal | null, pts: Sample[]) => { if (!cal) return 0; const e = pts.map(p => { const m = mapFeat(cal, p.f); return (m.x - p.x) ** 2 + (m.y - p.y) ** 2; }).reduce((a, b) => a + b, 0) / pts.length; const vx = X.reduce((a, b) => a + b, 0) / X.length, vy = Y.reduce((a, b) => a + b, 0) / Y.length; const v = samples.map(p => (p.x - vx) ** 2 + (p.y - vy) ** 2).reduce((a, b) => a + b, 0) / samples.length; return v > 0 ? Math.max(0, 1 - e / v) : 0; };
  const hold = (f: FaceFeat): FaceFeat => ({ ...f, gx: 0.5, gy: 0.5 }); // göz sabitlenir
  const eyeOnly = (f: FaceFeat): FaceFeat => { const g = srcFeat(src, f); return { ...f, nx: 0.5, ny: 0.45, yaw: 0, pitch: 0, gx: g.gx, gy: g.gy }; };
  const full = samples.map(p => ({ ...p, f: srcFeat(src, p.f) }));
  return { corr, r2: { head: r2(fitCal(samples.map(p => ({ ...p, f: hold(p.f) })), undefined, undefined, 3).cal, samples.map(p => ({ ...p, f: hold(p.f) }))), eye: r2(fitCal(samples.map(p => ({ ...p, f: eyeOnly(p.f) })), undefined, undefined, 4).cal, samples.map(p => ({ ...p, f: eyeOnly(p.f) }))), both: r2(fitCal(full, undefined, undefined, 4).cal, full) } };
}

// ---------------------------------------------------------------- top takibi
/** Top takibi kaydından model çıkarır; önceki oturumların örnekleri (prior) varsa onlarla birlikte uydurulur (farklı duruş/gün = daha dayanıklı model). */
export function fitPursuit(frames: RecFrame[], pos: (t: number) => { x: number; y: number }, W: number, H: number, prior: Sample[] = []): { res: FitResult | null; samples: Sample[]; why?: 'az' | 'yayilim'; diag?: Diag } {
  if (frames.length < 150) return { res: null, samples: [], why: 'az' };
  const t0 = frames[0].t;
  // Kamera hattı gecikmesi (yüz kare yakalama + işleme, 100-250 ms) ile göz takip gecikmesi toplanır: 0-900 ms taranır
  const lag = pickLag(frames, pos, Array.from({ length: 19 }, (_, i) => i * 50), W, H, t0);
  if (lag === null) return { res: null, samples: [], why: 'yayilim' };
  const gBase = prior.reduce((a, p) => Math.max(a, p.g), -1) + 1;
  const fresh = buildSamples(frames, (t) => pos(t), lag, 1200, t0, gBase);
  const freshHp = fresh.length > 0 && fresh.every(p => typeof p.f.hyw === 'number');
  if (freshHp) prior = prior.filter(p => typeof p.f.hyw === 'number'); // 3B baş duruşu olmayan eski örnekler bu kayıtla karıştırılmaz
  const res = fitSamples([...prior, ...fresh], W, H, lag);
  return res ? { res, samples: fresh, diag: diagnose(fresh, res.src) } : { res: null, samples: fresh, why: 'yayilim' };
}

// ---------------------------------------------------------------- eğitim verisinin saklanması (cihazda; kare görüntüsü değil, yalnız sayısal özellikler)
const TRAIN_KEY = 'st-train-v1', TRAIN_MAX = 3000;
const FK = ['nx', 'ny', 'yaw', 'pitch', 'gx', 'gy', 'g2x', 'g2y', 'bx', 'by', 'roll', 'open', 'hyw', 'hpt', 'hrl', 'tx', 'ty', 'tz'] as const;
export const loadTrain = (W: number, H: number): Sample[] => {
  try {
    const v = JSON.parse(localStorage.getItem(TRAIN_KEY) || 'null'); if (!v || !Array.isArray(v.rows) || (v.v !== 1 && v.v !== 2)) return [];
    const nk: number = v.v === 1 ? 12 : v.nk;
    return v.rows.map((r: number[]) => { const f: any = {}; FK.slice(0, nk).forEach((k, i) => { f[k] = r[i]; }); return { f: f as FaceFeat, x: r[nk] * W, y: r[nk + 1] * H, g: r[nk + 2] }; });
  } catch { return []; }
};
/** Yalnız tüm aday göz sinyalleri tam olan örnekler saklanır (3B baş duruşu varsa o da); en yeni TRAIN_MAX tanesi tutulur. */
export const saveTrain = (samples: Sample[], W: number, H: number) => {
  try {
    const full = samples.length > 0 && samples.every(p => FK.every(k => typeof p.f[k] === 'number')), nk = full ? FK.length : 12, keys = FK.slice(0, nk);
    const rows = samples.filter(p => keys.every(k => typeof p.f[k] === 'number')).slice(-TRAIN_MAX).map(p => [...keys.map(k => Math.round((p.f[k] as number) * 1e5) / 1e5), Math.round((p.x / W) * 1e4) / 1e4, Math.round((p.y / H) * 1e4) / 1e4, p.g]);
    localStorage.setItem(TRAIN_KEY, JSON.stringify({ v: 2, nk, rows }));
  } catch { /* yoksay */ }
};
export const clearTrain = () => { try { localStorage.removeItem(TRAIN_KEY); } catch { /* yoksay */ } };
export const trainCount = (): number => { try { const v = JSON.parse(localStorage.getItem(TRAIN_KEY) || 'null'); return v && Array.isArray(v.rows) ? v.rows.length : 0; } catch { return 0; } };
