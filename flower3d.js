import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =====================================================================
   서천꽃밭 3D — 고른 꽃이 3D로 피어나는 감상 창 (1~4겹 꽃; 통꽃·국화형·톱니 주름꽃은 아직 2D)
   꽃 설계도(gen·cellP)와 꽃잎·꽃심 붓질(drawFlower)은 앱의 꽃 엔진을 그대로 쓴다.
   3D 쪽은 그 그림을 꽃잎 곡면·꽃심 언덕에 입히고, 피어나는 몸매만 새로 만든다.
   ===================================================================== */
const clamp1 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const sstep = (a, b, v) => { const t = clamp1((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const $ = id => document.getElementById(id);

/* ---------- 1. drawFlower에서 '꽃잎 한 장만', '꽃심만' 그리는 판을 떠낸다 ---------- */
// 앱 엔진의 drawFlower에 들어 있는 3D용 선택지를 그대로 쓴다 (엔진 코드를 오려 붙이지 않는다)
const drawPetalOnly = (g, P, R, o, k, n) => drawFlower(g, P, R, { ...o, onlyPetal: [k, n] });
const drawCenterOnly = (g, P, R, o) => drawFlower(g, P, R, { ...o, onlyCenter: true });

/* ---------- 2. 장면 ---------- */
// 휴대폰(작은 화면·손가락 조작)이나 메모리가 적은 기기는 꽃잎 그림을 작게, 가짓수를 적게 — 메모리와 만드는 시간을 아낀다
const LOW = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 700);
const PX = 600 / 1.34, TEX = LOW ? 512 : 768, TEX_BUDGET = LOW ? 6 : 8;   // 한 송이에 그리는 꽃잎 그림 가짓수 한도
const stage = $('v3dStage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.75 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.3, 40);
camera.up.set(0, 0, 1); camera.position.set(0, -2.75, 2.75);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.enablePan = false; controls.minDistance = 0.8; controls.maxDistance = 7;
controls.autoRotate = true; controls.autoRotateSpeed = 0.6; controls.target.set(0, 0, 0.12);

/* 가까이·멀리: 두 손가락 오므리기·마우스 휠(OrbitControls) + 손가락 하나로도 되게 +/− 단추 */
function zoomTo(f) {
  const off = camera.position.clone().sub(controls.target), d = Math.max(controls.minDistance, Math.min(controls.maxDistance, off.length() * f));
  camera.position.copy(controls.target).add(off.setLength(d)); controls.update();
}
$('v3dIn').onclick = () => zoomTo(0.8); $('v3dOut').onclick = () => zoomTo(1.25);
scene.add(new THREE.HemisphereLight(0xe8ecff, 0x1a1630, 1.35));
const sun = new THREE.DirectionalLight(0xfff4e6, 1.6);
sun.position.set(-1.6, 2.2, 4); sun.castShadow = true;
sun.shadow.mapSize.set(LOW ? 768 : 1024, LOW ? 768 : 1024); sun.shadow.bias = -0.0008; sun.shadow.radius = 6;
Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 10 });
scene.add(sun);
const rim = new THREE.DirectionalLight(0xb9c8ff, 0.7); rim.position.set(2, -2, -1.5); scene.add(rim);

const col = h => { const m = String(h).match(/hsla?\(([-\d.]+),\s*([\d.]+)%,\s*([\d.]+)%/); return m ? new THREE.Color().setHSL(((+m[1] % 360) + 360) % 360 / 360, +m[2] / 100, +m[3] / 100, THREE.SRGBColorSpace) : new THREE.Color(h); };
/* 그림을 GPU로 올린 뒤에는 캔버스를 비운다 — 아이폰은 캔버스 메모리 한도를 넘으면 페이지를 닫아 버린다.
   한 캔버스를 여러 그림이 함께 쓰면 모두 올라간 뒤에 비운다 */
const pend = new Map();
function freeAfterUpload(t) {
  const c = t.image; pend.set(c, (pend.get(c) || 0) + 1);
  t.onUpdate = () => { const n = pend.get(c) - 1; if (n > 0) { pend.set(c, n); return; } pend.delete(c); c.__w = c.width; c.__h = c.height; c.width = c.height = 1; };
  return t;
}
const freeCanvas = (...cs) => cs.forEach(c => { c.width = c.height = 1; });   // 잠깐 쓴 캔버스도 바로 돌려준다
function canvasTex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return freeAfterUpload(t); }
/* 핏줄 돋움: 그림에서 '가늘게 튀는 선'만 골라 볼록하게 — 밝기와 그 둘레 평균의 차이(가는 선은 크게, 넓은 무늬는 테두리만 약하게) */
function veinBump(src) {
  const W = src.width, H = src.height, sm = document.createElement('canvas'); sm.width = W >> 2; sm.height = H >> 2;
  const sg = sm.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(src, 0, 0, sm.width, sm.height);
  const bl = document.createElement('canvas'); bl.width = W; bl.height = H; const bg = bl.getContext('2d'); bg.imageSmoothingQuality = 'high'; bg.drawImage(sm, 0, 0, W, H);
  // 꽃잎 가장자리 띠: 더 크게 흐린 알파로 '가장자리에서 충분히 안쪽'인 곳만 고른다 (테두리 붓선은 돋우지 않는다)
  const sm2 = document.createElement('canvas'); sm2.width = W >> 4; sm2.height = H >> 4; const s2 = sm2.getContext('2d'); s2.imageSmoothingQuality = 'high'; s2.drawImage(src, 0, 0, sm2.width, sm2.height);
  const bl2 = document.createElement('canvas'); bl2.width = W; bl2.height = H; const b2 = bl2.getContext('2d'); b2.imageSmoothingQuality = 'high'; b2.drawImage(sm2, 0, 0, W, H);
  const mk = b2.getImageData(0, 0, W, H).data;
  const a = src.getContext('2d').getImageData(0, 0, W, H), b = bg.getImageData(0, 0, W, H), d = a.data, e = b.data;
  const out = new ImageData(W, H), o = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const al = d[i + 3], ba = e[i + 3];
    let v = 0;
    if (al > 200 && ba > 200) {   // 꽃잎 가장자리(투명 경계)는 돋우지 않는다
      const l1 = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2], l2 = (0.3 * e[i] + 0.59 * e[i + 1] + 0.11 * e[i + 2]) * 255 / ba;
      const c1 = Math.hypot(d[i] - e[i] * 255 / ba, d[i + 1] - e[i + 1] * 255 / ba, d[i + 2] - e[i + 2] * 255 / ba);
      v = Math.min(255, (Math.abs(l1 - l2) * 0.7 + c1 * 0.6) * 4) * Math.max(0, Math.min(1, (mk[i + 3] - 225) / 28));
    }
    o[i] = o[i + 1] = o[i + 2] = v; o[i + 3] = 255;
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(out, 0, 0);
  freeCanvas(sm, bl, sm2, bl2);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return freeAfterUpload(t);
}
function bend(s, phi0, kap) {
  if (Math.abs(kap) < 1e-4) return [s * Math.cos(phi0), s * Math.sin(phi0)];
  return [(Math.sin(phi0 + kap * s) - Math.sin(phi0)) / kap, (Math.cos(phi0) - Math.cos(phi0 + kap * s)) / kap];
}

/* ---------- 3. 꽃 한 송이 ---------- */
let F = null;   // 지금 피어 있는 꽃
function disposeFlower() {
  if (!F) return;
  F.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { for (const k of ['map', 'bumpMap', 'emissiveMap']) if (o.material[k]) o.material[k].dispose(); o.material.dispose(); } });
  scene.remove(F.group); F = null;
}

function buildFlower(P) {
  disposeFlower();
  let F_tick = () => { };
  const group = new THREE.Group(); scene.add(group);
  const SP = !P.fused && (P.many || P.layers >= 3), NT = P.count * P.layers, step = TAU / P.count;
  const FR = P.shape === 'frill' && P.cType === 'heart' && !P.fused;   // 카네이션형: 주름 속꽃잎 꽃심(heart)을 가진 주름꽃만 공처럼 핀다 — 다른 주름꽃은 예전처럼
  const nL = P.layers, rimR = FR ? 0.04 : P.cType === 'stamen' ? 0.035 : P.cType === 'bud' ? 0.045 : Math.max(0.045, P.cR * 0.8);   // 봉오리 속: 귤꼭지처럼 아주 작은 꽃심   // 꽃심 둘레: 꽃잎이 여기서 돋는다 (실 꽃술 꽃은 바늘구멍처럼 좁은 목에서 꽃잎이 모여 돋는다)

  /* 꽃잎 목록: 겹꽃(3겹 이상)은 앱처럼 황금각 나선으로 한 장씩, 1~2겹은 겹마다 고리로 */
  const specs = [];
  if (SP) for (let k = 0; k < NT; k++) {
    const kf = k / (NT - 1) * (nL - 1), k0 = Math.floor(kf), k1 = Math.min(nL - 1, k0 + 1), f = kf - k0, A = P.L[k0], B = P.L[k1];
    specs.push({ k, n: 0, kf, band: Math.round(kf), rot: k * 2.39996, len: lerp(A.len, B.len, f), wmax: lerp(A.wmax, B.wmax, f) });
  } else for (let k = 0; k < nL; k++) for (let n = 0; n < P.count; n++)
    specs.push({ k, n, kf: k, band: k, rot: P.L[k].rot + n * step, len: P.L[k].len, wmax: P.L[k].wmax });
  for (const s of specs) { s.kfn = nL > 1 ? s.kf / (nL - 1) : 0; s.len0 = s.len; }   // len0: 2D에 그려진 꽃잎 길이(그림을 늘릴 기준)
  if (SP && !FR && !P.many && P.count >= 3) {   // 나선 겹꽃의 가장 바깥 한 바퀴: 황금각으로 놓으면 큰 꽃잎 두세 장만 삐죽 나와 세모·네모처럼 보인다 —
    // 바깥 한 바퀴(꽃잎 수만큼)는 같은 길이·같은 벌어짐으로 둘레에 고르게 둘러 동그랗게
    const o = specs.slice(0, P.count), L0 = Math.max(...o.map(q => q.len));
    o.forEach((q, n) => { q.rot = n * step; q.len = q.len0 = L0; q.kfn = 0; q.ring = 1; });   // len0도: 2D가 이제 이 길이로 그린다
    // 둘째 바퀴는 바깥 꽃잎 사이 틈마다 하나씩, 조금 짧게 — 둘레가 꽃잎 수의 두 배로 들쭉날쭉해져 각진 꼴이 사라진다
    if (specs.length >= P.count * 2.5) specs.slice(P.count, P.count * 2).forEach((q, n) => { q.rot = (n + 0.5) * step; q.len = q.len0 = lerp(q.len, L0, 0.55); q.kfn = Math.min(q.kfn, 0.1); q.ring = 2; });
  }
  if (FR && SP) {   // 카네이션형: 꽃심 자리에 작은 꽃잎 두 바퀴를 더 세워 공처럼 속을 채운다(납작한 그림 대신 3D로 선 속꽃잎)
    const Lz = P.L[nL - 1], ex = P.count * 2;
    const Lmx = Math.max(...P.L.map(l => l.len));
    for (const q of specs) q.len = Lmx;   // 모두 같은 길이   // 꽃잎들이 꽃받기에서 바퀴살처럼 사방으로 뻗어 끝이 공 겉면에 모인다   // 안쪽 꽃잎일수록 길게 세워 공처럼 봉긋하게
    for (let q = 0; q < ex; q++) { const f = (q + 1) / ex; specs.push({ k: NT + q, n: 0, kf: nL - 1, band: nL - 1, rot: (NT + q) * 2.39996, len: Lmx, wmax: Lz.wmax * lerp(0.9, 0.6, f), kfn: 1 + 0.3 * f }); }
    specs.forEach((q, i) => { q.kfn = 1.3 * i / (specs.length - 1); });   // 바깥부터 안쪽까지 고르게 — 위아래 어느 층에나 꽃잎이 같은 수로
  }
  const FUSED = !!P.fused; if (FUSED) { specs.splice(1); specs[0].rot = 0; }   // 통꽃: 꽃부리 하나
  let profF = null, shapeCorolla = null;

  /* 꽃잎 그림: 장수가 적으면 한 장씩 따로, 많으면 겹(띠)마다 한 장을 그려 길이에 맞춰 늘려 쓴다 */
  const maxLen = Math.max(...P.L.map(l => l.len)), maxW = Math.max(...P.L.map(l => l.wmax));
  const PB = { x0: -0.06, x1: maxLen * 1.12 + 0.06, y0: -(maxW * 1.35 + 0.1), y1: maxW * 1.35 + 0.1 };
  // 1~2겹: 겹마다 꽃잎 그림을 몇 가지(VAR)만 그려 돌려 쓴다 — 장수가 많아도 그림 가짓수는 한도 안에서
  const unique = !SP, VAR = Math.max(1, Math.floor(TEX_BUDGET / nL)), texCache = new Map();
  function petalTex(sp) {
    const key = unique ? sp.k + ':' + (sp.n % VAR) : 'b' + sp.band;
    if (texCache.has(key)) return texCache.get(key);
    const rep = unique ? specs.find(q => q.k === sp.k && q.n === sp.n % VAR) : specs.find(q => q.band === sp.band);
    const c = document.createElement('canvas'); c.width = c.height = TEX;
    const g = c.getContext('2d');
    g.scale(TEX / (PB.x1 - PB.x0), TEX / (PB.y1 - PB.y0)); g.translate(-PB.x0, -PB.y0); g.scale(1 / PX, 1 / PX);
    drawPetalOnly(g, P, PX, { g: 1, px: PX }, rep.k, rep.n);
    const d = g.getImageData(0, 0, TEX, TEX).data, N = 48, pos = new Float32Array(N), neg = new Float32Array(N);   // 길이 자리마다 실제 너비를 잰다
    for (let q = 0; q < N; q++) {
      const j = Math.min(TEX - 1, Math.round((q + 0.5) / N * TEX)); let lo = TEX, hi = -1;
      for (let i = 0; i < TEX; i++) if (d[(i * TEX + j) * 4 + 3] > 110) { if (i < lo) lo = i; hi = i; }
      const yOf = i => PB.y0 + (i + 0.5) / TEX * (PB.y1 - PB.y0);
      pos[q] = hi < 0 ? 0.01 : Math.max(0.01, yOf(hi)); neg[q] = hi < 0 ? 0.01 : Math.max(0.01, -yOf(lo));
    }
    const rawP = pos.slice(), rawN = neg.slice();
    { const p2 = pos.slice(), n2 = neg.slice();   // 이웃 칸과 견주어 가장 넓은 값으로: 꽃잎 끝의 가는 칸이 너무 좁게 잡히지 않게
      for (let q = 0; q < N; q++) for (let d = -2; d <= 2; d++) { const r = q + d; if (r >= 0 && r < N) { pos[q] = Math.max(pos[q], p2[r]); neg[q] = Math.max(neg[q], n2[r]); } } }
    const hw = x => { const f = clamp1((x - PB.x0) / (PB.x1 - PB.x0)) * N - 0.5, q = Math.max(0, Math.min(N - 2, Math.floor(f))), w = clamp1(f - q);
      return [lerp(pos[q], pos[q + 1], w), lerp(neg[q], neg[q + 1], w)]; };
    let xa = PB.x1; for (let q = 0; q < N; q++) if (pos[q] > 0.012 || neg[q] > 0.012) { xa = PB.x0 + q / N * (PB.x1 - PB.x0); break; }   // 꽃잎 그림이 실제로 시작하는 자리
    const hwRaw = x => { const f = clamp1((x - PB.x0) / (PB.x1 - PB.x0)) * N - 0.5, q = Math.max(0, Math.min(N - 2, Math.floor(f))), w = clamp1(f - q);
      return Math.max(0.004, Math.max(lerp(rawP[q], rawP[q + 1], w), lerp(rawN[q], rawN[q + 1], w))); };   // 다듬지 않은 실제 너비
    let qp0 = 0; for (let q = 1; q < N; q++) if (Math.max(rawP[q], rawN[q]) > Math.max(rawP[qp0], rawN[qp0])) qp0 = q;
    { // 밑동(가장 넓은 자리의 3분의 2까지)은 그림의 빈 가장자리를 그 줄의 꽃잎 빛으로 메운다 —
      // 밑동을 옆으로 넓힐 때 투명한 가장자리까지 넓어져 구멍이 뚫려 보이지 않게
      const img = g.getImageData(0, 0, TEX, TEX), d2 = img.data, jEnd = Math.round(((qp0 + 0.5) / N * 0.67) * TEX);
      // 메울 빛은 가장자리 한 점(테두리 붓선·계단 무늬가 섞여 줄마다 빛이 달라 꽃잎을 가로지르는 줄이 생겼다)이 아니라
      // 조금 안쪽의 빛을, 이웃 줄과 고르게 섞어서 쓴다
      const LO = new Int32Array(jEnd).fill(-1), HI = new Int32Array(jEnd).fill(-1), CA = new Float32Array(jEnd * 3), CB = new Float32Array(jEnd * 3);
      for (let j = 0; j < jEnd; j++) {
        let lo = -1, hi = -1; for (let i = 0; i < TEX; i++) if (d2[(i * TEX + j) * 4 + 3] > 200) { if (lo < 0) lo = i; hi = i; }
        if (lo < 0) continue; LO[j] = lo; HI[j] = hi;
        const inn = Math.max(2, Math.min(TEX >> 8, (hi - lo) >> 4));   // 테두리 붓선 바로 안쪽: 가장자리 빛띠와 이어지게
        for (const [arr, i0, di] of [[CA, lo, 1], [CB, hi, -1]]) {
          let r = 0, g2 = 0, b = 0, n = 0;
          for (let z = inn; z < inn * 3; z++) { const o = ((i0 + di * z) * TEX + j) * 4; r += d2[o]; g2 += d2[o + 1]; b += d2[o + 2]; n++; }
          arr[j * 3] = r / n; arr[j * 3 + 1] = g2 / n; arr[j * 3 + 2] = b / n;
        }
      }
      const SM = Math.max(3, TEX >> 6), avg = (arr, j) => { const c = [0, 0, 0]; let n = 0; for (let q = j - SM; q <= j + SM; q++) if (q >= 0 && q < jEnd && LO[q] >= 0) { c[0] += arr[q * 3]; c[1] += arr[q * 3 + 1]; c[2] += arr[q * 3 + 2]; n++; } return c.map(v => v / Math.max(1, n)); };
      for (let j = 0; j < jEnd; j++) {
        if (LO[j] < 0) continue;
        const ca = avg(CA, j), cb = avg(CB, j);
        // 메우는 폭은 끝 쪽(jEnd)으로 갈수록 부드럽게 줄어 0이 된다 — 메운 곳이 뚝 끊기면 꽃잎 가장자리에 계단이 생긴다
        const tp = 1 - sstep(0.45, 1, j / jEnd), ext2 = Math.round((HI[j] - LO[j]) * 0.5 * tp);
        const eA = Math.min(LO[j], tp >= 1 ? LO[j] : ext2), eB = Math.min(TEX - 1 - HI[j], tp >= 1 ? TEX : ext2);
        for (let i = LO[j] - eA; i < LO[j]; i++) { const o = (i * TEX + j) * 4; d2[o] = ca[0]; d2[o + 1] = ca[1]; d2[o + 2] = ca[2]; d2[o + 3] = 255; }
        for (let i = HI[j] + 1; i <= HI[j] + eB; i++) { const o = (i * TEX + j) * 4; d2[o] = cb[0]; d2[o + 1] = cb[1]; d2[o + 2] = cb[2]; d2[o + 3] = 255; }
      }
      g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(img, 0, 0);
    }
    let qp = 0; for (let q = 1; q < N; q++) if (Math.max(rawP[q], rawN[q]) > Math.max(rawP[qp], rawN[qp])) qp = q;
    const xPeak = PB.x0 + (qp + 0.5) / N * (PB.x1 - PB.x0);   // 꽃잎이 가장 넓은 자리 — 넓히기는 여기보다 밑동 쪽에서만
    // 꽃잎 바깥면(등)용: 무늬 없이 바탕빛 한 가지 — 꽃잎 가운데쯤의 가장 흔한 빛(중앙값)으로 칠하고 꽃잎 꼴(투명도)만 그대로 둔다
    const plain = (() => { const W = TEX, img = g.getImageData(0, 0, W, W), dd = img.data, R = [], G = [], B = [];
      const j0 = Math.round((xa + (xPeak - xa) * 0.35 - PB.x0) / (PB.x1 - PB.x0) * W), j1 = Math.round((xPeak + (PB.x1 - xPeak) * 0.4 - PB.x0) / (PB.x1 - PB.x0) * W);
      for (let j = Math.max(0, j0); j < Math.min(W, j1); j += 3) for (let i = 0; i < W; i += 3) { const o = (i * W + j) * 4; if (dd[o + 3] > 240) { R.push(dd[o]); G.push(dd[o + 1]); B.push(dd[o + 2]); } }
      const med = a => { a.sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 128; };
      const r = med(R), gg = med(G), b = med(B);
      // 가장자리에서 파고드는 무늬(깃털무늬·테두리빛 같은 꽃잎 끝 무늬)는 꽃잎을 꿰뚫은 빛깔이라 등에도 비친다 —
      // 꽃잎 가장자리 띠(밑동 쪽 제외)만 원래 그림을 남기고, 안쪽 점박이·핏줄·밑동 물듦은 바탕빛으로 덮는다
      const sm = document.createElement('canvas'); sm.width = sm.height = W >> 4; const sg = sm.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(c, 0, 0, sm.width, sm.height);
      const bl = document.createElement('canvas'); bl.width = bl.height = W; const bg2 = bl.getContext('2d'); bg2.imageSmoothingQuality = 'high'; bg2.drawImage(sm, 0, 0, W, W);
      const mk = bg2.getImageData(0, 0, W, W).data, xL = xa + (xPeak - xa) * 0.3;
      for (let i = 0; i < W; i++) for (let j = 0; j < W; j++) {
        const o = (i * W + j) * 4, xj = PB.x0 + (j + 0.5) / W * (PB.x1 - PB.x0);
        const yi = PB.y0 + (i + 0.5) / W * (PB.y1 - PB.y0), qq = Math.max(0, Math.min(N - 1, Math.floor((xj - PB.x0) / (PB.x1 - PB.x0) * N)));
        const hh = Math.max(0.005, yi > 0 ? rawP[qq] : rawN[qq]), fr = Math.abs(yi) / hh;   // 꽃잎 가운데 줄 0 → 가장자리 1
        const w = sstep(0.38, 0.6, fr) * sstep(xL, xL + 0.12, xj);
        dd[o] = lerp(r, dd[o], w); dd[o + 1] = lerp(gg, dd[o + 1], w); dd[o + 2] = lerp(b, dd[o + 2], w);
      }
      const pc = document.createElement('canvas'); pc.width = pc.height = W; pc.getContext('2d').putImageData(img, 0, 0); freeCanvas(sm, bl); return canvasTex(pc); })();
    const map = canvasTex(c), out = { map, plain, hw, hwRaw, xPeak, len: rep.len0 ?? rep.len, bump: veinBump(c), xa };
    texCache.set(key, out); return out;
  }

  /* 꽃 몸매(회전면): 봉오리(가늘게 말린 우산) ↔ 활짝(꽃심 둘레에서 솟았다 눕는 그릇).
     안쪽 겹일수록 더 곧게 선다. 꽃잎은 모두 이 몸매 면 위에 놓이고, 겹·날개만 면에서 조금씩 띄워 서로 뚫지 않는다 */
  const GAP = 0.016, LG = 0.026, dSP = Math.min(0.0045, 0.14 / NT);
  const maxOff = SP ? specs.length * dSP : (nL - 1) * LG + GAP;   // (카네이션형 속꽃잎까지)
  const budR = 0.05 + maxOff, xs = (FR || P.cType === 'stamen' || P.cType === 'bud') ? rimR * 0.8 : P.cR * 0.92;   // 카네이션형은 꽃잎이 꽃 한가운데서부터 솟아 꽃심이 안 보인다
  /* 덜 완벽함: 꽃의 씨앗 숫자로 정해지는 '둘레를 따라 부드럽게 바뀌는 흔들림'.
     같은 각도에서는 모든 꽃잎이 같은 만큼 흔들리므로, 맞닿은 이웃끼리는 뚫지 않고 꽃 전체만 들쭉날쭉해진다 */
  const rnd = salt => (mix(P.seed >>> 0, salt) % 10007) / 10007;
  const wave = salt => { const A = [1, 0.55, 0.3].map((w, i) => w * (0.6 + 0.8 * rnd(salt + i))), ph = [0, 1, 2].map(i => rnd(salt + 10 + i) * TAU), sum = A[0] + A[1] + A[2];
    return a => (A[0] * Math.cos(a + ph[0]) + A[1] * Math.cos(2 * a + ph[1]) + A[2] * Math.cos(3 * a + ph[2])) / sum; };
  const tiltW = wave(101), lateW = wave(202), kapW = wave(303);
  const TILT = (0.05 + 0.04 * rnd(7)) * (SP ? 0.3 : 1),   // 나선 겹꽃은 기울기 흔들림을 작게 — 바깥 겹 꽃잎이 안쪽 겹 안으로 파고들지 않게
        LATE = 0.07 + 0.06 * rnd(8);   // 한쪽으로 기운 정도, 둘레 따라 늦게 피는 정도
  const delayAt = a => LATE * (lateW(a) + 1) / 2;
  let eB = 0;   // 꽃 밑동 둘레가 넓어진 정도 — 꽃심·안쪽 꽃잎·바깥 꽃잎이 함께 쓴다
  const CUP0 = 1.02 + 0.1 * rnd(960), CUPK = -0.5 - 0.1 * rnd(961);   // 꽃마다 조금씩 다른 잔 깊이
  // 위에서 내려다본 3D가 2D 그림과 겹쳐지게: 겹마다 다 핀 꽃잎 끝이 닿는 반지름을 2D의 꽃잎 길이 비율에 맞춘다.
  // 예전엔 안쪽 겹일수록 곧게 세워(최대 +0.4rad) 위에서 보면 안쪽 겹이 작은 잔으로 쪼그라들었다 — 바깥 겹보다 눕지는 않되, 2D만큼 닿을 때까지만 세운다
  let CUPT = null;
  const cupA = kfn => {
    if (!CUPT) {
      const R0f = rimR + maxOff + 0.004, Lk = q => { const kf = q * (nL - 1), k0 = Math.floor(kf), k1 = Math.min(nL - 1, k0 + 1); return P.L[k0].len + (P.L[k1].len - P.L[k0].len) * (kf - k0); };
      const reach = (S, a, k) => R0f + bend(S, a, k)[0], L0 = Lk(0), r0 = reach(Math.max(0.2, L0 - xs), CUP0, CUPK);
      CUPT = [];
      for (let i = 0; i <= 20; i++) {
        const q = i / 20, L = Lk(q), S = Math.max(0.1, L - xs), k = CUPK + 0.2 * q, Rt = r0 * L / L0 * (1 - 0.05 * q);   // 안쪽일수록 아주 조금 더 서게(입체감)
        let lo = CUP0 + 0.04 * q, hi = CUP0 + 0.4 * q;
        if (reach(S, lo, k) <= Rt) { CUPT.push(lo); continue; }
        for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; if (reach(S, m, k) > Rt) lo = m; else hi = m; }
        CUPT.push((lo + hi) / 2);
      }
    }
    const f = clamp1(kfn) * 20, i = Math.min(19, Math.floor(f)); return CUPT[i] + (CUPT[i + 1] - CUPT[i]) * (f - i);
  };
  function profile(sv, e, kfn, dphi = 0, dkap = 0) {
    if (profF) return profF(sv, e);
    const s = Math.max(0, sv);
    const R0 = lerp(budR * 0.9, rimR + maxOff + 0.004, eB);   // 꽃잎이 돋는 둘레: 모든 겹·모든 각도가 같은 속도로 넓어진다 (겹 사이·꽃심 둘레에 바닥이 드러나지 않게)
    // 카네이션형(주름꽃): 다 피면 공처럼 — 바깥 겹은 거의 눕다가 아래로 휘어 젖혀지고(꽃 전체로 300도 가까이 벌어짐), 안쪽 겹은 곧게 서서 안으로 오므린다
    // 카네이션형: 꽃잎 방향(옆에서 본 각)을 1도 간격의 층으로 — 가장 바깥은 수평에서 조금 위(7.5°, 양쪽이 165도 벌어짐), 가장 안쪽은 거의 곧게 위.
    // 꽃잎은 곧게 뻗고 길이가 모두 같아, 옆에서 보면 끝이 꽃받기를 가운데로 한 동그라미 위에 놓인다(동그란 방사형)
    const tier = Math.round(clamp1(kfn / 1.3) * 77), tipA = (7.5 + tier) * Math.PI / 180;   // 1도 간격, 가장 바깥은 수평에서 7.5도 위(양쪽이 165도 벌어짐)
    const [ro, zo] = FR ? bend(s, tipA + dphi * 0.2, 0.0001)
      : bend(s, cupA(kfn) + dphi, CUPK + 0.2 * kfn + dkap);   // 오목한 잔: 꽃잎이 솟았다가 끝만 살짝 눕는다(납작하게 눕지 않게)
    const rb = R0 + 0.075 * Math.pow(Math.sin(Math.PI * Math.min(1, s / 1.12)), 0.75), zb = 0.97 * s;   // 밑동은 어느 꽃잎이든 같은 둘레(R0)에서 — 늦게 피는 꽃잎도 밑동은 함께 넓어진다
    return [lerp(rb, R0 + ro, e), lerp(zb, zo, e), 1.25 * s * Math.pow(1 - e, 1.6)];
  }
  /* 피어나는 성격: 꽃마다 다르다(씨앗 숫자로)
     - 겹꽃은 바깥 겹부터 한 겹씩: 안쪽 겹은 바깥 겹이 반쯤 열린 뒤에 열리기 시작한다
     - 'gentle' 고요히 · 'spring' 머금었다 톡 벌어짐 · 'swirl' 말린 우산처럼 돌며 풀림 · 'lop' 한쪽부터 기울어 열림
     다 핀 모습(t=1)은 성격과 상관없이 같다 — 시간만 다르게 흐른다 */
  const BP = ['gentle', 'spring', 'swirl', 'lop'][Math.min(3, (rnd(901) * 4) | 0)];
  const G = nL >= 2 && !FR ? 0.45 + 0.12 * rnd(902) : 0;   // 카네이션형은 안팎 꽃잎이 함께 핀다   // 겹 사이 시차(가장 안쪽 겹이 열리기 시작하는 때)
  const warp = (t, kfn) => clamp1((t - G * kfn) / (1 - G * kfn));
  const ease = u => BP === 'spring' ? 1 - Math.pow(1 - Math.pow(u, 1.8), 3.2) : u * u * (3 - 2 * u);   // spring: 한동안 머금었다가 톡 벌어지고 천천히 자리 잡음(되돌아오는 넘침 없이 — 꽃잎이 서로 뚫지 않게)
  const SWR = BP === 'swirl' ? (0.5 + 0.35 * rnd(903)) * (rnd(904) < 0.5 ? 1 : -1) : 0;   // 풀리며 도는 각(라디안)
  const eOf = (t, kfn, d = 0) => {
    const w = warp(t, kfn), dd = BP === 'lop' ? d * (1 + 2.5 * (1 - w)) : d;   // 한쪽부터: 피는 동안만 둘레 시차를 크게(다 피면 원래대로)
    const u = clamp1((w - dd - (FR ? 0 : 0.12 * kfn)) / 0.88); return ease(u);
  };
  const bloomMs = 7000 * (0.85 + 0.3 * rnd(905)) * (1 + 0.3 * (Math.min(nL, 4) - 1));   // 겹이 많을수록 천천히

  // 무늬가 소박하고 윤기 없는 꽃: 꽃잎이 얇아 살짝 비친다 (불투명도 93%)
  const SHEER = !P.gloss && !P.breaker && !P.eye && !P.spots && !P.net && !P.fuzz && !(P.many && P.many.grad);
  // 솜털 꽃(할미꽃·솜다리처럼): 꽃잎 겉에 보송한 털 — 비스듬히 볼수록 은빛으로 번지는 벨벳 윤기(sheen)
  const MAT = P.fuzz ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial, FUZZ = P.fuzz ? { sheen: 1, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xf4f2ff) } : {};
  const petals = [], FRONT_IN = window._frontIn ?? true;   // 꽃잎 안쪽(윗면)이 앞면인지 — 그림은 안쪽에, 바깥면은 바탕빛만
  const NS = NT > 100 ? 16 : NT > 48 ? 22 : 30, NTv = NT > 100 ? 7 : NT > 48 ? 11 : 18;   // 국화형처럼 꽃잎이 아주 많으면 꽃잎 한 장의 그물을 성기게(가는 꽃잎이라 티가 안 남) — 휴대폰에서도 매끄럽게
  const MERGE = NT > 100, bands = new Map(), merged = [];
  for (const sp of specs) {
    if (FUSED) break;
    const T = petalTex(sp), sc = sp.len / T.len;
    const mat = new MAT({ ...FUZZ, map: T.map, bumpMap: T.bump, bumpScale: 3, alphaTest: 0.45, side: FRONT_IN ? THREE.FrontSide : THREE.BackSide, shadowSide: THREE.DoubleSide, roughness: 0.66, metalness: 0,
      emissive: 0xffffff, emissiveMap: T.map, emissiveIntensity: SHEER ? 0.5 : 0.4, transparent: true, opacity: SHEER ? 0.93 : 0.97, ...(SHEER ? { roughness: 0.85 } : {}) });   // 모든 꽃잎이 살짝 비친다: 소박한 꽃 93%, 무늬 있는 꽃 97%
    const geo = new THREE.PlaneGeometry(1, 1, NS, NTv), uv = geo.attributes.uv, loc = new Float32Array(uv.count * 2);
    // 가로줄(꼭짓점 줄)을 그 길이 자리의 실제 꽃잎 너비에만 촘촘히 깐다 — 가는 밑동도 충분한 줄로 덮여 넓힐 때 틈이 나지 않는다
    for (let v = 0; v < uv.count; v++) {
      const xt = PB.x0 + uv.getX(v) * (PB.x1 - PB.x0), [hp, hn] = T.hw(xt), f = 1 - uv.getY(v);
      const yt = Math.max(PB.y0, Math.min(PB.y1, lerp(-hn * 1.3 - 0.01, hp * 1.3 + 0.01, f)));
      uv.setY(v, 1 - (yt - PB.y0) / (PB.y1 - PB.y0));
      loc[v * 2] = xt * sc; loc[v * 2 + 1] = yt * sc;
    }
    uv.needsUpdate = true;
    const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true;
    const salt = 1000 + sp.k * 37 + sp.n * 7;
    m.userData = { sp, loc, xs0: Math.max(xs, T.xa * sc), hw: x => T.hw(x / sc).map(w => w * sc), hraw: x => T.hwRaw(x / sc) * sc, xPeak: T.xPeak * sc,
      jit: (rnd(salt) - 0.5) * (SP ? 0.08 : 0.06 * step),   // 제자리 안에서 조금 비켜 앉기
      curl: (rnd(salt + 1) - 0.5) * 0.12 };                 // 꽃잎 끝이 살짝 젖혀지거나(−) 오므라짐(+)
    m.userData.plainTex = T.plain; petals.push(m);
    // 국화형(꽃잎 100장 넘게): 같은 그림을 쓰는 꽃잎끼리 한 그물로 묶어 그린다 — 그리는 횟수를 수백 번에서 몇 번으로(휴대폰에서 매끄럽게)
    if (MERGE) { const bk = T; if (!bands.has(bk)) bands.set(bk, { T, mat, items: [] }); bands.get(bk).items.push(m); continue; }
    group.add(m);
    if (FR) { mat.side = THREE.DoubleSide; continue; }   // 카네이션형: 등도 앞면과 같은 그림·같은 밝기로 — 곧게 선 속꽃잎 등이 얼룩덜룩 어둡게 보이지 않게
    // 바깥면(등): 같은 모양에 무늬 없는 바탕빛만
    const back = new THREE.Mesh(geo, new MAT({ ...FUZZ, map: T.plain, alphaTest: 0.45, side: FRONT_IN ? THREE.BackSide : THREE.FrontSide, roughness: 0.7, metalness: 0, emissive: 0xffffff, emissiveMap: T.plain, emissiveIntensity: SHEER ? 0.42 : 0.3, transparent: true, opacity: SHEER ? 0.93 : 0.97, ...(SHEER ? { roughness: 0.85 } : {}) }));
    back.receiveShadow = true; group.add(back);
  }
  for (const { T, mat, items } of bands.values()) {
    const geo = mergeGeometries(items.map(m => m.geometry)), arr = geo.attributes.position.array, VC = items[0].geometry.attributes.position.count;
    items.forEach((m, i) => {   // 꽃잎마다는 묶은 그물의 제 몫(같은 메모리)을 그대로 쓴다
      m.geometry.dispose();
      const view = new THREE.BufferAttribute(arr.subarray(i * VC * 3, (i + 1) * VC * 3), 3);
      m.geometry = { attributes: { position: view }, computeVertexNormals() { }, computeBoundingSphere() { }, dispose() { } };
    });
    const front = new THREE.Mesh(geo, mat); front.castShadow = front.receiveShadow = true; front.userData.sp = { merged: true };
    const back = new THREE.Mesh(geo, new MAT({ ...FUZZ, map: T.plain, alphaTest: 0.45, side: FRONT_IN ? THREE.BackSide : THREE.FrontSide, roughness: 0.7, metalness: 0, emissive: 0xffffff, emissiveMap: T.plain, emissiveIntensity: SHEER ? 0.42 : 0.3, transparent: true, opacity: SHEER ? 0.93 : 0.97, ...(SHEER ? { roughness: 0.85 } : {}) }));
    back.receiveShadow = true; group.add(front, back); merged.push(geo);
  }
  const THIN = NT > 100, colC = [0, 0, 0];
  /* ---------- 통꽃(나팔꽃·종꽃·도라지형): 꽃잎이 밑에서 하나로 붙은 꽃부리 ----------
     2D 꽃부리 그림 한 장을 그대로 입힌 회전면. 그림의 '가운데에서 떨어진 거리'가 곧 꽃부리 면을 따라 잰 길이다.
     붙은 깊이(f)에 따라: 나팔꽃은 가는 관이 길게 오르다 활짝 젖히고, 종꽃은 종처럼 부풀다 끝만 벌어지고, 얕은 통꽃은 별처럼 넓게 눕는다.
     갈래 모양(통꽃 가장자리)은 그림의 투명도로 그대로 오린다 */
  if (FUSED) {
    const f = P.fused.f, kind = f > 0.7 ? 'trumpet' : f > 0.42 ? 'bell' : 'open';
    const E = 1.15, S = LOW ? 768 : 1024;
    const c = document.createElement('canvas'); c.width = c.height = S;
    { const g = c.getContext('2d'); g.translate(S / 2, S / 2); g.scale(S / 2 / E, S / 2 / E); g.scale(1 / PX, 1 / PX); drawPetalOnly(g, P, PX, { g: 1, px: PX }, 0, 'all'); }   // 갈래마다 무늬까지 꽃부리 전체
    const bump = veinBump(c);
    // 바깥면(등)용 바탕빛: 그림을 크게 흐려 무늬를 지우고, 꽃부리 꼴(투명도)만 그대로
    const pc = document.createElement('canvas'); pc.width = pc.height = S;
    { const sm = document.createElement('canvas'); sm.width = sm.height = 24; sm.getContext('2d').drawImage(c, 0, 0, 24, 24);
      const g = pc.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(sm, 0, 0, S, S); g.globalCompositeOperation = 'destination-in'; g.drawImage(c, 0, 0); freeCanvas(sm); }
    const map = canvasTex(c), plain = canvasTex(pc);
    // 꽃부리 몸매: 길이 자리 u(밑동에서 면을 따라 잰 거리)마다 면이 축에서 기운 각 φ. 봉오리 ↔ 활짝을 섞고, 쌓아 올려 (r, z)를 얻는다
    const Lu = E - xs, uT = Math.max(0.08, f - xs), jit = rnd(950) - 0.5;
    const phT = { trumpet: 0.09, bell: 0.3, open: 0.5 }[kind] + 0.05 * jit, phR = { trumpet: 1.55, bell: 1.3, open: 1.42 }[kind] + 0.08 * jit;
    const phOpen = u => phT + (phR - phT) * sstep(uT * (kind === 'bell' ? 0.75 : 0.55), uT + (kind === 'bell' ? 0.1 : 0.16), u) + (kind === 'bell' ? 0.12 * Math.sin(Math.PI * clamp1(u / uT)) : 0);   // 종꽃: 관 가운데가 살짝 부푼다
    const phBud = u => 0.07 - 0.6 * sstep(0.5 * Lu, Lu, u);   // 봉오리: 곧게 오르다 끝이 안으로 모여 닫힌다
    const NU = 56, du = Lu / NU, LV = 48, tabs = new Map();
    const tab = lv => {
      let T = tabs.get(lv); if (T) return T;
      const e = lv / LV, R = new Float32Array(NU + 1), Z = new Float32Array(NU + 1);
      R[0] = lerp(rimR * 0.75, rimR + 0.004, e);
      for (let i = 1; i <= NU; i++) { const u = (i - 0.5) * du, ph = lerp(phBud(u), phOpen(u), e); R[i] = Math.max(0.004, R[i - 1] + Math.sin(ph) * du); Z[i] = Z[i - 1] + Math.cos(ph) * du; }
      T = [R, Z]; tabs.set(lv, T); return T;
    };
    profF = (sv, e) => {   // 다른 셈(꽃심 크기·꽃받침·술)도 이 몸매를 그대로 쓴다
      const x = clamp1(e) * LV, l0 = Math.floor(x), w = x - l0, [R0, Z0] = tab(l0), [R1, Z1] = tab(Math.min(LV, l0 + 1));
      const q = Math.max(0, Math.min(NU - 0.0001, Math.max(0, sv) / du)), i = Math.floor(q), a = q - i;
      const r0 = lerp(R0[i], R0[i + 1], a), z0 = lerp(Z0[i], Z0[i + 1], a), r1 = lerp(R1[i], R1[i + 1], a), z1 = lerp(Z1[i], Z1[i + 1], a);
      return [lerp(r0, r1, w), lerp(z0, z1, w), 0];
    };
    // 그물: 길이 NR줄 × 둘레 NTh칸. 꼭짓점마다 그림 자리(uv)는 고정, 모양만 피는 동안 바뀐다
    const NR = 40, NTh = P.count * (LOW ? 18 : 24), V = (NR + 1) * (NTh + 1);
    const pos = new Float32Array(V * 3), uvA = new Float32Array(V * 2), idx = [];
    for (let i = 0; i <= NR; i++) for (let j = 0; j <= NTh; j++) {
      const v = i * (NTh + 1) + j, s = xs + i / NR * Lu, th = j / NTh * TAU;
      uvA[v * 2] = 0.5 + s * Math.cos(th) / (2 * E); uvA[v * 2 + 1] = 1 - (0.5 + s * Math.sin(th) / (2 * E));
    }
    for (let i = 0; i < NR; i++) for (let j = 0; j < NTh; j++) {
      const a = i * (NTh + 1) + j, b = a + 1, cc = a + NTh + 1, d = cc + 1;
      idx.push(a, b, cc, b, d, cc);   // 안쪽(윗면)이 앞면
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uvA, 2)); geo.setIndex(idx);
    const mat = new MAT({ ...FUZZ, map, bumpMap: bump, bumpScale: 3, alphaTest: 0.45, side: THREE.FrontSide, shadowSide: THREE.DoubleSide, roughness: SHEER ? 0.85 : 0.66, metalness: 0,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: SHEER ? 0.5 : 0.4, transparent: true, opacity: SHEER ? 0.93 : 0.97 });
    const front = new THREE.Mesh(geo, mat); front.castShadow = front.receiveShadow = true;
    const back = new THREE.Mesh(geo, new MAT({ ...FUZZ, map: plain, alphaTest: 0.45, side: THREE.BackSide, roughness: 0.75, metalness: 0, emissive: 0xffffff, emissiveMap: plain, emissiveIntensity: SHEER ? 0.42 : 0.3, transparent: true, opacity: SHEER ? 0.93 : 0.97 }));
    back.receiveShadow = true; group.add(front, back);
    front.userData = { sp: specs[0], plainTex: plain }; petals.push(front);
    const FURL = (0.9 + 0.8 * rnd(951)) * (rnd(952) < 0.5 ? 1 : -1);   // 봉오리는 갈래가 비틀려 감긴다(나팔꽃 봉오리처럼) — 피며 풀린다
    shapeCorolla = t => {
      const w = warp(t, 0), sw = SWR ? SWR * Math.pow(1 - w, 1.5) : 0;
      for (let j = 0; j <= NTh; j++) {
        const th = j / NTh * TAU, e = eOf(t, 0, delayAt(th)), furl = FURL * Math.pow(1 - e, 1.5);
        for (let i = 0; i <= NR; i++) {
          const v = i * (NTh + 1) + j, u = i / NR * Lu, [r, z] = profF(u, e), ang = th + furl * (u / Lu) + sw;
          pos[v * 3] = r * Math.cos(ang); pos[v * 3 + 1] = -r * Math.sin(ang); pos[v * 3 + 2] = z;
        }
      }
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
    };
  }
  function shapePetals(t) {
    if (shapeCorolla) { shapeCorolla(t); return; }
    const NC = NS + 1;
    for (const m of petals) {
      const { sp, loc, hw, jit, curl } = m.userData, e = eOf(t, sp.kfn), pos = m.geometry.attributes.position, NR = pos.count / NC;
      for (let c = 0; c < NC; c++) {   // 같은 세로줄(길이 자리)은 몸매 셈을 한 번만
        const x = loc[c * 2], s = x - m.userData.xs0;   // 꽃잎 그림이 시작하는 곳이 곧 꽃 밑동 둘레 — 밑동이 떠 보이지 않게
        const [rho, , tw] = profile(s, e, sp.kfn), [r1, z1] = profile(s + 0.01, e, sp.kfn), [r2, z2] = profile(s - 0.01, e, sp.kfn);
        let nr = -(z1 - z2), nz = r1 - r2; const nl = Math.hypot(nr, nz) || 1; nr /= nl; nz /= nl;   // 몸매 면의 윗면(안쪽) 방향
        const baseK = 0.15 + 0.85 * sstep(0, 0.12, s);   // 밑동에서는 겹 띄움을 거의 0으로 — 모든 겹이 한 둘레에서 함께 돋아, 겹 사이 바닥도 꽃심 둘레 턱도 생기지 않는다
        const [hp, hn] = hw(x), hmax = Math.max(hp, hn);
        let ws = SP ? Math.min(1, 0.95 * Math.PI * rho / hmax) : Math.min(1, 0.9 * step * rho / hmax);
        // 꽃잎 밑동이 가늘어 이웃과 틈이 벌어지면, 그 자리만 옆으로 넓혀 둘레를 빈틈없이 덮는다 — 꽃잎 사이로 속이 비치지 않게
        const hNeed = (SP ? 0.95 : 0.72) * step, hr = m.userData.hraw(x), hNow = hr * ws / rho;
        // 밑동 가까이(꽃 목)만 넓혀 틈을 닫고, 위로 갈수록 빠르게 원래 꽃잎 꼴로 돌아간다 — 꽃잎 모양은 2D 그대로
        // 바깥 겹은 꽃 목 가까이만 넓히고(꽃잎 꼴 유지), 안쪽 겹은 가장 넓은 자리까지 넓혀 서로 겹친 잔처럼 — 안쪽 꽃잎 사이로 구멍이 나지 않게
        const outerL = SP ? sp.kfn < 0.34 : sp.k === 0;
        const wk = outerL ? 1 - sstep(0.04, 0.2, s) : 1;   // 나선 겹꽃은 모든 겹을 밑동만 넓힌다 — 안쪽 꽃잎 밑동이 넓은 띠처럼 감겨 떠 보이지 않게
        if (hNow < hNeed && x < m.userData.xPeak && wk > 0) ws = lerp(ws, Math.min(60, hNeed * rho / hr), wk);
        const hA = hmax * ws / rho, tipF = sstep(0.55, 1.0, x / sp.len);
        for (let r = 0; r < NR; r++) {
          const v = r * NC + c, y = loc[v * 2 + 1];
          // 고르게 두른 바깥 두 바퀴: 차례로 포개면 첫 꽃잎만 양옆에 덮인다 — 카메라 조리개처럼 꽃잎마다 한쪽은 위, 한쪽은 아래로(점대칭)
          const off = SP ? (sp.ring ? (sp.ring - 1 + 0.95 * clamp1((hp - y) / (hp + hn))) * P.count * dSP : sp.k * dSP) : sp.k * LG + clamp1((hp - y) / (hp + hn)) * GAP;
          const lim = SP ? 0.95 * Math.PI : 0.92 * step, da = Math.max(-lim, Math.min(lim, y * ws / rho));   // 꽃잎 한 장은 제 자리(이웃 꽃잎 자리까지)를 넘어 둘러 감기지 않는다
          const a = sp.rot + jit + tw + da + (SWR ? SWR * Math.pow(1 - warp(t, sp.kfn), 1.5) : 0);   // 말린 우산: 겹째로 돌며 풀린다
          // 이 각도의 흔들림: 기울기(더 서거나 눕기), 휨, 늦게 피기 — 같은 각도면 어느 꽃잎이든 같다
          // 국화형처럼 가는 꽃잎은 한 장 안에서 각도 차이가 작아, 가운데 줄 값을 그 세로줄 모두에 쓴다(셈을 크게 줄임)
          let ev, rv, zv;
          if (THIN && r > 0) { ev = colC[0]; rv = colC[1]; zv = colC[2]; }
          else { ev = eOf(t, sp.kfn, delayAt(a)); const dphi = TILT * tiltW(a) * ev, dkap = 0.09 * kapW(a) * ev; [rv, zv] = profile(s, ev, sp.kfn, dphi, dkap); if (THIN) { colC[0] = ev; colC[1] = rv; colC[2] = zv; } }
          // 꽃잎 끝 장마다 다른 젖힘: 이웃이 겹치지 않는 가운데 띠에서만
          const excl = SP ? 0 : clamp1(((0.9 * step - hA) - Math.abs(da)) / (0.25 * step));
          const dd = off * baseK + curl * tipF * excl * ev + (FR ? 0.022 * Math.sin(y / Math.max(0.02, hmax) * 7.5 + sp.k * 1.7) * sstep(0.25, 1, x / sp.len) * ev : 0);   // 카네이션형: 꽃잎 끝이 우글우글 물결친다
          const R = rv + nr * dd, Z = zv + nz * dd;
          pos.setXYZ(v, R * Math.cos(a), -R * Math.sin(a), Z);
        }
      }
      pos.needsUpdate = true; m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere();
    }
    for (const geo of merged) { geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere(); }
  }
  const innermost = specs.reduce((a, b) => b.kfn > a.kfn ? b : a, specs[0]);
  function radiusAtA(zq, t) {   // 실제 꽃잎과 같은 흔들림을 넣어, 둘레 여러 각도 가운데 가장 좁은 곳
    let best = 1e9;
    for (let q = 0; q < 16; q++) {
      const a = q / 16 * TAU, ev = eOf(t, innermost.kfn, delayAt(a)), dp = TILT * tiltW(a) * ev, dk = 0.09 * kapW(a) * ev;
      let prev = profile(0, ev, innermost.kfn, dp, dk), r = null;
      for (let i = 1; i <= 60; i++) { const p = profile(i / 60 * 1.2, ev, innermost.kfn, dp, dk); if (p[1] >= zq) { const w = (zq - prev[1]) / ((p[1] - prev[1]) || 1); r = lerp(prev[0], p[0], w); break; } prev = p; }
      best = Math.min(best, r ?? prev[0]);
    }
    return best;
  }
  function radiusAt(zq, t) {
    const e = eOf(t, innermost.kfn, LATE), dp = TILT; let prev = profile(0, e, innermost.kfn, dp);   // 가장 늦고 가장 곧게 선 쪽을 기준으로
    for (let q = 1; q <= 80; q++) { const p = profile(q / 80 * 1.2, e, innermost.kfn, dp); if (p[1] >= zq) { const w = (zq - prev[1]) / ((p[1] - prev[1]) || 1); return lerp(prev[0], p[0], w); } prev = p; }
    return prev[0];
  }

  /* 꽃받침: 꽃잎보다 바깥·아래에서 봉오리를 감쌌다가 함께 벌어진다 (니겔라 실타래 포는 갈라진 실로) */
  const C = P.cal, sepals = [];
  let shapeSepals = null;
  if (C && C.n && !FR) {   // 카네이션형은 초록 꽃받침·잎 없이
    const ruff = C.type === 'ruff', nS = ruff ? C.m : C.type === 'involucre' ? C.m : C.n, stepS = TAU / nS, rot0 = P.L[0].rot + step / 2;
    const L = ruff || C.peek ? C.len * 0.92 : Math.min(0.6, (C.len || 0.35) * 1.1), W = (C.wid || 0.06) * 1.6, phiO = C.reflex ? -0.5 : 0.45;
    const sepPt = (s, y, th, e, out, dph = 0) => {   // 꽃받침 몸매 위의 한 점
      const R0 = profile(0, e, 0)[0] + 0.004, [ro, zo] = bend(s, phiO + dph, 0.15),   // 꽃받기 술잔 테두리에서 돋는다
        rb = R0 + 0.075 * Math.pow(Math.sin(Math.PI * Math.min(1, s / 1.12)), 0.75);
      // 밑동은 꽃받기 아래로 조금 파고들어 돋는다 — 꽃받기와 꽃받침 사이에 꽃잎 빛 고리가 비치지 않게
      const tuck = R0 * 0.4 * (1 - sstep(0, 0.14, s)) * e;
      const rho = lerp(rb, R0 + ro, e) + GAP * 1.8 * lerp(1, 0.4, e) - tuck, z = lerp(0.97 * s, zo, e) - GAP * 1.8 * e - 0.01 - tuck * 0.3;
      const a = th + 1.25 * s * Math.pow(1 - e, 1.6) + y / rho;
      out.set(rho * Math.cos(a), -rho * Math.sin(a), z); return out;
    };
    const tmp = new THREE.Vector3();
    if (ruff) {   // 실타래: 가닥마다 길이·굽이·갈래가 제각각 — 손으로 흩뜨린 듯 우줄우줄하고 불완전하게
      const strands = [], NP = 14;
      const mk = (th, s0, len, y0, drift, salt) => ({ th, s0, len, y0, drift,
        wA: (0.006 + 0.016 * rnd(salt)) * (rnd(salt + 1) < 0.5 ? -1 : 1), wF: 5 + 9 * rnd(salt + 2), wP: rnd(salt + 3) * TAU,   // 옆으로 구불
        kA: 0.12 + 0.22 * rnd(salt + 4), kF: 3 + 6 * rnd(salt + 5), kP: rnd(salt + 6) * TAU,                                     // 위아래로 들썩
        dph: (rnd(salt + 7) - 0.5) * 0.5, shade: 0.7 + 0.5 * rnd(salt + 8) });
      for (let n = 0; n < nS; n++) {
        const th = rot0 + n * stepS + (rnd(500 + n) - 0.5) * 0.6 * stepS, base = 3000 + n * 97;
        const lenF = 0.62 + 0.35 * rnd(base);                       // 가닥마다 길이가 다르고, 몇 가닥은 짧게 끊겨 있다
        const main = mk(th, 0, rnd(base + 9) < 0.12 ? lenF * 0.55 : lenF, 0, (rnd(base + 10) - 0.5) * 0.25, base + 20); strands.push(main);
        const nf = 2 + (rnd(base + 11) < 0.5 ? 1 : 0);   // 긴 가닥은 중간쯤에서 늘 2~3갈래 — 혼자 길게 굽은 실이 없게   // 갈래 수도 제각각
        for (let f = 0; f < nf; f++) {
          const at = 0.35 + 0.3 * rnd(base + 30 + f), sg = (rnd(base + 40 + f) < 0.5 ? -1 : 1) * (0.25 + 0.6 * rnd(base + 50 + f));
          const fk = mk(th, at * main.len, (main.len - at * main.len) * (0.45 + 0.45 * rnd(base + 60 + f)), 0, sg, base + 70 + f * 13);
          fk.parent = main; strands.push(fk);
          if (fk.len > 0.22) {   // 긴 갈래도 중간쯤에서 2~3갈래로 잘게 갈라진다
            const n2 = 2 + (rnd(base + 93 + f) < 0.4 ? 1 : 0);
            for (let h = 0; h < n2; h++) {
              const at2 = fk.s0 + fk.len * (0.4 + 0.25 * rnd(base + 91 + f * 7 + h));
              const g2 = mk(th, at2, fk.len * (0.3 + 0.25 * rnd(base + 94 + f * 7 + h)), 0, sg + (rnd(base + 92 + f * 7 + h) - 0.5) * 1.1, base + 100 + f * 31 + h * 7); g2.parent = fk; strands.push(g2);
            }
            fk.len *= 0.75;   // 갈라진 뒤 원가닥은 조금 일찍 끝난다
          }
        }
      }
      const nSeg = strands.length * (NP - 1), geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nSeg * 6), 3));
      const cols = new Float32Array(nSeg * 6), cc0 = col(C.col);
      { let o = 0; for (const S of strands) for (let q = 0; q < NP - 1; q++) for (let r = 0; r < 2; r++) { const c = cc0.clone().multiplyScalar(S.shade * (1.05 - 0.25 * (q + r) / NP)); cols[o++] = c.r; cols[o++] = c.g; cols[o++] = c.b; } }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 })); group.add(lines);
      // 한 가닥 위 한 점(가닥 따라 0~1): 갈래는 부모 가닥의 그 자리에서 이어져 나온다
      const yAt = (S, s) => { const d = s - S.s0; return (S.parent ? yAt(S.parent, S.s0) : S.y0) + S.drift * d * 1.6 + S.wA * Math.sin(S.wF * d + S.wP) * Math.min(1, d * 6); };
      // 갈래는 부모 가닥의 그 자리 높낮이에서 바로 이어진다 — 갈라지는 곳이 끊겨 공중에 뜨지 않게
      const pAt = (S, s) => { const d = s - S.s0; return (S.parent ? pAt(S.parent, S.s0) : S.dph * Math.min(1, s * 4)) + S.kA * Math.sin(S.kF * d + S.kP) * Math.min(1, d * 4); };
      shapeSepals = t => {
        const e = eOf(t, 0), arr = geo.attributes.position.array; let o = 0;
        for (const S of strands) {
          let prev = null;
          for (let q = 0; q < NP; q++) {
            const s = (S.s0 + q / (NP - 1) * S.len) * L;
            sepPt(s, yAt(S, s / L) * L, S.th, e, tmp, Math.min(0, pAt(S, s / L) - 0.12) * e);   // 위로는 솟지 않고(꽃잎을 뚫고 떠 보이지 않게) 아래로만 늘어진다
            if (prev) { arr[o++] = prev.x; arr[o++] = prev.y; arr[o++] = prev.z; arr[o++] = tmp.x; arr[o++] = tmp.y; arr[o++] = tmp.z; }
            prev = (prev || new THREE.Vector3()).copy(tmp);
          }
        }
        geo.attributes.position.needsUpdate = true; geo.computeBoundingSphere();
      };
    } else {
      // 꽃받침 그림: 밑동은 짙고 끝은 옅게, 가운데 잎맥과 비스듬한 곁맥, 가장자리 살짝 짙게, 잔 얼룩 — 빛깔은 재질 빛(꽃받침 빛)으로 물들인다
      const sTex = (() => {
        const Wt = 256, Ht = 128, c = document.createElement('canvas'); c.width = Wt; c.height = Ht; const g = c.getContext('2d');
        const gr = g.createLinearGradient(0, 0, Wt, 0); gr.addColorStop(0, '#9a9a9a'); gr.addColorStop(0.55, '#e4e4e4'); gr.addColorStop(1, '#f6f6f6');
        g.fillStyle = gr; g.fillRect(0, 0, Wt, Ht);
        const eg = g.createLinearGradient(0, 0, 0, Ht); eg.addColorStop(0, 'rgba(40,40,40,.35)'); eg.addColorStop(0.18, 'rgba(40,40,40,0)'); eg.addColorStop(0.82, 'rgba(40,40,40,0)'); eg.addColorStop(1, 'rgba(40,40,40,.35)');
        g.fillStyle = eg; g.fillRect(0, 0, Wt, Ht);
        g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, Ht / 2); g.quadraticCurveTo(Wt * 0.5, Ht / 2 + 3, Wt, Ht / 2); g.stroke();   // 가운데 잎맥
        g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1.4;
        for (let k = 1; k < 8; k++) { const x = k * Wt / 8.5; for (const sg of [-1, 1]) { g.beginPath(); g.moveTo(x, Ht / 2); g.quadraticCurveTo(x + 14, Ht / 2 + sg * Ht * 0.22, x + 30, Ht / 2 + sg * Ht * 0.42); g.stroke(); } }   // 곁맥
        const R = mulberry32((P.seed ^ 0x5e9a1) >>> 0);
        for (let k = 0; k < 140; k++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '30,30,30'},${0.04 + 0.06 * R()})`; g.beginPath(); g.arc(R() * Wt, R() * Ht, 1 + 3 * R(), 0, TAU); g.fill(); }   // 잔 얼룩
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
      })();
      const mat = new THREE.MeshStandardMaterial({ color: col(C.col).multiplyScalar(1.15), map: sTex, bumpMap: sTex, bumpScale: 1.2, roughness: 0.62, side: THREE.DoubleSide, emissive: col(C.rim || C.col), emissiveIntensity: 0.16, emissiveMap: sTex });   // 아래에서 봐도 잎맥·빛결이 보이게 은은히 스스로 밝다
      for (let n = 0; n < nS; n++) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 22, 8), mat); m.castShadow = m.receiveShadow = true;
        m.userData = { th: rot0 + n * stepS + (rnd(600 + n) - 0.5) * 0.12 * stepS, lf: 0.86 + 0.28 * rnd(650 + n), dph: (rnd(700 + n) - 0.5) * 0.16,
          wf: 0.8 + 0.35 * rnd(720 + n), asym: (rnd(740 + n) - 0.5) * 0.25, twist: (rnd(760 + n) - 0.5) * 0.5, curl: 0.06 + 0.14 * rnd(780 + n), wob: rnd(800 + n) * TAU, ord: n };
        group.add(m); sepals.push(m);
      }
      shapeSepals = t => {
        const e = eOf(t, 0);
        for (const m of sepals) {
          const U = m.userData, pos = m.geometry.attributes.position, uv = m.geometry.attributes.uv;
          for (let v = 0; v < pos.count; v++) {
            const q = uv.getX(v), s = q * L * U.lf, side = uv.getY(v) * 2 - 1;
            // 둥근 밑동에서 부풀었다가 끝으로 뾰족하게 — 꽃받침마다 폭·좌우 치우침이 조금씩 다르고 가장자리가 살짝 물결친다
            const prof = Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, 0.04 + q * 0.96), 0.72)), 0.62) * (1 + 0.05 * Math.sin(q * 11 + U.wob));   // 창끝 꼴: 밑동 가까이에서 가장 넓고 끝은 뾰족
            const half = W * U.wf * prof * (1 + U.asym * side);
            const rho = lerp(budR + 0.075 * Math.pow(Math.sin(Math.PI * Math.min(1, s / 1.12)), 0.75), lerp(budR * 0.9, rimR * 0.85, e) + bend(s, phiO, 0.35)[0], e);
            // 밑동은 이웃 꽃받침과 살짝 겹쳐 꽃받기를 빙 둘러 감싼다 — 밑동이 가늘어 꽃받침끼리 떨어져 보이고 그 틈으로 꽃잎이 비치지 않게
            const bK = 1 - sstep(0.05, 0.38, q), halfB = Math.max(half, 0.62 * stepS * rho * bK);
            const cap = (0.46 + 0.2 * bK) * stepS * rho, hw = halfB * cap / Math.sqrt(halfB * halfB + cap * cap);   // 위쪽은 이웃과 겹치지 않게 부드럽게 줄인다(딱 잘린 직선 없이)
            sepPt(s, side * hw, U.th + U.twist * q * q * e * 0.15, e, tmp, U.dph * e - U.curl * q * q * q * e);   // 끝이 살짝 젖혀진다
            // 가로로 오목한 잔: 가장자리가 꽃 쪽으로 조금 들려 가운데 잎맥이 골이 된다
            tmp.z += 0.018 * hw / Math.max(0.01, W) * side * side * Math.sin(Math.PI * Math.min(1, q * 1.1)) * e;
            tmp.z -= 0.0012 * U.ord * bK;   // 겹친 밑동이 서로 깜빡이지 않게 한 장씩 아주 조금 아래로
            pos.setXYZ(v, tmp.x, tmp.y, tmp.z);
          }
          pos.needsUpdate = true; m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere();
        }
      };
    }
  }

  /* 줄기·꽃받기·잎 */
  const green = new THREE.MeshStandardMaterial({ color: col(P.sepal || (C && C.col) || 'hsl(130,35%,28%)'), roughness: 0.6 });
  const stemCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.01, 0.02, -0.4), new THREE.Vector3(0.05, 0.09, -1.0), new THREE.Vector3(0.04, 0.2, -1.9)]);
  const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 60, 0.024, 10), green); stem.castShadow = stem.receiveShadow = true; group.add(stem);
  /* 꽃받기: 줄기 끝에서 부풀어 올라 꽃받침·꽃잎이 돋는 둘레까지 이어지는 술잔 모양 (피는 만큼 넓어진다) */
  // 꽃받기 위쪽(꽃잎 밑동 사이로 비칠 수 있는 테두리)은 꽃잎 밑동 빛깔로 — 꽃잎 틈으로 초록이 보이지 않게
  // 꽃받기 테두리·치맛자락 빛: 꽃잎 바깥면(등)과 같은 바탕빛 — 밑동의 노란 물듦 같은 안쪽 무늬가 아래에서 비치지 않게
  const petalBase = (() => { const pm = petals[0].userData.plainTex.image, d = pm.getContext('2d').getImageData(pm.width >> 1, pm.height >> 1, 1, 1).data;
    return new THREE.Color().setRGB(d[0] / 255, d[1] / 255, d[2] / 255, THREE.SRGBColorSpace); })();
  const greenC = green.color.clone(), greenC0 = greenC;
  const bulb = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: greenC0.clone().multiplyScalar(0.35) })); bulb.castShadow = bulb.receiveShadow = true; group.add(bulb);
  const shapeBulb = e => {
    // 아래는 줄기에서 둥글게 부풀고, 위는 바깥 꽃잎 밑동의 바깥면을 따라 조금 타고 올라가 꽃잎을 받쳐 든다
    const pts = [], [Rb] = profile(0, e, 0), Rt = Rb + 0.004, zb = -0.07 - 0.45 * Rt;
    for (let q = 0; q <= 16; q++) { const u = q / 16, w = Math.PI / 2 * u; pts.push(new THREE.Vector2(Math.max(0.024, Rt * Math.sin(w)), zb * Math.cos(w))); }   // 둥근 술잔 밑
    const last = pts[pts.length - 1];
    pts.push(new THREE.Vector2(Rb * 0.92, -0.014), new THREE.Vector2(0.0005, -0.014));   // 위는 꽃잎 밑동 바로 아래에서 닫는다 — 꽃잎이 둘레를 빈틈없이 덮으므로 테두리를 따로 세우지 않는다   // 안쪽은 꽃잎 밑을 따라 내려와 꽃심 아래에서 닫는다
    const lg = new THREE.LatheGeometry(pts, 48); lg.rotateX(Math.PI / 2); lg.computeVertexNormals();
    { const p = lg.attributes.position, nm = lg.attributes.normal, cs = new Float32Array(p.count * 3), c = new THREE.Color();
      // 위를 보는 뚜껑(꽃심 둘레로 비칠 수 있는 바닥)은 꽃잎 밑동 빛깔, 옆과 아래는 초록
      for (let v = 0; v < p.count; v++) {
        // 꽃받기 옆면: 꽃받침 수만큼 얕은 골(세로 주름)과, 아래는 짙고 위로 갈수록 밝아지는 빛 — 매끈한 플라스틱 그릇처럼 보이지 않게
        const x = p.getX(v), y = p.getY(v), z = p.getZ(v), a = Math.atan2(y, x), ribN = Math.max(5, (C && C.n) || 5), hz = sstep(zb, -0.02, z);
        const rib = 1 + 0.035 * Math.cos(ribN * (a - (P.L[0].rot + step / 2))) * Math.sin(Math.PI * hz);
        p.setX(v, x * rib); p.setY(v, y * rib);
        c.copy(greenC).multiplyScalar(0.72 + 0.42 * hz + 0.08 * Math.cos(ribN * a)).lerp(petalBase, sstep(0.3, 0.8, nm.getZ(v)) * sstep(-0.03, -0.016, z));
        cs[v * 3] = c.r; cs[v * 3 + 1] = c.g; cs[v * 3 + 2] = c.b;
      }
      lg.computeVertexNormals();
      lg.setAttribute('color', new THREE.BufferAttribute(cs, 3)); }
    bulb.geometry.dispose(); bulb.geometry = lg;
  };
  (FR ? [] : P.leaves).forEach((Lf, i) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const hwL = Math.max(0.45, (Lf.wid || 0.3) * 1.4), LB = { x0: -0.1, x1: Lf.len * 1.2 + 0.15, y0: -hwL, y1: hwL };
    const g = c.getContext('2d'); g.scale(512 / (LB.x1 - LB.x0), 256 / (LB.y1 - LB.y0)); g.translate(-LB.x0, -LB.y0);
    drawLeaf(g, Lf, 1 / PX, 0, PX);
    // 2D 잎은 꽃잎 밑에 숨는 밑동(약 0.15)을 비워 두고 그려진다 — 잎몸이 실제로 시작하는 자리를 재어 잎자루 끝에 붙인다
    let xStart = 0.15; { const d = g.getImageData(0, 0, 512, 256).data; outer: for (let j = 0; j < 512; j++) for (let i = 0; i < 256; i++) if (d[(i * 512 + j) * 4 + 3] > 60) { xStart = LB.x0 + j / 512 * (LB.x1 - LB.x0); break outer; } }
    const map = canvasTex(c), ca = Math.cos(Lf.ang), sa = Math.sin(Lf.ang);
    const node = stemCurve.getPoint(0.17 + 0.09 * i), u = new THREE.Vector3(ca, -sa, 0.42).normalize(), vv = new THREE.Vector3(-sa, -ca, 0);
    const base = node.clone().add(new THREE.Vector3(ca * 0.14, -sa * 0.14, 0.05));
    const pet = new THREE.QuadraticBezierCurve3(node, node.clone().add(new THREE.Vector3(ca * 0.1, -sa * 0.1, 0.01)), base);
    const pm = new THREE.Mesh(new THREE.TubeGeometry(pet, 12, 0.011, 8), green); pm.castShadow = true; group.add(pm);
    const lv = { dr: 0.65 + 0.7 * rnd(800 + i), fo: 0.75 + 0.5 * rnd(810 + i), tw: (rnd(820 + i) - 0.5) * 0.4 };
    const geo = new THREE.PlaneGeometry(1, 1, 24, 10), uv = geo.attributes.uv, pos = geo.attributes.position, S = 0.8 + 0.12 * rnd(830 + i);
    for (let v = 0; v < pos.count; v++) {
      const x = LB.x0 + uv.getX(v) * (LB.x1 - LB.x0) - xStart + 0.01, y = LB.y0 + (1 - uv.getY(v)) * (LB.y1 - LB.y0), xs2 = Math.max(0, x) * S;
      const p = base.clone().addScaledVector(u, x * S).addScaledVector(vv, y * S); p.z += -0.22 * lv.dr * xs2 * xs2 + 0.3 * lv.fo * y * y + lv.tw * y * xs2;   // 잎마다 처짐·접힘·비틀림이 조금씩 다르다
      pos.setXYZ(v, p.x, p.y, p.z);
    }
    geo.computeVertexNormals();
    const leaf = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, bumpMap: veinBump(c), bumpScale: 3, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.55, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.18 }));
    leaf.castShadow = leaf.receiveShadow = true; group.add(leaf);
  });

  /* 꽃심: 앱의 꽃심 그림을 언덕(돔)에 입히고, 그 그림의 밝기로 오톨도톨한 결을 낸다 */
  const center = new THREE.Group(); group.add(center); let skirt = null, spill = null; const cinfo = {};
  const E = P.cR * 1.5, cc = document.createElement('canvas'); cc.width = cc.height = 512;
  { const g = cc.getContext('2d'); g.translate(256, 256); g.scale(256 / E, 256 / E); g.scale(1 / PX, 1 / PX); drawCenterOnly(g, P, PX, { g: 1, px: PX }); }
  const cTex = canvasTex(cc), bump = freeAfterUpload(new THREE.CanvasTexture(cc));
  const HT = { dots: 0.34, ring: 0.22, cushion: 0.6, heart: 0.62, bud: 0.2, stamen: 0.3 }, rd = rimR + maxOff + 0.004, hd = (HT[P.cType] ?? 0.3) * rimR;   // 꽃심 언덕은 꽃잎 밑동 둘레까지 넓혀 틈이 없게
  // 2D 꽃심 그림은 낱알 둘레에 짙은 초록 테가 있다 — 3D에서는 꽃잎이 꽃심에 바로 붙으므로, 그림 안쪽(낱알 부분)이 꽃심 언덕을 꽉 채우게 늘려 입힌다
  const UVF = ({ dots: 0.74, cushion: 0.76, ring: 0.72, bud: 0.72 }[P.cType] || 1) * rimR / rd;
  const planarUV = geo => { const p = geo.attributes.position, uv = geo.attributes.uv; for (let v = 0; v < p.count; v++) uv.setXY(v, (p.getX(v) * UVF + E) / (2 * E), 1 - (-p.getY(v) * UVF + E) / (2 * E)); uv.needsUpdate = true; };
  // 언덕 가장자리는 치맛자락처럼 꽃잎 밑동 아래로 살짝 말려 들어가, 꽃심과 꽃잎 사이에 실낱 같은 틈도 남기지 않는다
  const domeGeo = new THREE.CircleGeometry(rd, 80, 0, TAU); { const p = domeGeo.attributes.position; for (let v = 0; v < p.count; v++) { const r = Math.hypot(p.getX(v), p.getY(v)) / rd; p.setZ(v, hd * Math.pow(Math.max(0, 1 - r * r), 0.8)); } }
  { // 치맛자락: 꽃심 가장자리에서 꽃잎 밑동 빛깔로 곧게 내려가, 꽃심과 꽃잎 사이 실낱 틈을 꽃잎처럼 메운다
    const sk = new THREE.CylinderGeometry(rd * 0.999, rd * 1.004, 1, 80, 1, true); sk.rotateX(Math.PI / 2); sk.translate(0, 0, -0.5);
    skirt = new THREE.Mesh(sk, new THREE.MeshStandardMaterial({ color: petalBase, roughness: 0.75, side: THREE.DoubleSide, emissive: petalBase, emissiveIntensity: 0.45 })); center.add(skirt); }
  planarUV(domeGeo); domeGeo.computeVertexNormals();
  const domeMat = P.cType === 'stamen'
    ? new THREE.MeshStandardMaterial({ color: petalBase.clone().multiplyScalar(0.5), roughness: 0.9 })   // 실 꽃술 꽃의 꽃 목: 꽃잎 밑동 빛이 그늘진 깊은 목구멍처럼
    : new THREE.MeshStandardMaterial({ map: cTex, bumpMap: bump, bumpScale: 2.5, roughness: 0.8, emissive: 0xffffff, emissiveMap: cTex, emissiveIntensity: 0.3 });
  const dome = new THREE.Mesh(domeGeo, domeMat); dome.castShadow = dome.receiveShadow = true; center.add(dome);
  const CUSH = P.cType === 'cushion' && P.tuft && P.cush;   // 술 다발 + 방석 꽃심: 2D는 술 대신 방석(퐁퐁 달리아처럼 비늘로 포갠 자잘한 대롱꽃)을 그린다 — 3D도 똑같이
  if (CUSH) {
    const C = P.cush, rzC = z => (mix(C.sd, z) % 1000) / 1000 - .5;
    const mixC = k => [C.core[0] + (((C.rim[0] - C.core[0]) % 360 + 540) % 360 - 180) * k, C.core[1] + (C.rim[1] - C.core[1]) * Math.sqrt(k), C.core[2] + (C.rim[2] - C.core[2]) * k];
    const hc = c => new THREE.Color().setHSL(((c[0] % 360) + 360) % 360 / 360, clamp1(c[1] / 100), clamp1(c[2] / 100), THREE.SRGBColorSpace);
    // 비늘 하나: 볼록한 작은 조가비(밑동은 그늘, 끝은 빛) — x가 꽃 바깥쪽
    const sg = new THREE.SphereGeometry(1, 12, 6, 0, TAU, 0, Math.PI / 2); sg.rotateX(Math.PI / 2); sg.rotateZ(Math.PI / 2);
    { const p = sg.attributes.position; for (let v = 0; v < p.count; v++) p.setZ(v, Math.abs(p.getZ(v))); sg.rotateY(0); }
    { const p = sg.attributes.position, cl = new Float32Array(p.count * 3); for (let v = 0; v < p.count; v++) { const u = (p.getX(v) + 1) / 2, k = 0.7 + 1.1 * Math.pow(u, 1.2); cl[v * 3] = cl[v * 3 + 1] = cl[v * 3 + 2] = k; } sg.setAttribute('color', new THREE.BufferAttribute(cl, 3)); }
    sg.computeVertexNormals();
    const N = 200, im = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), N);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(0, 0, 0, 'ZYX'), Sc = new THREE.Vector3(), Pp = new THREE.Vector3(), R = rd * 0.98;
    for (let k = 0; k < N; k++) {
      const t = Math.sqrt((k + .5) / N), r = R * t * .96, a = k * 2.39996 + rzC(k) * .15, cc = mixC(Math.min(1, Math.pow(t / .8, 1.6))), u = r / rd;
      const z = hd * Math.pow(Math.max(0, 1 - u * u), 0.8);
      let len, wid, tilt;
      if (t > .74) { len = R * (.16 + .14 * (t - .74) / .26) * (.85 + .3 * (rzC(k + 900) + .5)); wid = len * .34; tilt = 0.12; }   // 바깥 대롱꽃잎: 바깥으로 누워 뻗는다
      else { const sp0 = R * Math.sqrt(Math.PI / N); len = sp0 * (1.5 + 1.3 * t) * (.9 + .2 * (rzC(k + 900) + .5)); wid = len * (.95 - .25 * t); tilt = lerp(1.0, 0.35, t / .74); }   // 가운데일수록 작고 곧게
      const aa = a + rzC(k + 300) * (t > .74 ? .4 : .25);
      E3.set(0, -tilt, -aa); Q.setFromEuler(E3);
      Pp.set(Math.cos(a) * r, -Math.sin(a) * r, z + len * 0.12);
      M.compose(Pp, Q, Sc.set(len * 0.55, wid * 0.5, len * 0.22)); im.setMatrixAt(k, M);
      im.setColorAt(k, hc(cc));
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true; im.castShadow = im.receiveShadow = true; center.add(im);
    const bc = mixC(0.75); dome.material.dispose(); dome.material = new THREE.MeshStandardMaterial({ color: hc([bc[0], bc[1], Math.max(6, bc[2] - 4)]), roughness: 0.9 });
  }
  else if (P.cType === 'dots' || P.cType === 'cushion' || P.cType === 'ring') {   // 보슬보슬한 낱알: 해바라기처럼 황금각으로 촘촘히, 빛깔은 꽃심 그림의 그 자리에서 따 온다
    const cd = cc.getContext('2d').getImageData(0, 0, 512, 512).data;
    const r0 = 0, nG = Math.round(Math.max(120, Math.min(760, (rd / 0.0095) ** 2))), /* 꽃심 전체를 가루로 덮는다 — 빛깔 영역은 가루 빛깔로만 */ gs = rd * Math.sqrt((1 - r0 * r0) / nG) * 0.95;
    const gm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.85, emissive: 0xffffff, emissiveIntensity: 0.12 }), nG);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), Cl = new THREE.Color(), up = new THREE.Vector3(0, 0, 1);
    for (let q = 0; q < nG; q++) {
      const jr = (mix(P.seed >>> 0, q * 7 + 11) % 1000) / 1000 - 0.5, ja = (mix(P.seed >>> 0, q * 7 + 19) % 1000) / 1000 - 0.5;
      const f = (q + 0.5) / nG, rr = Math.min(rd * 0.975, rd * Math.sqrt(r0 * r0 + (1 - r0 * r0) * f) * 0.97 + jr * gs * 0.4), a = q * 2.39996 + ja * gs / Math.max(rr, gs);   // 조금씩 흐트러져 손으로 뿌린 듯
      const x = rr * Math.cos(a), y = rr * Math.sin(a), u = rr / rd;
      const jz = ((mix(P.seed >>> 0, q * 7 + 3) % 1000) / 1000 - 0.5), z = hd * Math.pow(Math.max(0, 1 - u * u), 0.8);
      const nrm = V.set(x / rd * hd * 1.6 / rd, y / rd * hd * 1.6 / rd, 1).normalize(); Q.setFromUnitVectors(up, nrm);
      const sz = gs * (0.75 + 0.35 * (1 - u)) * (1 + jz * 0.5) * (1 - 0.45 * sstep(0.85, 1, u));   // 가장자리 가루는 작게 — 꽃잎 밖으로 비어져 나오지 않게   // 가운데 낱알이 조금 더 통통
      M.compose(new THREE.Vector3(x, y, z + sz * 0.25), Q, Sc.set(sz, sz, sz * (1.25 + jz * 0.4)));
      gm.setMatrixAt(q, M);
      const px = Math.max(0, Math.min(511, Math.round(256 + x * UVF / E * 256))), py = Math.max(0, Math.min(511, Math.round(256 - y * UVF / E * 256))), o = (py * 512 + px) * 4;
      Cl.setRGB(cd[o] / 255, cd[o + 1] / 255, cd[o + 2] / 255, THREE.SRGBColorSpace).offsetHSL(0, 0, (jz) * 0.08 + (1 - u) * 0.04);
      gm.setColorAt(q, Cl);
    }
    gm.castShadow = gm.receiveShadow = true; center.add(gm);
    { // 넘친 가루: 둘레 따라 들쭉날쭉하게, 꽃심 가장자리를 넘어 꽃잎 밑동 위로 흘러넘친다 — 위에서 봐도 동그랗지 않게
      const spW = wave(1501), nS = Math.round(Math.max(120, Math.min(360, nG * 0.5)));
      const sm = new THREE.InstancedMesh(gm.geometry, gm.material, nS); sm.castShadow = sm.receiveShadow = true; group.add(sm);
      const list = [];
      for (let q = 0; q < nS; q++) {
        const a = (q + rnd(1600 + q) * 0.8) / nS * TAU, amt = 0.3 + 0.7 * (spW(a) + 1) / 2;   // 둘레 어디서나 넘치되, 각도마다 넘치는 정도가 다르다
        const out = -0.05 + amt * Math.pow(rnd(1700 + q), 1.6) * 0.13;   // 테두리를 걸쳐 덮고(안쪽부터) 바깥으로 흘러나간다   // 대부분 가장자리에 붙어 덩어리지고, 몇 알만 조금 더 멀리   // 꽃심 반지름에 견준 넘침 거리
        const ex = Math.cos(a) * rd * 0.93, ey = Math.sin(a) * rd * 0.93;
        const px = Math.max(0, Math.min(511, Math.round(256 + ex * UVF / E * 256))), py = Math.max(0, Math.min(511, Math.round(256 - ey * UVF / E * 256))), o = (py * 512 + px) * 4;
        const c = new THREE.Color().setRGB(cd[o] / 255, cd[o + 1] / 255, cd[o + 2] / 255, THREE.SRGBColorSpace).offsetHSL(0, 0, (rnd(1800 + q) - 0.5) * 0.08);
        sm.setColorAt(q, c);
        list.push({ a, out, sz: gs * (0.6 + 0.4 * rnd(1900 + q)) * (1 - 0.4 * Math.max(0, out) / 0.13), on: true });
      }
      spill = { sm, list };
    }
    { // 바닥은 그림 대신 가루들의 평균빛을 조금 어둡게 — 가루 사이 그늘처럼
      const avg = new THREE.Color(0, 0, 0), t = new THREE.Color(); for (let q = 0; q < nG; q++) { gm.getColorAt(q, t); avg.add(t); }
      avg.multiplyScalar(0.8 / nG);
      dome.material.dispose(); dome.material = new THREE.MeshStandardMaterial({ color: avg, roughness: 0.95 }); }
  }
  let lift = hd;
  let shapeBud = null, budG = null;
  const PASS = !!(P.tuft && P.tuft.kind === 'ring');   // 술 고리 꽃(시계꽃): 2D처럼 가운데는 시계꽃 꽃심(아래 술 고리에서 만든다)
  if (P.cType === 'bud' && !PASS) {   // 봉오리 속: 아직 안 벌어진 가운데 꽃봉오리 — 비늘 꽃잎이 아래에서 위로 겹겹이 감싼다
    const H = rd * 1.15, z0 = hd * 0.25;   // 작고 동그란 꼭지 봉오리   // 봉오리 높이: 낮고 봉긋하게(전의 절반)
    const budShape = zn => rd * 1.02 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (zn - 0.32) / 0.68), 2))) * 1;   // 계란꼴: 아래 3분의 1쯤이 가장 통통하고 위로 둥글게 오므라든다
    const cd = cc.getContext('2d').getImageData(0, 0, 512, 512).data;
    const sampleC = (fr, a) => { const r = fr * P.cR * 0.78, px = Math.round(256 + Math.cos(a) * r / E * 256), py = Math.round(256 + Math.sin(a) * r / E * 256), o = (Math.max(0, Math.min(511, py)) * 512 + Math.max(0, Math.min(511, px))) * 4;
      return new THREE.Color().setRGB(cd[o] / 255, cd[o + 1] / 255, cd[o + 2] / 255, THREE.SRGBColorSpace); };
    budG = new THREE.Group(); group.add(budG);
    dome.material.dispose(); dome.material = new THREE.MeshStandardMaterial({ color: petalBase, roughness: 0.8 });   // 봉오리 둘레 바닥은 꽃잎 밑동 빛 — 피는 동안 드러나도 꽃잎이 이어진 듯   // 꽃심 줄이기와 따로: 높이마다 꽃잎 안쪽에 맞춰 몸을 정한다
    const core = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: sampleC(0.1, 0).multiplyScalar(0.85), roughness: 0.7 })); budG.add(core);
    const bw = w => Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * w)), 0.5) * (1 - 0.25 * w) * (w > 0.85 ? Math.sqrt(Math.max(0, 1 - ((w - 0.85) / 0.15) ** 2 * 0.6)) : 1);   // 비늘 너비(둥근 끝)
    // 나선 비늘: 해바라기·솔방울처럼 황금각으로 한 장씩 — 아래는 크고 바깥, 위로 갈수록 작고 안쪽에서 촘촘히,
    // 꼭대기 몇 장은 서로 감싸며 비틀려 오므라든다(위에서 보면 장미 봉오리 같은 소용돌이)
    const NSP = Math.round(16 + rnd(2001) * 8), TW = (rnd(2002) < 0.5 ? -1 : 1) * (0.5 + 0.5 * rnd(2003)), ROWS = 5, scales = [];
    const scMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
    for (let k = 0; k < NSP; k++) {
      const f = k / (NSP - 1), zs = 0.9 * Math.pow(f, 0.85), L = Math.max(0.36 * (1 - 0.55 * f), 1.0 - zs) * (1 + (rnd(2100 + k) - 0.5) * 0.12);
      const half = lerp(Math.PI / 7 * 1.35, Math.PI * 0.62, Math.pow(f, 2.2)), th = k * 2.39996 * (TW > 0 ? 1 : -1) + (rnd(2200 + k) - 0.5) * 0.15;
      const geo = new THREE.PlaneGeometry(1, 1, 12, 14), uv = geo.attributes.uv, cols = new Float32Array(uv.count * 3);
      for (let v = 0; v < uv.count; v++) {
        const u = uv.getX(v) * 2 - 1, w = uv.getY(v);
        const zn = Math.min(0.995, zs + w * L), a = th + u * half * bw(w) + TW * 0.9 * Math.pow(f, 2) * w, rr = budShape(zn) * UVF;
        const px = Math.round(256 + Math.cos(a) * rr / E * 256), py = Math.round(256 + Math.sin(a) * rr / E * 256), o = (Math.max(0, Math.min(511, py)) * 512 + Math.max(0, Math.min(511, px))) * 4;
        // 2D 꽃심 그림의 그 자리 빛 + 비늘마다 결: 가장자리 어둡게, 끝 테두리 밝게, 밑은 그늘
        const c = new THREE.Color().setRGB(cd[o] / 255, cd[o + 1] / 255, cd[o + 2] / 255, THREE.SRGBColorSpace)
          .multiplyScalar((0.62 + 0.5 * (1 - Math.pow(Math.abs(u), 3)) * (0.7 + 0.3 * w)) * (w > 0.86 ? 1.15 : 1) * (0.92 + 0.16 * rnd(2300 + k)));
        cols[v * 3] = c.r; cols[v * 3 + 1] = c.g; cols[v * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const m = new THREE.Mesh(geo, scMat); m.castShadow = true; budG.add(m);
      scales.push({ m, f, th, zs, L, half });
    }
    // 높이마다 '그 높이의 가장 안쪽 꽃잎'보다 비늘 두께만큼 안쪽까지만 부풀어, 꽃잎에 딱 붙는다
    shapeBud = rFit => {
      const THK = 0.006;
      // 꽃잎에 맞춘 크기 줄임은 높이마다 따로 하지 않고 한 비율로 — 울퉁불퉁하지 않은 매끈한 계란꼴을 지킨다
      let sc = 1; for (let q = 0; q <= 9; q++) { const zn = q / 20, b = budShape(zn); if (b > 0.002) sc = Math.min(sc, (rFit(z0 + zn * H) - THK) / b); }
      sc = Math.max(0.2, sc);
      // 위쪽은 꽃잎에 걸리면 부드럽게 오므려 넣는다 (계란 끝이 조금 더 뾰족해질 뿐 울퉁불퉁하지 않게)
      let pinch = 1; for (let q = 10; q <= 20; q++) { const zn = q / 20, b = budShape(zn) * sc; if (b > 0.002) pinch = Math.min(pinch, (rFit(z0 + zn * H) - THK) / b); }
      pinch = Math.max(0.3, pinch);
      // 마지막으로 어느 높이에서든 그 높이의 가장 안쪽 꽃잎보다 안에 들도록 단단히 막는다(부드럽게 이어 붙여 혹이 생기지 않게)
      const rCap = []; for (let q = 0; q <= 40; q++) rCap.push(rFit(z0 + q / 40 * H) - THK);
      for (let it = 0; it < 3; it++) for (let q = 1; q < 40; q++) rCap[q] = Math.min(rCap[q], (rCap[q - 1] + rCap[q] + rCap[q + 1]) / 3);
      const capAt = zn => { const f = Math.max(0, Math.min(39.999, zn * 40)), q = Math.floor(f); return lerp(rCap[q], rCap[q + 1], f - q); };
      const rAt = zn => Math.max(0.004, Math.min(budShape(zn) * sc * lerp(1, pinch, sstep(0.4, 0.75, zn)), capAt(zn)));
      const pts = []; cinfo.budTop = 0; for (let q = 0; q <= 24; q++) { const zn = q / 24; cinfo.budTop = Math.max(cinfo.budTop, rAt(zn)); pts.push(new THREE.Vector2(Math.max(0.0005, rAt(zn) * 0.97), z0 + zn * H)); }
      const lg = new THREE.LatheGeometry(pts, 36); lg.rotateX(Math.PI / 2); lg.computeVertexNormals(); core.geometry.dispose(); core.geometry = lg;
      for (const S of scales) {
        const pos = S.m.geometry.attributes.position, uv = S.m.geometry.attributes.uv;
        for (let v = 0; v < pos.count; v++) {
          const u = uv.getX(v) * 2 - 1, w = uv.getY(v);
          const zn = Math.min(0.995, S.zs + w * S.L), r0 = rAt(zn);
          // 먼저 돋은(아래) 비늘일수록 바깥 — 나중 비늘의 밑동을 덮는다. 한쪽 날개는 이웃 위로, 끝은 살짝 들린다
          const off = (1 - S.f) * 0.007 + (1 - u) / 2 * 0.0012 + w * w * 0.004 * (1 - S.f) * (1 - 0.4 * Math.abs(u));
          const a = S.th + u * S.half * bw(w) + TW * 0.9 * Math.pow(S.f, 2) * w;   // 꼭대기 비늘은 감싸며 비틀린다
          pos.setXYZ(v, (r0 + off) * Math.cos(a), -(r0 + off) * Math.sin(a), z0 + zn * H + off * 0.3);
        }
        pos.needsUpdate = true; S.m.geometry.computeVertexNormals(); S.m.geometry.computeBoundingSphere();
      }
    };
    lift = hd * 0.6 + H;
  }
  if (P.cType === 'stamen') {   // 실 꽃술: 가는 꽃실 끝에 꽃밥, 가운데 암술머리
    const filMat = new THREE.MeshStandardMaterial({ color: col(P.c1).offsetHSL(0, 0.05, 0.12), roughness: 0.6 });
    const antMat = new THREE.MeshStandardMaterial({ color: col(P.c2), roughness: 0.45, emissive: col(P.c2), emissiveIntensity: 0.22 });
    const pisMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(((P.hue + 18) % 360) / 360, 0.55, 0.82, THREE.SRGBColorSpace), roughness: 0.5, emissive: 0x6a5aa8, emissiveIntensity: 0.25 });
    // 좁은 꽃 목에서 꽃실 다발이 곧게 솟아올랐다가 위에서 갈래갈래 퍼진다. 암술대는 그보다 조금 더 높이 나온다
    let top = 0;
    for (let q = 0; q < P.cN; q++) {
      const rz = z => (mix((P.seed ^ 0x51a7) >>> 0, q * 13 + z) % 1000) / 1000 - .5;
      const a = q * TAU / P.cN + rz(1) * 0.35, reach = 0.13 + rz(2) * 0.06, lf = 0.36 + rz(3) * 0.1;
      const cv3 = new THREE.CubicBezierCurve3(new THREE.Vector3(Math.cos(a) * 0.006, Math.sin(a) * 0.006, -0.01), new THREE.Vector3(Math.cos(a) * 0.008, Math.sin(a) * 0.008, lf * 0.55),
        new THREE.Vector3(Math.cos(a) * reach * 0.25, Math.sin(a) * reach * 0.25, lf * 1.02), new THREE.Vector3(Math.cos(a) * reach, Math.sin(a) * reach, lf));
      const fil = new THREE.Mesh(new THREE.TubeGeometry(cv3, 24, 0.0042, 6), filMat); fil.castShadow = true; center.add(fil);
      const an = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.024, 4, 10), antMat); an.position.copy(cv3.getPoint(1)); an.rotation.z = a; an.castShadow = true; center.add(an);
      top = Math.max(top, lf);
    }
    const sh = top * 1.15, sty = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, sh, 10), pisMat); sty.rotation.x = Math.PI / 2; sty.position.z = sh / 2 - 0.01; center.add(sty);
    for (let q = 0; q < 5; q++) { const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), pisMat), a = q * TAU / 5 + 0.3; lobe.scale.set(1, 0.32, 0.22); lobe.position.set(Math.cos(a) * 0.022, Math.sin(a) * 0.022, sh - 0.01); lobe.rotation.z = a; center.add(lobe); }
    lift = sh;
  }

  /* ---------- 2D에만 있던 꾸밈을 3D로: 술 다발 · 술 고리 · 이슬 ---------- */
  let tuftG = null, ringG = null;
  const wallC = new Map(), wallR = z => { const key = Math.round(z * 200); if (!wallC.has(key)) wallC.set(key, radiusAtA(Math.max(0, key / 200), 1)); return wallC.get(key); };   // 다 핀 꽃의 그 높이 안쪽 꽃잎 벽 반지름(가장 좁은 각도)
  if (P.tuft && P.tuft.kind === 'brush' && P.cType !== 'cushion') {   // (방석 꽃심이면 2D처럼 술 다발 없이)   // 엉겅퀴처럼 꽃심에서 솔처럼 촘촘히 솟은 술: 가운데는 곧게, 바깥은 비스듬히, 끝에 꽃밥
    const T = P.tuft, n = T.F.length, c0 = col(T.c[0]), c1 = col(T.c[1]);
    const fg = new THREE.CylinderGeometry(0.55, 1, 1, 5, 4, true); fg.translate(0, 0.5, 0); fg.rotateX(Math.PI / 2);   // 밑동에서 위(z)로 길이 1
    { const p = fg.attributes.position, cl = new Float32Array(p.count * 3); for (let v = 0; v < p.count; v++) { const u = p.getZ(v), c = c0.clone().lerp(c1, Math.pow(Math.max(0, u), 0.8)); cl[v * 3] = c.r; cl[v * 3 + 1] = c.g; cl[v * 3 + 2] = c.b; } fg.setAttribute('color', new THREE.BufferAttribute(cl, 3)); }
    const fib = new THREE.InstancedMesh(fg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), n);
    const tip = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshStandardMaterial({ color: c1.clone().offsetHSL(0.02, 0.05, 0.08), roughness: 0.5, emissive: c1, emissiveIntensity: 0.15 }), n);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 0, 1), D = new THREE.Vector3(), S = new THREE.Vector3(), Pp = new THREE.Vector3(), Cc = new THREE.Color();
    T.F.forEach(([a, L, o, tw], k) => {
      const jr = (mix(P.seed + k, 0x7a11) % 1000) / 1000, r0 = o * rd * 0.88, u = r0 / rd;
      let lean = Math.asin(Math.min(0.95, 0.35 + 0.6 * o)) * (0.85 + jr * 0.3), len = L * (0.85 + jr * 0.3) * 0.9;
      const a2 = a + tw * 0.3, z0 = hd * Math.pow(Math.max(0, 1 - u * u), 0.8) - 0.004;
      Pp.set(Math.cos(a) * r0, -Math.sin(a) * r0, z0);
      // 술은 꽃잎 잔 안에만: 술대 가운데·끝이 그 높이 안쪽 꽃잎 벽보다 안쪽에 있도록 기울기(모자라면 길이)를 줄인다 — 꽃잎 틈·꽃받침 쪽으로 새어 나오지 않게
      for (let it = 0; it < 24; it++) {
        D.set(Math.sin(lean) * Math.cos(a2), -Math.sin(lean) * Math.sin(a2), Math.cos(lean));
        const ok = [0.5, 1].every(f => { const x = Pp.x + D.x * len * f, y = Pp.y + D.y * len * f, z = Pp.z + D.z * len * f; return Math.hypot(x, y) < 0.85 * wallR(z); });
        if (ok) break;
        if (lean > 0.05) lean *= 0.85; else len *= 0.85;
      }
      Q.setFromUnitVectors(up, D);
      M.compose(Pp, Q, S.set(0.0026, 0.0026, len)); fib.setMatrixAt(k, M); fib.setColorAt(k, Cc.setScalar(0.85 + jr * 0.3));
      const ar = o > 0.12 ? 0.006 + jr * 0.004 : 0;
      M.compose(Pp.clone().addScaledVector(D, len), Q, S.set(ar, ar, ar * 1.6)); tip.setMatrixAt(k, M);
    });
    fib.castShadow = tip.castShadow = true;
    tuftG = new THREE.Group(); tuftG.add(fib, tip); center.add(tuftG);
  }
  if (P.tuft && P.tuft.kind === 'ring') {   // 시계꽃처럼 꽃심 둘레에서 꽃잎 위로 둥글게 퍼지는 가는 술: 안쪽·가운데·끝 세 띠 빛깔
    const T = P.tuft, cols = T.c.map(col), bands = [0.28, 0.5];
    // 다 핀 꽃잎 윗면 높이: 각도마다 모든 겹 꽃잎 몸매 가운데 가장 높은 곳, 술은 그 위에 살짝 떠서 눕는다
    const eB0 = eB; eB = 1;
    const pos = [], clr = [], idx = []; let base = 0;
    const NSEG = 12, RAD = 0.0042, RS = 4, r0P = Math.max(P.cR * 0.9, (T.F[0] ? T.F[0][1] : 0.6) * 0.24);   // 2D와 같은 굵기 비율, 술은 2D처럼 꽃심 컵(r0P) 가장자리에서 돋는다
    // 술 끝은 그 각도 바깥 꽃잎 끝 안쪽까지만 — 꽃잎 밖 허공으로 삐져나가지 않게
    const rEdge = a => { const dphi = TILT * tiltW(a), dkap = 0.18 * kapW(a); return profile(Math.max(0.2, P.L[0].len - xs), 1, 0, dphi, dkap)[0]; };
    // 술은 가장 안쪽 겹 꽃잎의 윗면(안쪽 면)을 따라 밑동에서부터 눕는다 — 꽃잎 몸매에 법선 방향으로 살짝 띄워, 꽃잎 벽 밖(꽃받침 쪽)으로는 절대 나가지 않게
    const kfI = innermost.kfn;
    for (const [a, L0, wv, ph] of T.F) {
      const dphi = TILT * tiltW(a), dkap = 0.18 * kapW(a), L = Math.min(L0, rEdge(a) * 0.82), pts = [];
      // 안쪽 꽃잎이 곧게 선 잔이면 반지름이 L에 끝내 못 미쳐 술이 꽃잎 끝 너머 허공으로 솟았다 — 안쪽 꽃잎 길이의 75%에서 멈춘다(이발)
      const sMax = Math.min(1.2, innermost.len * 0.75);
      let sL = 0.05; while (sL < sMax && profile(sL, 1, kfI, dphi, dkap)[0] < L) sL += 0.01;
      let s0 = 0.015; while (s0 < sL - 0.05 && profile(s0, 1, kfI, dphi, dkap)[0] < r0P) s0 += 0.005;
      for (let z = 0; z <= NSEG; z++) {
        const u = z / NSEG, sv = s0 + (sL - s0) * u;
        const [rv, zv] = profile(sv, 1, kfI, dphi, dkap), [r1, z1] = profile(sv + 0.01, 1, kfI, dphi, dkap), [r2, z2] = profile(Math.max(0, sv - 0.01), 1, kfI, dphi, dkap);
        let nr = -(z1 - z2), nz = r1 - r2; const nl = Math.hypot(nr, nz) || 1; nr /= nl; nz /= nl;
        const dd = maxOff + 0.012 + 0.008 * Math.sin(Math.PI * u), rr = rv + nr * dd, zz = zv + nz * dd;
        const aa = a + wv * Math.sin(u * 9 + ph) * u / Math.max(rr, 0.02);
        pts.push(new THREE.Vector3(Math.cos(aa) * rr, -Math.sin(aa) * rr, zz));
      }
      const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), NSEG * 2, RAD, RS, false), tp = tg.attributes.position, tu = tg.attributes.uv;
      for (let v = 0; v < tp.count; v++) {
        pos.push(tp.getX(v), tp.getY(v), tp.getZ(v)); const u = tu.getX(v), c = cols[u < bands[0] ? 0 : u < bands[1] ? 1 : 2]; clr.push(c.r, c.g, c.b);
      }
      const ti = tg.index.array; for (let i = 0; i < ti.length; i++) idx.push(ti[i] + base); base += tp.count; tg.dispose();
    }
    // 시계꽃 꽃심(2D drawPassion과 같은 차림): 술 밑동을 감싼 컵 · 연둣빛 기둥 · 기둥 끝에서 흐드러진 수술(샛노란 꽃밥) · 자줏빛 암술대 셋
    const PC = new THREE.Group(), rzP = z => (mix((P.seed ^ 0x51ac) >>> 0, z) % 1000) / 1000 - .5;
    const surf1 = (r, dp = 0, dk = 0) => { let pv = profile(0, 1, kfI, dp, dk); for (let q = 1; q <= 120; q++) { const pp = profile(q / 100, 1, kfI, dp, dk); if (pp[0] >= r) { const w = (r - pv[0]) / ((pp[0] - pv[0]) || 1); return lerp(pv[1], pp[1], clamp1(w)); } pv = pp; } return pv[1]; };
    // 둘레마다 꽃잎이 조금씩 더 서 있으니(기울기·휨 흔들림) 가장 높은 꽃잎 위에 깐다 — 컵 사이로 꽃잎이 비죽 나오지 않게
    const surfC = new Map(), surf = r => { const key = Math.round(r * 400); if (!surfC.has(key)) { let m = -1; for (let q = 0; q < 48; q++) { const a = q / 48 * TAU; m = Math.max(m, surf1(r, TILT * tiltW(a), 0.09 * kapW(a))); } surfC.set(key, m); } return surfC.get(key); };
    { // 컵: 꽃잎 윗면을 따라 깔린 둥근 판 — 가운데 연두에서 술 밑동 빛깔로
      const NR = 14, NA = 72, pos2 = [], cl2 = [], ix = [], g0 = new THREE.Color().setHSL(90 / 360, .4, .44, THREE.SRGBColorSpace), g1 = new THREE.Color().setHSL(96 / 360, .36, .34, THREE.SRGBColorSpace), c0 = cols[0];
      for (let i = 0; i <= NR; i++) { const u = i / NR, r = r0P * 1.06 * u, z = surf(Math.max(r, 0.001)) + maxOff + 0.004 + 0.022 * (1 - Math.pow(u, 3)), c = u < .38 ? g0.clone().lerp(g1, u / .38) : g1.clone().lerp(c0, clamp1((u - .38) / .32));
        for (let j = 0; j < NA; j++) { const a = j / NA * TAU, rr = r * (1 + (i === NR ? .04 * Math.sin(a * 7 + rzP(7) * 9) : 0)); pos2.push(Math.cos(a) * rr, -Math.sin(a) * rr, z); cl2.push(c.r, c.g, c.b); } }
      for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) { const a = i * NA + j, b = i * NA + (j + 1) % NA, c = a + NA, d = b + NA; ix.push(a, c, b, b, c, d); }
      const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos2, 3)); cg.setAttribute('color', new THREE.Float32BufferAttribute(cl2, 3)); cg.setIndex(ix); cg.computeVertexNormals();
      PC.add(new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })));
    }
    const zc = surf(0.001) + maxOff + 0.026, hC = r0P * 0.5;
    const colM = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(92 / 360, .42, .5, THREE.SRGBColorSpace), roughness: 0.55 });
    const colm = new THREE.Mesh(new THREE.CylinderGeometry(r0P * 0.09, r0P * 0.14, hC, 14), colM); colm.rotation.x = Math.PI / 2; colm.position.z = zc + hC / 2; PC.add(colm);
    const ovM = new THREE.Mesh(new THREE.SphereGeometry(r0P * 0.15, 16, 12), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(80 / 360, .55, .66, THREE.SRGBColorSpace), roughness: 0.45 })); ovM.scale.z = 0.8; ovM.position.z = zc + hC + r0P * 0.05; PC.add(ovM);
    const zTop = zc + hC, NSt = 18 + ((rzP(5) + .5) * 14 | 0), a0 = rzP(1) * TAU;
    const filM = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(70 / 360, .5, .74, THREE.SRGBColorSpace), roughness: 0.6 });
    const antM = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(52 / 360, .95, .64, THREE.SRGBColorSpace), roughness: 0.45, emissive: new THREE.Color().setHSL(48 / 360, .9, .4, THREE.SRGBColorSpace), emissiveIntensity: 0.35 });
    for (let k = 0; k < NSt; k++) {   // 수술: 기둥 끝에서 둘레로 휘어 내려와, 꽃실 끝 꽃밥이 컵 위에 떠 있다(2D처럼 개수·길이·휨이 제각각)
      const a = a0 + k / NSt * TAU + rzP(10 + k) * .35, L = r0P * (.75 + .85 * Math.pow(rzP(20 + k) + .5, .8)), bb = rzP(50 + k) * .5, ea = a - bb * .35;
      const ze = surf(L) + maxOff + 0.03 + 0.02 * (rzP(60 + k) + .5);
      const P0 = new THREE.Vector3(0, 0, zTop - 0.01), P3 = new THREE.Vector3(Math.cos(ea) * L, -Math.sin(ea) * L, ze);
      const P1 = new THREE.Vector3(Math.cos(a + bb) * L * .35, -Math.sin(a + bb) * L * .35, zTop + r0P * .25), P2 = new THREE.Vector3(Math.cos(a + bb * .5) * L * .8, -Math.sin(a + bb * .5) * L * .8, ze + r0P * .18);
      const cv = new THREE.CubicBezierCurve3(P0, P1, P2, P3);
      PC.add(new THREE.Mesh(new THREE.TubeGeometry(cv, 16, RAD * 0.9, 5), filM));
      const al = r0P * (.2 + .1 * (rzP(90 + k) + .5)), an = new THREE.Mesh(new THREE.CapsuleGeometry(al * .2, al * .38, 4, 8), antM);
      an.position.copy(P3); an.rotation.z = -ea + rzP(30 + k) * .9; an.rotation.order = 'ZXY'; PC.add(an);   // 꽃실 끝에 가로로 걸린 꽃밥
    }
    const sh = (300 + rzP(3) * 60) / 360, styM = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(sh, .26, .46, THREE.SRGBColorSpace), roughness: 0.5 }), knM = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(sh, .32, .4, THREE.SRGBColorSpace), roughness: 0.4 });
    for (let k = 0; k < 3; k++) {   // 암술대 셋: 기둥 위에서 비스듬히 솟아 끝에 동그란 암술머리
      const a = a0 + TAU / 10 + k * TAU / 3 + rzP(40 + k) * .15, L = r0P * .62, zE = zTop + r0P * .45;
      const cv = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, zTop + r0P * .05), new THREE.Vector3(Math.cos(a) * L * .4, -Math.sin(a) * L * .4, zE + r0P * .05), new THREE.Vector3(Math.cos(a) * L, -Math.sin(a) * L, zE));
      PC.add(new THREE.Mesh(new THREE.TubeGeometry(cv, 12, RAD * 1.6, 6), styM));
      const kn = new THREE.Mesh(new THREE.SphereGeometry(r0P * .085, 12, 8), knM); kn.position.copy(cv.getPoint(1)); PC.add(kn);
    }
    PC.traverse(o => { if (o.isMesh) o.castShadow = true; });
    eB = eB0;
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setAttribute('color', new THREE.Float32BufferAttribute(clr, 3)); rg.setIndex(idx); rg.computeVertexNormals();
    const rm = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })); rm.castShadow = true;
    ringG = new THREE.Group(); ringG.add(rm, PC); group.add(ringG);
  }
  // 이슬: 바깥 꽃잎 위에 맺혔다가 끝으로 굴러가 똑 떨어진다(2D와 같은 차례). 다 핀 뒤에만
  {
    const outer = FUSED ? [] : petals.filter(m => m.userData.sp.kfn < 0.2), NC = NS + 1, dew = [];
    const dm = new THREE.MeshPhysicalMaterial({ color: 0xeef6ff, emissive: 0x2a3446, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.5, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 1, depthWrite: false });
    const hm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
    const geoB = new THREE.SphereGeometry(1, 16, 10), geoH = new THREE.SphereGeometry(1, 8, 6);
    for (let k = 0; k < 3 && outer.length; k++) {
      const b = new THREE.Mesh(geoB, dm.clone()), h = new THREE.Mesh(geoH, hm.clone()); b.castShadow = true; b.add(h); h.position.set(-0.33, 0.3, 0.62); h.scale.setScalar(0.26);
      b.visible = false; group.add(b); dew.push({ k, b, h });
    }
    // 꽃잎 위 한 점: 길이 자리 sAl(0~1), 옆 자리 side(-1~1) → 꽃잎 곡면 위 점과 위쪽 법선
    const onPetal = (m, sAl, side) => {
      const { loc, sp } = m.userData, pa = m.geometry.attributes.position, NR = pa.count / NC, want = sAl * sp.len;
      let c = 0; while (c < NC - 2 && loc[(c + 1) * 2] < want) c++;
      const fc = clamp1((want - loc[c * 2]) / ((loc[(c + 1) * 2] - loc[c * 2]) || 1));
      const hwv = m.userData.hw(want), wy = side * 0.6 * (side > 0 ? hwv[0] : hwv[1]);
      let r = 0; while (r < NR - 2 && loc[((r + 1) * NC + c) * 2 + 1] > wy) r++;
      const y0 = loc[(r * NC + c) * 2 + 1], y1 = loc[((r + 1) * NC + c) * 2 + 1], fr = clamp1((y0 - wy) / ((y0 - y1) || 1));
      const V = (rr, cc) => new THREE.Vector3(pa.getX(rr * NC + cc), pa.getY(rr * NC + cc), pa.getZ(rr * NC + cc));
      const p = V(r, c).lerp(V(r, c + 1), fc).lerp(V(r + 1, c).lerp(V(r + 1, c + 1), fc), fr);
      const n = V(r, c + 1).sub(V(r, c)).cross(V(r + 1, c).sub(V(r, c))).normalize(); if (n.z < 0) n.negate();
      return [p, n];
    };
    const tUp = new THREE.Vector3(0, 0, 1), Qd = new THREE.Quaternion();
    // 이슬은 중력을 따른다: 맺힌 자리에서 꽃잎 면이 낮아지는 쪽으로 굴러가 가장 낮은 오목한 곳에 머문다.
    // 꽃잎 끝이 더 낮으면(아래로 처진 꽃잎) 끝까지 굴러가 똑 떨어진다. 길은 한 번 셈해 두고 다시 쓴다
    const pathOf = (m, s0, side) => {
      const zAt = s => onPetal(m, s, side)[0].z, step = 0.04;
      const dir = zAt(Math.max(0.16, s0 - step)) < zAt(Math.min(0.96, s0 + step)) ? -1 : 1;
      let s = s0, z = zAt(s0);
      for (let k = 0; k < 30; k++) { const s1 = Math.max(0.16, Math.min(0.96, s + dir * step)); if (s1 === s) break; const z1 = zAt(s1); if (z1 >= z - 0.0005) break; s = s1; z = z1; }
      return { sEnd: s, falls: dir > 0 && s >= 0.95, drop: z0 => z0 - z };
    };
    F_tick = (now, done) => {
      for (const d of dew) {
        if (!done) { d.b.visible = false; continue; }
        const T = 9 + (mix(P.seed, d.k * 31 + 7) % 500) / 100, off = (mix(P.seed, d.k * 17 + 3) % 1000) / 1000 * T;
        const u = (now / 1000 + off) / T, cyc = Math.floor(u), f = u - cyc, r = mulberry32((P.seed ^ Math.imul(d.k + 1, 0x9e37) ^ Math.imul(cyc, 0x85eb)) >>> 0);
        const m = outer[(r() * outer.length) | 0], s0 = 0.45 + r() * 0.3, side = (r() - 0.5) * 0.7, dr = 0.03 + r() * 0.02;
        if (!d.path || d.cyc !== cyc) { d.cyc = cyc; d.path = pathOf(m, s0, side); }
        const { sEnd, falls } = d.path, far = Math.abs(sEnd - s0) > 0.02;
        let sz = 0, p = null, n = tUp, a = 1;
        if (f < 0.12) { [p, n] = onPetal(m, s0, side); sz = dr * (0.4 + 0.6 * f / 0.12); a = f / 0.12; }   // 맺힌다
        else if (f < 0.55 || !far) {   // 낮은 쪽으로 점점 빨라지며 굴러간다(비탈이 없으면 그 자리에 머문다)
          const e = far ? Math.min(1, (f - 0.12) / 0.43) : 1, sc = s0 + (sEnd - s0) * e * e;
          [p, n] = onPetal(m, sc, side * (1 - 0.3 * e)); sz = dr;
          if (f > 0.9) a = Math.max(0, (1 - f) / 0.1);   // 한참 머문 뒤 스며들듯 사라진다
        }
        else if (falls && f < 0.8) {   // 꽃잎 끝에서 똑 — 아래로 떨어진다
          const e = (f - 0.55) / 0.25, [p0, n0] = onPetal(m, 0.95, side * 0.7), [p1] = onPetal(m, 0.9, side * 0.7);
          p = p0.clone().addScaledVector(p0.clone().sub(p1).normalize(), 0.04 * e); p.z -= 1.1 * e * e; n = n0; sz = dr * (1 - 0.4 * e); a = 1 - e;
        }
        else if (!falls) { [p, n] = onPetal(m, sEnd, side * 0.7); sz = dr; if (f > 0.9) a = Math.max(0, (1 - f) / 0.1); }   // 가장 낮은 곳에 고여 머문다
        if (!p || sz <= 0 || a <= 0) { d.b.visible = false; continue; }
        d.b.visible = true; Qd.setFromUnitVectors(tUp, n); d.b.quaternion.copy(Qd);
        d.b.position.copy(p).addScaledVector(n, sz * 0.5); d.b.scale.set(sz, sz, sz * 0.55);   // 꽃잎 위에 납작하게 앉은 물방울
        d.b.material.opacity = 0.5 * a; d.h.material.opacity = 0.9 * a;
      }
    };
  }

  function shape(t) {
    eB = eOf(t, 0);
    shapePetals(t); if (shapeSepals) shapeSepals(t);
    const e = eOf(t, 0), br = lerp(budR * 1.05, rimR * 0.85, e);
    if (tuftG) { const g1 = Math.max(0.01, sstep(0.45, 0.95, t)); tuftG.scale.setScalar(g1); }   // 술 다발은 꽃이 벌어지며 솟는다(가로·세로 함께 자라 봉오리 밖으로 삐지지 않게)
    if (ringG) { const g2 = Math.max(0.001, sstep(0.7, 1, t)); ringG.scale.set(g2, g2, 1); ringG.visible = t > 0.7; }   // 술 고리는 거의 다 핀 뒤 둥글게 펼쳐진다
    shapeBulb(e);
    // 꽃심은 그 높이의 가장 안쪽 꽃잎보다 안에 들도록 오므렸다가, 꽃잎이 벌어지는 만큼 펼친다
    // 가장 안쪽 겹 꽃잎의 실제 꼭짓점들로 '높이마다 가장 안쪽 꽃잎이 축에서 떨어진 거리'를 잰다 (흔들림·겹 띄움까지 그대로)
    const NB = 28, ZT = 0.7, rs = new Array(NB + 1).fill(Infinity); let zLow = Infinity;
    for (const m of petals) {
      const sp = m.userData.sp;   // 모든 꽃잎을 잰다: 어느 겹이든 가장 안쪽으로 들어온 꽃잎보다 꽃심이 안에 있게
      const a = m.geometry.attributes.position.array;
      for (let i = 0; i < a.length; i += 3) { const z = a[i + 2]; if (z < zLow) zLow = z; if (z < -0.01 || z > ZT) continue; const q = Math.max(0, Math.min(NB, Math.round(z / ZT * NB))), r = Math.hypot(a[i], a[i + 1]); if (r < rs[q]) rs[q] = r; }
    }
    { let f = -1; for (let q = 0; q <= NB; q++) if (isFinite(rs[q])) { f = q; break; }
      if (f > 0) for (let q = 0; q < f; q++) rs[q] = rs[f]; }   // 안쪽 겹이 돋는 높이보다 낮은 칸은 그 밑동 둘레와 같게
    for (let q = 0; q <= NB; q++) if (!isFinite(rs[q])) rs[q] = radiusAtA(q / NB * ZT, t) - maxOff;   // 그래도 빈 칸은 몸매 셈으로
    for (let q = 0; q <= NB; q++) rs[q] -= 0.003;
    const inner = z => { const f = Math.max(0, Math.min(NB - 0.001, z / ZT * NB)), q = Math.floor(f); return lerp(rs[q], rs[q + 1], f - q); };
    // 꽃심을 가장 안쪽 겹 꽃잎이 돋는 높이까지 올려, 꽃심 가장자리가 꽃잎 밑동에 바로 닿게 한다
    const lift0 = isFinite(zLow) ? Math.max(0, zLow - 0.002) : 0;
    center.position.z = lift0; if (budG) budG.position.z = lift0; if (skirt) skirt.scale.z = lift0 + 0.004;   // 치맛자락은 꽃 밑동 바닥까지만
    if (shapeBud) shapeBud(z => inner(z + lift0));
    // 꽃심의 여러 높이에서 '그 높이의 가장 안쪽 꽃잎' 안에 드는지 재어, 가장 빠듯한 곳에 맞춰 줄인다
    const chk = [[0.002, rd * 0.995, 0.007], [hd * 0.5, rd * 0.76, 0]];   // 밑동은 꽃잎 밑으로 살짝 파고들게(겹침 0.007) — 꽃심과 꽃잎 사이 틈을 완전히 닫는다   // 언덕 밑동이 가장 안쪽 꽃잎보다 넓어지지 않게
    if (P.cType === 'stamen') chk.push([0.36, 0.2], [0.2, 0.05], [0.08, 0.02]);
    let k = 1; for (const [z, r, ov = 0] of chk) k = Math.min(k, (inner(z + lift0) + ov) / r);
    k = Math.max(0.05, k);
    center.scale.set(k, k, 1);
    { // 바닥 언덕(과 치맛자락)은 꽃술·봉오리와 따로, 언제나 가장 안쪽 꽃잎 밑동까지 꽉 채운다 — 꽃 목에 바닥이 드러나지 않게
      let kD = 1; for (const [z, r, ov = 0] of [[0.002, rd * 0.995, 0.007], [hd * 0.5, rd * 0.76, 0]]) kD = Math.min(kD, (inner(z + lift0) + ov) / r);
      kD = Math.max(0.05, kD); cinfo.k = k; cinfo.kD = kD; dome.scale.set(kD / k, kD / k, 1); if (skirt) skirt.scale.x = skirt.scale.y = kD / k; }
    if (spill) {   // 넘친 가루: 다 핀 뒤에만, 그 자리 꽃잎·꽃심 겉면을 실제로 재어 그 위에 얹는다 (공중에 뜨지 않게)
      const done = t >= 0.999, M = new THREE.Matrix4();
      if (!done) { if (spill.placed !== false) { M.makeScale(0, 0, 0); for (let q = 0; q < spill.list.length; q++) spill.sm.setMatrixAt(q, M); spill.sm.instanceMatrix.needsUpdate = true; spill.placed = false; } }
      else if (!spill.placed) {
        group.updateMatrixWorld(true);
        const targets = []; group.traverse(o => { if (o.isMesh && (o.userData.sp || o === dome)) targets.push(o); });
        const rc = new THREE.Raycaster(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1), R0 = rd * k;
        spill.list.forEach((g, q) => {
          let sz = 0; const Pp = new THREE.Vector3();
          if (g.on) {
            const r = R0 * (1 + g.out), from = group.localToWorld(new THREE.Vector3(Math.cos(g.a) * r, Math.sin(g.a) * r, 1.5));
            const dir = group.localToWorld(new THREE.Vector3(Math.cos(g.a) * r, Math.sin(g.a) * r, 0)).sub(from).normalize();
            rc.set(from, dir); const hit = rc.intersectObjects(targets, false)[0];
            if (hit && hit.point) {
              const lp = group.worldToLocal(hit.point.clone());
              const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(group.matrixWorld.clone().invert()) : up.clone();
              if (n.z < 0) n.negate();
              // 꽃심 가장자리 높이 가까이, 그리고 위를 보는 면(가파르지 않은 곳)에 닿았을 때만 — 가파른 꽃잎 벽에 붙어 떠 보이지 않게
              if (hit.object === dome || (Math.abs(lp.z - center.position.z) < 0.05 && n.z > 0.4)) {
                sz = g.sz * k;
                Pp.copy(lp).addScaledVector(n, sz * 0.55); Q.setFromUnitVectors(up, n);
              }
            }
          }
          M.compose(Pp, Q, S.set(sz, sz, sz * 1.1)); spill.sm.setMatrixAt(q, M);
        });
        spill.sm.instanceMatrix.needsUpdate = true; spill.sm.computeBoundingSphere(); spill.placed = true;
      }
    }
  }
  cinfo.rd = rd; cinfo.rimR = rimR; cinfo.maxOff = maxOff; F = { group, shape, P, SHEER, cinfo, tick: F_tick, bloomMs, BP, G }; window._F = F;
}


/* ---------- 4. 꽃밭에서 불러 쓰는 문: open3D(P, 이름·꽃말·자리) / close3D() ---------- */
const BLOOM = 7000, HOLD = 900;
let bloomT0 = null, lastT = -1, running = false;
const camHome = () => { camera.position.set(0, -2.75, 2.75); controls.target.set(0, 0, 0.12); controls.autoRotate = true; controls.update(); };
function fitTitle() {   // 이름은 늘 한 줄: 넘치면 글자를 줄인다
  const h = $('v3dName'); h.style.fontSize = ''; let fs = parseFloat(getComputedStyle(h).fontSize);
  while (h.scrollWidth > h.parentElement.clientWidth - 8 && fs > 18) { fs -= 1; h.style.fontSize = fs + 'px'; }
}
function resize() {
  if (!running) return;
  fitTitle();
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.zoom = Math.min(1, (w / h) / 1.2); camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
// 휴대폰이 GPU를 잠깐 빼앗았다 돌려주면(다른 앱 전환 등) 비워 둔 캔버스 대신 꽃을 새로 만든다
renderer.domElement.addEventListener('webglcontextlost', e => e.preventDefault());
renderer.domElement.addEventListener('webglcontextrestored', () => { if (running && F) { const P = F.P; buildFlower(P); lastT = -1; } });
// 두 번 톡: 처음 보던 각도로 — 손가락 하나로 짧게, 거의 제자리에서 두 번 두드렸을 때만.
// (두 손가락으로 오므려 확대하면 손가락 두 개가 거의 함께 떨어져 '두 번 톡'으로 잘못 읽혀 처음 각도로 튕겼다)
const downs = new Map(); let lastTap = null, multi = false;
renderer.domElement.addEventListener('pointerdown', e => { downs.set(e.pointerId, [e.clientX, e.clientY, performance.now()]); if (downs.size > 1) { multi = true; lastTap = null; } });
const tapEnd = e => {
  const d = downs.get(e.pointerId); downs.delete(e.pointerId);
  if (e.type !== 'pointerup' || !d) { if (!downs.size) multi = false; return; }
  const t = performance.now(), tap = !multi && t - d[2] < 260 && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 12;
  if (!downs.size) multi = false;
  if (!tap) { lastTap = null; return; }
  if (lastTap && t - lastTap[2] < 320 && Math.hypot(e.clientX - lastTap[0], e.clientY - lastTap[1]) < 40) { camHome(); lastTap = null; }
  else lastTap = [e.clientX, e.clientY, t];
};
renderer.domElement.addEventListener('pointerup', tapEnd); renderer.domElement.addEventListener('pointercancel', tapEnd);
export function open3D(P, info) {
  $('v3dName').textContent = info.name; $('v3dMotto').innerHTML = info.motto; $('v3dLoc').textContent = info.loc || '';
  running = true; resize();
  buildFlower(P); bloomT0 = null; lastT = -1; camHome();
  let lastDraw = 0, shadowAt = -1e9;
  renderer.setAnimationLoop(now => {
    if (bloomT0 === null) bloomT0 = now;
    let moving = false;
    if (F) {
      const t = Math.min(1, Math.max(0, (now - bloomT0 - HOLD) / (F.bloomMs || BLOOM)));
      if (t !== lastT) { F.shape(t); lastT = t; moving = true; }
      F.tick(now, t >= 1);
      F.group.rotation.z = Math.sin(now / 2600) * 0.025; F.group.rotation.x = Math.sin(now / 3700) * 0.02;
    }
    // 다 핀 뒤 휴대폰에서는 1초에 30장만 그린다(천천히 도는 꽃이라 눈에 차이가 없고, 배터리와 열을 아낀다)
    if (!moving && LOW && now - lastDraw < 30) return;
    const dt = lastDraw ? Math.min(0.1, (now - lastDraw) / 1000) : 1 / 60; lastDraw = now;
    // 그림자는 꽃이 피는 동안만 매번, 다 핀 뒤에는 0.5초마다 (살랑거림 정도는 그림자에 티가 안 난다)
    if (moving || now - shadowAt > 500) { renderer.shadowMap.needsUpdate = true; shadowAt = now; }
    controls.update(dt); renderer.render(scene, camera);
  });
}
export function rebloom() { bloomT0 = null; }
export function close3D() { running = false; renderer.setAnimationLoop(null); disposeFlower(); renderer.renderLists.dispose(); }
export function _stats() {   // 시험용: 지금 꽃이 쓰는 그림(텍스처) 수와 대략의 GPU 메모리
  const seen = new Set(); let bytes = 0;
  if (F) F.group.traverse(o => { const ms = o.material ? [].concat(o.material) : []; for (const m of ms) for (const k of ['map', 'bumpMap', 'emissiveMap', 'alphaMap']) { const t = m[k]; if (t && !seen.has(t)) { seen.add(t); const im = t.image || {}; bytes += (im.__w || im.width || 0) * (im.__h || im.height || 0) * 4 * 1.33; } } });
  return { tex: seen.size, MB: +(bytes / 1048576).toFixed(1), gl: renderer.info.memory.textures, calls: renderer.info.render.calls };
}
export function _cam(x, y, z) { controls.autoRotate = false; camera.position.set(x, y, z); controls.target.set(0, 0, 0.12); controls.update(); }   // 시험용: 정해진 각도에서 보기
export function _proj(x, y, z) { camera.updateMatrixWorld(); const v = new THREE.Vector3(x, y, z).project(camera), r = renderer.domElement.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }
export function _still() { renderer.setAnimationLoop(null); if (F) F.group.rotation.set(0, 0, 0); controls.update(); renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); }   // 시험용: 멈춘 한 장
/* 이미지 저장용: 지금 보이는 각도 그대로, 배경 없이(투명) 정사각형 한 장을 크게 그려 돌려준다 */
export function snapshot(S) {
  const pr = renderer.getPixelRatio(), z = camera.zoom;
  renderer.setPixelRatio(1); renderer.setSize(S, S, false); camera.aspect = 1; camera.zoom = 1; camera.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera);
  const c = document.createElement('canvas'); c.width = c.height = S; c.getContext('2d').drawImage(renderer.domElement, 0, 0);
  renderer.setPixelRatio(pr); camera.zoom = z; resize(); renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera);
  return c;
}
