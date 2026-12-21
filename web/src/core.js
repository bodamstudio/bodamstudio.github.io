// ===== 3MF 메쉬 처리 핵심 (브라우저·Node 공용, three 없이 동작) =====
const enc = new TextEncoder(), dec = new TextDecoder();
const B = s => enc.encode(s);
export function find(b, pat, from = 0, to = b.length) {
  const p0 = pat[0], n = pat.length, lim = to - n;
  for (let i = from; i <= lim; i++) {
    if (b[i] === p0) { let k = 1; while (k < n && b[i + k] === pat[k]) k++; if (k === n) return i; }
  }
  return -1;
}
export function attr(tag, name) {
  const m = tag.match(new RegExp('\\s' + name.replace(/[:.]/g, '\\$&') + '\\s*=\\s*"([^"]*)"'));
  return m ? m[1] : null;
}
let P = 0;
function pnum(b, i) {
  let neg = false, v = 0, c = b[i];
  if (c === 45) { neg = true; i++; } else if (c === 43) i++;
  while ((c = b[i]) >= 48 && c <= 57) { v = v * 10 + (c - 48); i++; }
  if (c === 46) { i++; let f = 0.1; while ((c = b[i]) >= 48 && c <= 57) { v += (c - 48) * f; f *= 0.1; i++; } }
  if (c === 101 || c === 69) {
    i++; let en = false; c = b[i];
    if (c === 45) { en = true; i++; } else if (c === 43) i++;
    let ex = 0; while ((c = b[i]) >= 48 && c <= 57) { ex = ex * 10 + c - 48; i++; }
    v *= Math.pow(10, en ? -ex : ex);
  }
  P = i; return neg ? -v : v;
}
const hexv = c => (c >= 48 && c <= 57) ? c - 48 : (c >= 65 && c <= 70) ? c - 55 : (c >= 97 && c <= 102) ? c - 87 : 0;
const PAINT = B('paint_color'), MMU = B('slic3rpe:mmu_segmentation');
function eqAt(b, i, pat, len) { if (len !== pat.length) return false; for (let k = 0; k < len; k++) if (b[i + k] !== pat[k]) return false; return true; }

// TriangleSelector 직렬화 해독 → 가장 넓은 상태(필라멘트 번호)
export function decodePaint(str) {
  let pos = str.length - 1, buf = 0, nb = 0, guard = 0;
  const bits = n => { while (nb < n) { const v = pos >= 0 ? (parseInt(str[pos--], 16) || 0) : 0; buf |= v << nb; nb += 4; } const r = buf & ((1 << n) - 1); buf >>>= n; nb -= n; return r; };
  const acc = new Float64Array(20);
  const rec = w => {
    if (++guard > 100000) return;
    const split = bits(2);
    if (split) { bits(2); const k = split + 1; for (let c = 0; c < k; c++) rec(w / k); }
    else { let s = bits(2); if (s === 3) s = bits(4) + 3; acc[Math.min(s, 19)] += w; }
  };
  rec(1);
  let best = 0; for (let s = 1; s < 20; s++) if (acc[s] > acc[best]) best = s;
  return best;
}
export function encodePaint(s) { return s === 0 ? '' : s === 1 ? '4' : s === 2 ? '8' : (s - 3).toString(16).toUpperCase() + 'C'; }

export function parseMesh(b, s, e) {
  let pos = new Float32Array(3 * 4096), nv = 0, idx = new Uint32Array(3 * 8192), nt = 0, paint = new Uint8Array(8192);
  const raw = new Map();
  let i = s;
  while (i < e) {
    if (b[i] !== 60) { i++; continue; }
    if (b[i + 1] === 118 && b[i + 2] === 101 && b[i + 3] === 114 && b[i + 4] === 116 && b[i + 5] === 101 && b[i + 6] === 120 && b[i + 7] <= 32) {
      i += 7; let x = 0, y = 0, z = 0, cut = false;
      for (;;) {
        while (i < e && b[i] <= 32) i++;
        if (i >= e) { cut = true; break; }
        const c = b[i]; if (c === 47 || c === 62) break;
        const n0 = i; while (i < e && b[i] !== 61 && b[i] > 32) i++;
        const nl = i - n0, ch = b[n0]; while (i < e && b[i] !== 34 && b[i] !== 39) i++;
        if (i >= e) { cut = true; break; } // 잘린 태그: 따옴표가 없으면 빠져나온다
        const q = b[i]; i++;
        if (nl === 1) { const v = pnum(b, i); i = P; if (ch === 120) x = v; else if (ch === 121) y = v; else if (ch === 122) z = v; }
        while (i < e && b[i] !== q) i++;
        if (i >= e) { cut = true; break; } // 잘린 태그: 닫는 따옴표가 없으면 빠져나온다
        i++;
      }
      if (cut) continue; // 반쯤 읽힌 정점은 넣지 않는다
      if (nv * 3 + 3 > pos.length) { const t = new Float32Array(pos.length * 2); t.set(pos); pos = t; }
      pos[nv * 3] = x; pos[nv * 3 + 1] = y; pos[nv * 3 + 2] = z; nv++;
      continue;
    }
    if (b[i + 1] === 116 && b[i + 2] === 114 && b[i + 3] === 105 && b[i + 4] === 97 && b[i + 5] === 110 && b[i + 6] === 103 && b[i + 7] === 108 && b[i + 8] === 101 && b[i + 9] <= 32) {
      i += 9; let a = 0, bb = 0, cc = 0, st = 0, cut = false;
      for (;;) {
        while (i < e && b[i] <= 32) i++;
        if (i >= e) { cut = true; break; }
        const c = b[i]; if (c === 47 || c === 62) break;
        const n0 = i; while (i < e && b[i] !== 61 && b[i] > 32) i++;
        const nl = i - n0; while (i < e && b[i] !== 34 && b[i] !== 39) i++;
        if (i >= e) { cut = true; break; } // 잘린 태그: 따옴표가 없으면 빠져나온다
        const q = b[i]; i++; const v0 = i;
        while (i < e && b[i] !== q) i++;
        if (i >= e) { cut = true; break; } // 잘린 태그: 닫는 따옴표가 없으면 빠져나온다
        const v1 = i; i++;
        if (nl === 2 && b[n0] === 118) {
          let v = 0; for (let k = v0; k < v1; k++) v = v * 10 + b[k] - 48;
          const d = b[n0 + 1]; if (d === 49) a = v; else if (d === 50) bb = v; else if (d === 51) cc = v;
        } else if (eqAt(b, n0, PAINT, nl) || eqAt(b, n0, MMU, nl)) {
          const L = v1 - v0;
          if (L === 0) st = 0;
          else if (L === 1 && (b[v0] === 52 || b[v0] === 56 || b[v0] === 48)) st = b[v0] === 52 ? 1 : b[v0] === 56 ? 2 : 0;
          else if (L === 2 && (b[v1 - 1] === 67 || b[v1 - 1] === 99)) st = hexv(b[v0]) + 3;
          else { const str = dec.decode(b.subarray(v0, v1)); st = decodePaint(str); raw.set(nt, str); }
        }
      }
      if (cut) { raw.delete(nt); continue; } // 반쯤 읽힌 삼각형은 넣지 않는다
      if (nt * 3 + 3 > idx.length) { const t = new Uint32Array(idx.length * 2); t.set(idx); idx = t; const p2 = new Uint8Array(paint.length * 2); p2.set(paint); paint = p2; }
      idx[nt * 3] = a; idx[nt * 3 + 1] = bb; idx[nt * 3 + 2] = cc; paint[nt] = st; nt++;
      continue;
    }
    i++;
  }
  return { pos: pos.slice(0, nv * 3), idx: idx.slice(0, nt * 3), paint: paint.slice(0, nt), raw };
}

const OBJ = B('<object'), OBJE = B('</object>'), MESH = B('<mesh'), MESHE = B('</mesh>'), BUILD = B('<build');
export function parseModel(b, withBuild) {
  const objs = []; let i = 0;
  while ((i = find(b, OBJ, i)) >= 0) {
    if (b[i + 7] > 32 && b[i + 7] !== 62) { i += 7; continue; }
    let te = i; while (te < b.length && b[te] !== 62) te++;
    if (te >= b.length) break; // '>' 없이 끝난 잘린 파일: 더 읽을 태그가 없다
    const tag = dec.decode(b.subarray(i, te + 1));
    const selfClose = b[te - 1] === 47;
    let end = selfClose ? te + 1 : find(b, OBJE, te);
    if (end < 0) end = b.length;
    const o = { id: attr(tag, 'id'), name: attr(tag, 'name'), type: attr(tag, 'type'), mesh: null, comps: [] };
    if (!selfClose) {
      const ms = find(b, MESH, te, end);
      if (ms >= 0) {
        let me = find(b, MESHE, ms, end); me = me < 0 ? end : me + MESHE.length;
        o.meshStart = ms; o.meshEnd = me; o.mesh = parseMesh(b, ms, me);
      } else {
        const txt = dec.decode(b.subarray(te, end));
        for (const m of txt.matchAll(/<component\b[^>]*>/g)) o.comps.push({ path: attr(m[0], 'p:path'), objectid: attr(m[0], 'objectid'), T: attr(m[0], 'transform') });
      }
    }
    objs.push(o); i = selfClose ? te + 1 : end + 9;
  }
  const items = [];
  if (withBuild) {
    const bs = find(b, BUILD, 0);
    if (bs >= 0) { const txt = dec.decode(b.subarray(bs)); for (const m of txt.matchAll(/<item\b[^>]*>/g)) items.push({ objectid: attr(m[0], 'objectid'), T: attr(m[0], 'transform'), printable: attr(m[0], 'printable') }); }
  }
  return { objs, items };
}

// 3MF 행렬 문자열 → 4x4 열 우선 배열 (three.js Matrix4.elements 순서)
export function tm(str) {
  const e = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  if (!str) return e;
  const m = str.trim().split(/\s+/).map(Number);
  if (m.length < 12 || m.some(isNaN)) return e;
  // p' = p·M (행벡터): x' = x*m0 + y*m3 + z*m6 + m9
  return [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, m[9], m[10], m[11], 1];
}
export function mul(a, b) { // a*b, 열 우선
  const r = new Array(16);
  for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + rr] * b[c * 4 + k]; r[c * 4 + rr] = s; }
  return r;
}

// ---- 메쉬 XML 쓰기 ----
const f6 = x => { const r = Math.round(x * 1e6) / 1e6; return r === 0 ? '0' : String(r); };
export function meshXml(M, indent) {
  const ind = indent || '    ', parts = [], CH = 20000;
  const out = []; let buf = [];
  const flush = () => { if (buf.length) { out.push(enc.encode(buf.join(''))); buf = []; } };
  buf.push('<mesh>\n' + ind + '<vertices>\n');
  const p = M.pos, n = p.length / 3;
  for (let v = 0; v < n; v++) {
    buf.push(ind + ' <vertex x="' + f6(p[v * 3]) + '" y="' + f6(p[v * 3 + 1]) + '" z="' + f6(p[v * 3 + 2]) + '"/>\n');
    if (buf.length > CH) flush();
  }
  buf.push(ind + '</vertices>\n' + ind + '<triangles>\n');
  const t = M.idx, nt = t.length / 3, pa = M.paint, raw = M.raw;
  for (let k = 0; k < nt; k++) {
    let s = ind + ' <triangle v1="' + t[k * 3] + '" v2="' + t[k * 3 + 1] + '" v3="' + t[k * 3 + 2] + '"';
    const r = raw && raw.get(k);
    if (r) s += ' paint_color="' + r + '"'; else if (pa[k]) s += ' paint_color="' + encodePaint(pa[k]) + '"';
    buf.push(s + '/>\n');
    if (buf.length > CH) flush();
  }
  buf.push(ind + '</triangles>\n' + ind.slice(0, -1) + '</mesh>');
  flush();
  return out;
}
export function concat(arrs) {
  let n = 0; for (const a of arrs) n += a.length;
  const r = new Uint8Array(n); let o = 0; for (const a of arrs) { r.set(a, o); o += a.length; }
  return r;
}

// ---- 위상: 삼각형 이웃(변 공유) ----
export function triAdjacency(idx, nv) {
  const nt = idx.length / 3, adj = new Int32Array(nt * 3).fill(-1), map = new Map();
  for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) {
    const a = idx[t * 3 + e], b = idx[t * 3 + (e + 1) % 3];
    const key = a < b ? a * nv + b : b * nv + a;
    const o = map.get(key);
    if (o === undefined) map.set(key, t * 3 + e);
    else if (o >= 0) { adj[t * 3 + e] = (o / 3) | 0; adj[o] = t; map.set(key, -1); }
  }
  return adj;
}
// 정점 → 삼각형 목록 (CSR)
export function vertTris(idx, nv) {
  const cnt = new Uint32Array(nv + 1);
  for (let i = 0; i < idx.length; i++) cnt[idx[i] + 1]++;
  for (let i = 0; i < nv; i++) cnt[i + 1] += cnt[i];
  const list = new Uint32Array(idx.length), fill = cnt.slice(0, nv);
  for (let i = 0; i < idx.length; i++) list[fill[idx[i]]++] = (i / 3) | 0;
  return { off: cnt, list };
}

// ---- 면 쪼개기: L보다 긴 변을 반으로 (이웃과 같은 중점 공유 → 수밀 유지) ----
export function subdivide(M, L, maxTris) {
  let pos = Array.from(M.pos), idx = M.idx, paint = M.paint, L2 = L * L, passes = 0;
  while (passes++ < 8) {
    const nv0 = pos.length / 3, nt = idx.length / 3, mid = new Map();
    const len2 = (a, b) => { const dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1], dz = pos[a * 3 + 2] - pos[b * 3 + 2]; return dx * dx + dy * dy + dz * dz; };
    const key = (a, b) => a < b ? a * nv0 + b : b * nv0 + a;
    for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) {
      const a = idx[t * 3 + e], b = idx[t * 3 + (e + 1) % 3];
      if (len2(a, b) > L2) { const k = key(a, b); if (!mid.has(k)) { mid.set(k, pos.length / 3); pos.push((pos[a * 3] + pos[b * 3]) / 2, (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2, (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2); } }
    }
    if (!mid.size) break;
    const ni = [], np = [];
    for (let t = 0; t < nt; t++) {
      const v = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]], st = paint[t];
      const m = [0, 1, 2].map(e => { const k = key(v[e], v[(e + 1) % 3]); return mid.has(k) ? mid.get(k) : -1; });
      const cnt = (m[0] >= 0) + (m[1] >= 0) + (m[2] >= 0);
      const put = (a, b, c) => { ni.push(a, b, c); np.push(st); };
      if (cnt === 0) put(v[0], v[1], v[2]);
      else if (cnt === 3) { put(v[0], m[0], m[2]); put(m[0], v[1], m[1]); put(m[2], m[1], v[2]); put(m[0], m[1], m[2]); }
      else {
        // 회전해서 정규형으로
        let r = 0;
        if (cnt === 1) { r = m[0] >= 0 ? 0 : m[1] >= 0 ? 1 : 2; }
        else { r = m[2] < 0 ? 0 : m[0] < 0 ? 1 : 2; } // 표시 안 된 변이 e2가 되도록
        const V = [v[r], v[(r + 1) % 3], v[(r + 2) % 3]], Mm = [m[r], m[(r + 1) % 3], m[(r + 2) % 3]];
        if (cnt === 1) { put(V[0], Mm[0], V[2]); put(Mm[0], V[1], V[2]); }
        else { put(Mm[0], V[1], Mm[1]); put(V[0], Mm[0], Mm[1]); put(V[0], Mm[1], V[2]); }
      }
    }
    idx = Uint32Array.from(ni); paint = Uint8Array.from(np);
    if (maxTris && idx.length / 3 > maxTris) break;
  }
  return { pos: Float32Array.from(pos), idx, paint };
}

// ---- 평면 자르기 + 단면 막기 ----
// sd(v) = 정점의 부호 거리(로컬 좌표의 일차식 g·v + h). sd<0 쪽을 남김.
export function cutMesh(M, g, h, capState, tessFn) {
  const pos = M.pos, nv = pos.length / 3, idx = M.idx, nt = idx.length / 3;
  const sd = new Float64Array(nv);
  for (let v = 0; v < nv; v++) sd[v] = g[0] * pos[v * 3] + g[1] * pos[v * 3 + 1] + g[2] * pos[v * 3 + 2] + h;
  const np = Array.from(pos), ni = [], npa = [], inter = new Map(), next = new Map();
  const key = (a, b) => a < b ? a * nv + b : b * nv + a;
  const X = (a, b) => {
    const k = key(a, b); let r = inter.get(k);
    if (r === undefined) {
      const t = sd[a] / (sd[a] - sd[b]); r = np.length / 3;
      np.push(pos[a * 3] + (pos[b * 3] - pos[a * 3]) * t, pos[a * 3 + 1] + (pos[b * 3 + 1] - pos[a * 3 + 1]) * t, pos[a * 3 + 2] + (pos[b * 3 + 2] - pos[a * 3 + 2]) * t);
      inter.set(k, r);
    }
    return r;
  };
  let cut = 0;
  for (let t = 0; t < nt; t++) {
    const v = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]], k = v.map(x => sd[x] < 0), st = M.paint[t];
    const kc = k[0] + k[1] + k[2];
    if (kc === 3) { ni.push(v[0], v[1], v[2]); npa.push(st); continue; }
    if (kc === 0) continue;
    cut++;
    const poly = []; let exitP = -1, entryP = -1;
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3];
      if (k[e]) poly.push(a);
      if (k[e] !== k[(e + 1) % 3]) { const x = X(a, b); poly.push(x); if (k[e]) exitP = x; else entryP = x; }
    }
    for (let j = 1; j + 1 < poly.length; j++) { ni.push(poly[0], poly[j], poly[j + 1]); npa.push(st); }
    next.set(entryP, exitP); // 단면 경계(기존 면과 반대 방향)
  }
  // 고리 만들기
  const loops = [], seen = new Set(); let open = 0;
  for (const s of next.keys()) {
    if (seen.has(s)) continue;
    const loop = []; let c = s, guard = 0;
    while (c !== undefined && !seen.has(c) && guard++ < 1e7) { seen.add(c); loop.push(c); c = next.get(c); }
    if (c !== s) open++;
    if (loop.length >= 3) loops.push(loop);
  }
  // 단면 삼각분할
  let capTris = 0;
  const alias = new Map();
  if (loops.length && tessFn) {
    const gl = Math.hypot(g[0], g[1], g[2]), n = [g[0] / gl, g[1] / gl, g[2] / gl];
    const tmp = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = [n[1] * tmp[2] - n[2] * tmp[1], n[2] * tmp[0] - n[0] * tmp[2], n[0] * tmp[1] - n[1] * tmp[0]];
    const ul = Math.hypot(...u); u[0] /= ul; u[1] /= ul; u[2] /= ul;
    const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const L2 = loops.map(L => L.map(i => [np[i * 3] * u[0] + np[i * 3 + 1] * u[1] + np[i * 3 + 2] * u[2], np[i * 3] * w[0] + np[i * 3 + 1] * w[1] + np[i * 3 + 2] * w[2], i]));
    const area = L => { let s = 0; for (let j = 0; j < L.length; j++) { const p = L[j], q = L[(j + 1) % L.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
    const inside = (pt, L) => { let c = false; for (let j = 0, k = L.length - 1; j < L.length; k = j++) { const a = L[j], b = L[k]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    const ar = L2.map(area); let big = 0; ar.forEach((x, j) => { if (Math.abs(x) > Math.abs(ar[big])) big = j; });
    const sg = Math.sign(ar[big]) || 1, groups = [];
    L2.forEach((L, j) => { if (Math.sign(ar[j]) === sg) groups.push({ outer: L, a: Math.abs(ar[j]), holes: [] }); });
    groups.sort((x, y) => x.a - y.a);
    L2.forEach((L, j) => { if (Math.sign(ar[j]) === sg) return; const g = groups.find(G => inside(L[0], G.outer)); if (g) g.holes.push(L); });
    const combine = (ws, ids) => {
      const live = ids.filter((id, j) => id != null && ws[j] > 0);
      const d0 = live[0];
      if (live.every(id => Math.hypot(np[id * 3] - np[d0 * 3], np[id * 3 + 1] - np[d0 * 3 + 1], np[id * 3 + 2] - np[d0 * 3 + 2]) < 1e-5)) {
        for (const id of live) if (id !== d0) alias.set(id, d0); // 같은 자리 점은 하나로 합침 (길이 0 변 접기)
        return d0;
      }
      const r = np.length / 3; let x = 0, y = 0, z = 0;
      ids.forEach((id, j) => { if (id == null || !ws[j]) return; x += np[id * 3] * ws[j]; y += np[id * 3 + 1] * ws[j]; z += np[id * 3 + 2] * ws[j]; });
      np.push(x, y, z); return r;
    };
    // 겹친 몸체(합쳐지지 않은 셸)도 각자 닫히도록 바깥 고리 + 그 안의 구멍 단위로 따로 삼각분할
    for (const G of groups) {
    const tris = tessFn([G.outer, ...G.holes], combine);
    // libtess 는 모두 같은 방향으로 내보냄 → 면적 있는 삼각형들의 다수결로 방향 결정 (일직선 위 점 때문에 생기는 0 면적 삼각형도 버리지 않아야 수밀)
    let pos_ = 0, neg_ = 0;
    const dots = [];
    for (let j = 0; j < tris.length; j += 3) {
      const a = tris[j], b = tris[j + 1], c = tris[j + 2];
      const e1 = [np[b * 3] - np[a * 3], np[b * 3 + 1] - np[a * 3 + 1], np[b * 3 + 2] - np[a * 3 + 2]], e2 = [np[c * 3] - np[a * 3], np[c * 3 + 1] - np[a * 3 + 1], np[c * 3 + 2] - np[a * 3 + 2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const d = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2];
      if (d > 1e-12) pos_++; else if (d < -1e-12) neg_++;
    }
    const flip = neg_ > pos_;
    for (let j = 0; j < tris.length; j += 3) {
      const a = tris[j], b = tris[j + 1], c = tris[j + 2];
      if (a === b || b === c || a === c) continue;
      if (flip) ni.push(a, c, b); else ni.push(a, b, c);
      npa.push(capState); capTris++;
    }
    }
  }
  if (alias.size) {
    const root = v => { while (alias.has(v)) v = alias.get(v); return v; };
    const ni2 = [], np2 = [];
    for (let j = 0; j < ni.length; j += 3) {
      const a = root(ni[j]), b = root(ni[j + 1]), c = root(ni[j + 2]);
      if (a === b || b === c || a === c) continue;
      ni2.push(a, b, c); np2.push(npa[j / 3]);
    }
    return compact({ pos: np, idx: ni2, paint: np2, cut, loops: loops.length, open, capTris });
  }
  return compact({ pos: np, idx: ni, paint: npa, cut, loops: loops.length, open, capTris });
}
// 안 쓰는 정점 제거
export function compact(r) {
  const nv = r.pos.length / 3, map = new Int32Array(nv).fill(-1), out = []; let n = 0;
  const idx = new Uint32Array(r.idx.length);
  for (let i = 0; i < r.idx.length; i++) { const v = r.idx[i]; if (map[v] < 0) { map[v] = n++; out.push(r.pos[v * 3], r.pos[v * 3 + 1], r.pos[v * 3 + 2]); } idx[i] = map[v]; }
  return Object.assign(r, { pos: Float32Array.from(out), idx, paint: Uint8Array.from(r.paint) });
}

// ---- 검사: 열린 변 수 ----
export function openEdges(idx, nv) {
  const map = new Map();
  for (let t = 0; t < idx.length / 3; t++) for (let e = 0; e < 3; e++) {
    const a = idx[t * 3 + e], b = idx[t * 3 + (e + 1) % 3];
    const k = a < b ? a * nv + b : b * nv + a; map.set(k, (map.get(k) || 0) + (a < b ? 1 : -1));
  }
  let bad = 0; for (const v of map.values()) if (v !== 0) bad++;
  return bad;
}

// ---- STL 읽기 (정점 용접) ----
export function parseSTL(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  const n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const tris = [];
  // 바이너리 판별: 크기가 딱 맞거나, 뒤에 조금 덧붙은 경우(일부 프로그램)도 허용. 머리글이 solid 여도 facet 글자가 없으면 바이너리
  const need = 84 + n * 50, headTxt = dec.decode(u8.subarray(0, Math.min(u8.length, 1024)));
  const looksAscii = /^\s*solid/i.test(headTxt) && /facet|vertex/i.test(headTxt);
  const isBin = n > 0 && buf.byteLength >= need && (buf.byteLength === need || (buf.byteLength - need < 4096 && !looksAscii));
  if (isBin) {
    for (let i = 0; i < n; i++) { const o = 84 + i * 50 + 12; for (let k = 0; k < 9; k++) tris.push(dv.getFloat32(o + k * 4, true)); }
  } else {
    const s = dec.decode(u8); const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g; let m;
    while ((m = re.exec(s))) tris.push(+m[1], +m[2], +m[3]);
  }
  // 숫자가 아닌 꼭짓점(NaN·무한대)이 있는 삼각형은 버림
  for (let t = tris.length - 9; t >= 0; t -= 9) { let ok = true; for (let k = 0; k < 9; k++) if (!isFinite(tris[t + k])) { ok = false; break; } if (!ok) tris.splice(t, 9); }
  const map = new Map(), pos = [], idx = [];
  for (let i = 0; i < tris.length; i += 3) {
    const k = Math.round(tris[i] * 1e4) + ',' + Math.round(tris[i + 1] * 1e4) + ',' + Math.round(tris[i + 2] * 1e4);
    let v = map.get(k); if (v === undefined) { v = pos.length / 3; map.set(k, v); pos.push(tris[i], tris[i + 1], tris[i + 2]); }
    idx.push(v);
  }
  const fi = [];
  for (let i = 0; i < idx.length; i += 3) if (idx[i] !== idx[i + 1] && idx[i + 1] !== idx[i + 2] && idx[i] !== idx[i + 2]) fi.push(idx[i], idx[i + 1], idx[i + 2]);
  return { pos, idx: fi };
}

// ---- 프로젝트 설정: 필라멘트 슬롯 늘리기 ----
export function extendSlots(c, n, src, filkeys, flushFn) {
  const n0 = c.filament_colour.length; if (n <= n0) return c;
  const FK = new Set(filkeys || []);
  for (const k of Object.keys(c)) {
    const v = c[k];
    if (!Array.isArray(v) || k === 'flush_volumes_matrix' || k === 'different_settings_to_system' || k === 'filament_map_2') continue;
    if (!(FK.has(k) || k.startsWith('filament_') || k === 'default_filament_colour')) continue;
    if (!v.length || v.length % n0) continue;
    const per = v.length / n0;
    for (let i = n0; i < n; i++) for (let j = 0; j < per; j++) v.push(k === 'filament_self_index' ? String(i + 1) : v[(src - 1) * per + j]);
  }
  const d = c.different_settings_to_system;
  if (Array.isArray(d) && d.length === n0 + 2) c.different_settings_to_system = [d[0]].concat(d.slice(1, n0 + 1), new Array(n - n0).fill(d[src] || ''), [d[d.length - 1]]);
  return c;
}
export function rebuildFlush(c, oldHex, flushFn) {
  const hex = c.filament_colour.map(h => h.slice(0, 7)), n = hex.length, old = c.flush_volumes_matrix || [];
  const n0 = oldHex.length, per0 = n0 * n0, nz = Math.max(1, Math.round(old.length / (per0 || 1))) || 2, mat = [];
  for (let z = 0; z < nz; z++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i === j) { mat.push('0'); continue; }
    const same = i < n0 && j < n0 && oldHex[i] === hex[i] && oldHex[j] === hex[j];
    mat.push(same && old[z * per0 + i * n0 + j] != null ? old[z * per0 + i * n0 + j] : String(flushFn(hex[i], hex[j])));
  }
  c.flush_volumes_matrix = mat;
  return c;
}

// libtess 로 단면 삼각분할 (홀수 규칙: 구멍 자동 처리)
export function makeTess(libtess) {
  return (loops, combine) => {
    const t = new libtess.GluTesselator(), out = [];
    t.gluTessCallback(libtess.gluEnum.GLU_TESS_VERTEX_DATA, (d, o) => o.push(d));
    t.gluTessCallback(libtess.gluEnum.GLU_TESS_BEGIN, () => {});
    t.gluTessCallback(libtess.gluEnum.GLU_TESS_ERROR, () => {});
    t.gluTessCallback(libtess.gluEnum.GLU_TESS_EDGE_FLAG, () => {});
    t.gluTessCallback(libtess.gluEnum.GLU_TESS_COMBINE, (coords, data, w) => combine(w, data));
    t.gluTessProperty(libtess.gluEnum.GLU_TESS_WINDING_RULE, libtess.windingRule.GLU_TESS_WINDING_ODD);
    t.gluTessNormal(0, 0, 1);
    t.gluTessBeginPolygon(out);
    for (const L of loops) { t.gluTessBeginContour(); for (const p of L) t.gluTessVertex([p[0], p[1], 0], p[2]); t.gluTessEndContour(); }
    t.gluTessEndPolygon();
    return out;
  };
}

// ---- OBJ 읽기 (다각형은 부채꼴로 삼각형화) ----
export function parseOBJ(text) {
  const pos = [], idx = [], col = []; let hasCol = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('v ')) { const p = line.trim().split(/\s+/); pos.push(+p[1], +p[2], +p[3]); if (p.length >= 7) { hasCol = true; let r = +p[4], g = +p[5], b = +p[6]; if (r > 1 || g > 1 || b > 1) { r /= 255; g /= 255; b /= 255; } col.push(r, g, b); } else col.push(1, 1, 1); }
    else if (line.startsWith('f ')) {
      const n = pos.length / 3;
      const f = line.trim().split(/\s+/).slice(1).map(s => { const i = parseInt(s, 10); return i < 0 ? n + i : i - 1; }).filter(i => i >= 0 && i < n);
      for (let k = 1; k + 1 < f.length; k++) if (f[0] !== f[k] && f[k] !== f[k + 1] && f[0] !== f[k + 1]) idx.push(f[0], f[k], f[k + 1]);
    }
  }
  return hasCol ? { pos, idx, vcol: col } : { pos, idx };
}

// 같은 세 점을 쓰는 겹친 삼각형 정리 (반대 방향 쌍은 둘 다 제거, 같은 방향 중복은 하나만)
export function dedupeFaces(r) {
  const idx = r.idx, nt = idx.length / 3, seen = new Map(), drop = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    if (a === b || b === c || a === c) { drop[t] = 1; continue; }
    const s = [a, b, c].sort((x, y) => x - y), k = s[0] + ',' + s[1] + ',' + s[2];
    const o = seen.get(k);
    if (o === undefined) { seen.set(k, t); continue; }
    if (o < 0) continue;
    const oa = idx[o * 3], ob = idx[o * 3 + 1], oc = idx[o * 3 + 2];
    const same = (oa === a && ob === b) || (oa === b && ob === c) || (oa === c && ob === a);
    if (same) drop[t] = 1; else { drop[t] = 1; drop[o] = 1; seen.set(k, -1); }
  }
  if (!drop.some(x => x)) return r;
  const ni = [], np = [];
  for (let t = 0; t < nt; t++) if (!drop[t]) { ni.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]); np.push(r.paint[t]); }
  return compact({ pos: r.pos, idx: ni, paint: np });
}
// 변 하나를 두 면이 정확히 나눠 쓰지 않는 곳 수 (열린 변 + 3개 이상 겹친 변)
export function badEdges(idx, nv) {
  const m = new Map();
  for (let t = 0; t < idx.length / 3; t++) for (let e = 0; e < 3; e++) {
    const a = idx[t * 3 + e], b = idx[t * 3 + (e + 1) % 3], k = a < b ? a * nv + b : b * nv + a;
    m.set(k, (m.get(k) || 0) + 1);
  }
  let bad = 0; for (const v of m.values()) if (v !== 2) bad++;
  return bad + openEdges(idx, nv);
}

// ---- 색: sRGB(0~255) → Lab ----
export function rgbLab(r, g, b) {
  const f = c => { c /= 255; return c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const t = v => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))];
}
// ---- 가중 k-평균 (k-means++ 시작) ----
export function kmeans(pts, w, k, dim, iters, seed) {
  const n = pts.length / dim; k = Math.max(1, Math.min(k, n));
  let rnd = seed || 12345; const rand = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const C = new Float64Array(k * dim), d2 = new Float64Array(n).fill(Infinity);
  let tw = 0; for (let i = 0; i < n; i++) tw += w[i];
  let pick = 0, acc = 0, r0 = rand() * tw; for (let i = 0; i < n; i++) { acc += w[i]; if (acc >= r0) { pick = i; break; } }
  for (let c = 0; c < k; c++) {
    if (c > 0) { let s = 0; for (let i = 0; i < n; i++) s += d2[i] * w[i]; let r = rand() * s; pick = n - 1; for (let i = 0; i < n; i++) { r -= d2[i] * w[i]; if (r <= 0) { pick = i; break; } } }
    for (let j = 0; j < dim; j++) C[c * dim + j] = pts[pick * dim + j];
    for (let i = 0; i < n; i++) { let d = 0; for (let j = 0; j < dim; j++) { const e = pts[i * dim + j] - C[c * dim + j]; d += e * e; } if (d < d2[i]) d2[i] = d; }
  }
  const lab = new Int32Array(n);
  for (let it = 0; it < (iters || 20); it++) {
    const S = new Float64Array(k * dim), W = new Float64Array(k); let moved = 0;
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) { let d = 0; for (let j = 0; j < dim; j++) { const e = pts[i * dim + j] - C[c * dim + j]; d += e * e; } if (d < bd) { bd = d; best = c; } }
      if (lab[i] !== best) { lab[i] = best; moved++; }
      W[best] += w[i]; for (let j = 0; j < dim; j++) S[best * dim + j] += pts[i * dim + j] * w[i];
    }
    for (let c = 0; c < k; c++) if (W[c] > 0) for (let j = 0; j < dim; j++) C[c * dim + j] = S[c * dim + j] / W[c];
    if (!moved && it) break;
  }
  return { centers: C, labels: lab, k };
}
export function nearestCenter(C, k, dim, p, o) {
  let best = 0, bd = Infinity;
  for (let c = 0; c < k; c++) { let d = 0; for (let j = 0; j < dim; j++) { const e = p[o + j] - C[c * dim + j]; d += e * e; } if (d < bd) { bd = d; best = c; } }
  return best;
}
// ---- 작은 얼룩 정리: 이웃 다수결 (바뀐 삼각형만) ----
export function despeckle(labels, adj, mask, passes) {
  const nt = labels.length;
  for (let p = 0; p < (passes || 2); p++) {
    const out = labels.slice(); let ch = 0;
    for (let t = 0; t < nt; t++) {
      if (mask && !mask[t]) continue;
      const a = adj[t * 3], b = adj[t * 3 + 1], c = adj[t * 3 + 2], L = labels[t];
      const la = a >= 0 ? labels[a] : -9, lb = b >= 0 ? labels[b] : -9, lc = c >= 0 ? labels[c] : -9;
      let nl = L;
      if (la === lb && la !== L && la !== -9) nl = la; else if (la === lc && la !== L && la !== -9) nl = la; else if (lb === lc && lb !== L && lb !== -9) nl = lb;
      if (nl !== L) { out[t] = nl; ch++; }
    }
    labels.set(out);
    if (!ch) break;
  }
  return labels;
}
