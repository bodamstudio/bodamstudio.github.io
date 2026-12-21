import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
/*CORE*/
{
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const $ = id => document.getElementById(id);
const BD = JSON.parse($('bdata').textContent);
const tess = makeTess(window.libtess);
const BP = window.BambuProject;

// 아이패드·아이폰 (iPadOS 사파리는 Mac 처럼 보여서 터치 수로도 판별)
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = !!(window.navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
// ---------------- 상태 ----------------
const S = {
  proj: null, meshes: [], sel: null, tool: 'view', slot: 1, brush: 2, front: true, penOnly: false,
  fillMode: 'angle', angle: 30, sub: 0.8, cutAxis: 2, keep: 0, scMode: 'up', sc: 6, scs: 0.3,
  pal: [], palChanged: false, origHex: [], undo: [], redo: []
};
try { const p = JSON.parse(localStorage.getItem('e3mf-prefs') || '{}'); Object.assign(S, p); } catch (e) {}
const savePrefs = () => { try { localStorage.setItem('e3mf-prefs', JSON.stringify({ brush: S.brush, front: S.front, penOnly: S.penOnly, angle: S.angle, sub: S.sub, sc: S.sc, scs: S.scs })); } catch (e) {} };

// ---------------- 테마 ----------------
const applyTheme = t => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
try { const t = localStorage.getItem('e3mf-theme'); applyTheme(t && t !== 'auto' ? t : null); } catch (e) {}
let themePref = 'auto'; try { themePref = localStorage.getItem('e3mf-theme') || 'auto'; } catch (e) {}

// ---------------- 알림·진행 ----------------
let toastT = 0;
const toast = (m, ms) => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms || 2600); };
const busy = window.__busy = (on, txt, p) => { $('busy').classList.toggle('on', !!on); if (txt) $('busyT').textContent = txt; $('busyB').style.width = ((p || 0) * 100).toFixed(0) + '%'; };
const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// ---------------- 3D 장면 ----------------
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
view.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 5000);
camera.up.set(0, 0, 1); camera.position.set(128, -180, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(128, 128, 0); controls.enableDamping = true; controls.dampingFactor = 0.12; controls.zoomSpeed = 1.2;
const hemi = new THREE.HemisphereLight(0xffffff, 0x9a9488, 1.5); hemi.position.set(0, 0, 1); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 1.6); camera.add(key); key.position.set(0.35, 0.6, 1);
const fillL = new THREE.DirectionalLight(0xffffff, 0.5); fillL.position.set(-1, -1, -0.5); scene.add(fillL);
scene.add(camera);
const bedGroup = new THREE.Group(); scene.add(bedGroup);
const cutPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x9a7346, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
cutPlane.visible = false; scene.add(cutPlane);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.95 }));
ring.renderOrder = 10; ring.visible = false; scene.add(ring);
const selBox = new THREE.Box3Helper(new THREE.Box3(), 0x9a7346); selBox.visible = false; scene.add(selBox);
const css = n => getComputedStyle(document.body).getPropertyValue(n).trim();
function cssColor(name) { const d = document.createElement('i'); d.style.color = `var(${name})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }
function syncSceneColors() {
  scene.background = new THREE.Color(cssColor('--view'));
  const acc = new THREE.Color(cssColor('--acc')); cutPlane.material.color.copy(acc); selBox.material.color.copy(acc);
  bedGroup.children.forEach(o => { if (o.userData.bed) o.material.color.set(cssColor('--panel')); if (o.userData.grid) o.material.color.set(cssColor('--line')); });
}
function drawBeds(plates) {
  bedGroup.clear();
  for (const [x, y] of plates) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(256, 256), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    m.position.set(x + 128, y + 128, -0.05); m.userData.bed = 1; bedGroup.add(m);
    const pts = []; for (let i = 0; i <= 256; i += 16) { pts.push(x + i, y, 0, x + i, y + 256, 0, x, y + i, 0, x + 256, y + i, 0); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xcccccc })); l.userData.grid = 1; bedGroup.add(l);
  }
  syncSceneColors();
}
drawBeds([[0, 0]]);
function resize() { const r = view.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); need = true; }
new ResizeObserver(resize).observe(view);
let need = true;
controls.addEventListener('change', () => { need = true; });
(function loop() { requestAnimationFrame(loop); if (controls.update() || need) { renderer.render(scene, camera); need = false; } })();

// ---------------- 색 ----------------
const linByte = new Map();
function palLin(slot) {
  const hex = (S.pal[slot - 1] || { hex: '#999999' }).hex;
  let v = linByte.get(hex); if (!v) { const c = new THREE.Color(hex); v = [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]; linByte.set(hex, v); }
  return v;
}

// ---------------- 렌더용 지오메트리 ----------------
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0.0 });
const ghostMat = new THREE.MeshStandardMaterial({ color: 0x88aadd, transparent: true, opacity: 0.25, depthWrite: false });
/*GEO-BEGIN*/
// 화면용 지오메트리는 면마다 색이 달라 정점을 공유하지 않는다(비인덱스).
// M.pos(정점 배열)를 삼각형 순서대로 펼쳐 담되, 이미 있는 배열은 크기가 같으면 그대로 다시 쓴다.
function fillPos(p, pos, idx) {
  for (let t = 0, n = idx.length, o = 0; t < n; t++, o += 3) {
    const v = idx[t] * 3;
    p[o] = pos[v]; p[o + 1] = pos[v + 1]; p[o + 2] = pos[v + 2];
  }
  return p;
}
// 삼각형 구성이 그대로인 작업(회전·크기·반전·되돌리기)이면 버퍼와 BVH 를 새로 만들지 않고 다시 쓴다.
function geoKeepable(M, nt) {
  const g = M.geo;
  return !!(g && g.boundsTree && g.attributes.position && g.attributes.color
    && g.attributes.position.array.length === nt * 9 && g.attributes.color.array.length === nt * 9);
}
// 예전 지오메트리를 먼저 놓아 준다. dispose() 로 GPU 버퍼를 바로 돌려주고, BVH·정점 배열 참조도 끊는다.
function dropGeo(M) {
  const g = M.geo; if (!g) return g;
  g.boundsTree = null;
  for (const o of M.objs) if (o.geometry === g) o.geometry = null;
  M.geo = null;
  g.dispose();
  return g;
}
function buildGeo(M, keepTopology) {
  const nt = M.idx.length / 3;
  let g;
  if (keepTopology && geoKeepable(M, nt)) {
    // 같은 삼각형 수·순서: 정점 배열만 다시 채우고 BVH 는 refit (수백 MB 재할당·재구축을 피한다)
    g = M.geo;
    const pa = g.attributes.position;
    fillPos(pa.array, M.pos, M.idx);
    pa.clearUpdateRanges(); pa.needsUpdate = true;
  } else {
    dropGeo(M);   // 새 배열을 만들기 전에 예전 지오메트리(버퍼·BVH)를 먼저 놓는다 → 순간 최대 메모리를 줄인다
    const pa = new THREE.BufferAttribute(new Float32Array(nt * 9), 3);
    fillPos(pa.array, M.pos, M.idx);
    g = new THREE.BufferGeometry();
    g.setAttribute('position', pa);
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(nt * 9), 3, true));
    M.geo = g;
    for (const o of M.objs) o.geometry = g;
  }
  recolor(M);
  g.computeBoundingBox(); g.computeBoundingSphere();
  if (g.boundsTree) g.boundsTree.refit(); else g.boundsTree = new MeshBVH(g, { indirect: true });
  M.adj = null; M.vt = null; M.nrm = null;
  need = true;
}
/*GEO-END*/
function recolor(M, list) {
  const c = M.geo.attributes.color, a = c.array, base = M.ext || 1;
  const put = t => { const s = M.paint[t] || base, v = palLin(s); for (let k = 0; k < 3; k++) { a[t * 9 + k * 3] = v[0]; a[t * 9 + k * 3 + 1] = v[1]; a[t * 9 + k * 3 + 2] = v[2]; } };
  if (list) { let lo = Infinity, hi = -1; for (const t of list) { put(t); if (t < lo) lo = t; if (t > hi) hi = t; } if (hi >= 0) { c.clearUpdateRanges(); c.addUpdateRange(lo * 9, (hi - lo + 1) * 9); } }
  else { const nt = M.paint.length; for (let t = 0; t < nt; t++) put(t); c.clearUpdateRanges(); }
  c.needsUpdate = true; need = true;
}
function refreshPositions(M, tris) {
  const pa = M.geo.attributes.position, p = pa.array;
  for (const t of tris) for (let k = 0; k < 3; k++) { const v = M.idx[t * 3 + k]; p[t * 9 + k * 3] = M.pos[v * 3]; p[t * 9 + k * 3 + 1] = M.pos[v * 3 + 1]; p[t * 9 + k * 3 + 2] = M.pos[v * 3 + 2]; }
  pa.clearUpdateRanges(); pa.needsUpdate = true; need = true;
}

// ---------------- 파일 열기 ----------------
const fileIn = $('fileIn');
$('bOpen2').onclick = () => fileIn.click();
fileIn.onchange = () => { const f = fileIn.files[0]; fileIn.value = ''; if (f) openFile(f); };
view.addEventListener('dragover', e => { e.preventDefault(); view.classList.add('drop'); });
view.addEventListener('dragleave', () => view.classList.remove('drop'));
view.addEventListener('drop', e => { e.preventDefault(); view.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
$('bCloudOpen').onclick = () => showTab('cloud');
$('bSample').onclick = () => openMeshAsProject(samplePebble(), '연습용 모델');

// 이름에 확장자가 없거나 틀려도(메신저·파일 앱에서 받은 파일) 내용을 보고 종류를 알아냄
async function sniffKind(f, low) {
  const ext = (low.match(/\.(stl|obj|glb|gltf|3mf|zip)$/) || [])[1];
  if (ext) return ext === 'zip' ? '3mf' : ext;
  const size = f.size, head = new Uint8Array(await f.slice(0, 1024).arrayBuffer());
  if (head[0] === 0x50 && head[1] === 0x4b) return '3mf';
  if (head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46) return 'glb';
  if (size >= 84) { const n = new DataView(head.buffer).getUint32(80, true); if (n > 0 && size >= 84 + n * 50 && size - (84 + n * 50) < 4096) return 'stl'; }
  const txt = new TextDecoder().decode(head);
  if (/^\s*solid/i.test(txt) && /facet|vertex/i.test(txt)) return 'stl';
  if (/^\s*(v|vn|vt|f|o|g|mtllib|usemtl)\s/m.test(txt) && /^\s*v\s/m.test(txt)) return 'obj';
  if (/^\s*\{/.test(txt) && /"asset"/.test(txt)) return 'gltf';
  return '';
}
async function openFile(f) {
  let nm = f.name || 'model', low = nm.toLowerCase();
  try {
    const kind = await sniffKind(f, low);
    if (!kind) { toast('3MF, STL, OBJ, GLB 파일만 열 수 있어요', 3500); return; }
    // 확장자가 없던 파일은 알아낸 종류로 이름을 맞춤 (아래 분기·저장 이름에 쓰임)
    if (!low.endsWith('.' + kind) && !(kind === '3mf' && low.endsWith('.zip'))) { nm = nm.replace(/^.*[:\/]/, '').replace(/\.[a-z0-9]{1,5}$/i, '') + '.' + kind; low = nm.toLowerCase(); }
    if (low.endsWith('.stl')) { busy(1, 'STL 읽는 중…', 0.2); await frame(); const r = parseSTL(await f.arrayBuffer()); if (!r.idx.length) throw new Error('STL에서 삼각형을 찾지 못했어요'); return openMeshAsProject(r, nm.replace(/\.stl$/i, '')); }
    if (low.endsWith('.glb') || low.endsWith('.gltf')) { const g = await openGLB(f); return openColored(nm.replace(/\.(glb|gltf)$/i, ''), g.soup, g.col, 'y'); }
    if (low.endsWith('.obj')) { busy(1, 'OBJ 읽는 중…', 0.2); await frame(); const r = parseOBJ(await f.text()); if (!r.idx.length) throw new Error('OBJ에서 면을 찾지 못했어요'); if (r.vcol) { const g = objToSoup(r); busy(0); return openColored(nm.replace(/\.obj$/i, ''), g.soup, g.col, 'y'); } return openMeshAsProject(r, nm.replace(/\.obj$/i, '')); }
    if (low.endsWith('.gcode.3mf')) { toast('슬라이스된 .gcode.3mf 는 편집할 수 없어요. 프로젝트 3MF를 열어 주세요.', 4000); return; }
    await loadZip(f, nm.replace(/\.zip$/i, ''));
  } catch (e) { console.error(e); busy(0); toast('열기 실패: ' + (e.message || e), 5000); }
}

function centerMesh(r) {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < r.pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], r.pos[i + k]); mx[k] = Math.max(mx[k], r.pos[i + k]); }
  const c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, mn[2]];
  const v = []; for (let i = 0; i < r.pos.length; i += 3) v.push(r.pos[i] - c[0], r.pos[i + 1] - c[1], r.pos[i + 2] - c[2]);
  return { v, f: Array.from(r.idx), w: mx[0] - mn[0], h: mx[1] - mn[1] };
}
async function openMeshAsProject(r, name, extra) {
  busy(1, '프로젝트 만드는 중…', 0.4); await frame();
  const m = centerMesh(r);
  if (m.w > 250 || m.h > 250) toast('판(256mm)보다 커요. 모양 수정 탭에서 크기를 줄이세요.', 4000);
  const data = Object.assign({}, BD, { template: JSON.parse(JSON.stringify(BD.template)) });
  data.template.wall_generator = 'arachne';
  const d = data.template.different_settings_to_system; if (Array.isArray(d)) d[0] = (d[0] ? d[0] + ';' : '') + 'wall_generator';
  const res = { parts: [{ name, extruder: 1, mesh: { v: m.v, f: m.f } }], width: Math.min(m.w, 240), height: Math.min(m.h, 180) };
  let slots = [{ line: 'Basic', hex: '#FFFFFF' }, { line: 'Basic', hex: '#000000' }];
  if (extra && extra.slots && extra.slots.length) { slots = extra.slots.map(s => ({ line: s.line === 'PLA Matte' ? 'Matte' : 'Basic', hex: s.hex })); while (slots.length < 2) slots.push({ line: 'Basic', hex: '#000000' }); }
  const pj = BP.project(JSZip, [{ name, res }], { data, quality: '0.12', ironing: false, slots, title: name });
  const blob = await pj.zip.generateAsync({ type: 'blob' });
  await loadZip(blob, name, true);
  if (extra && extra.paint && S.meshes[0] && S.meshes[0].paint.length === extra.paint.length) {
    const M = S.meshes[0]; M.paint.set(extra.paint); M.dirty = true;
    extra.slots.forEach((s, i) => { const p = S.pal[i]; if (!p) return; p.hex = s.hex.toUpperCase(); p.line = s.line; const ft = FILBY[s.line]; if (ft) { p.type = (ft.info || {}).filament_type || p.type; p.id = ft.p || p.id; } });
    S.palChanged = true; linByte.clear(); recolor(M); renderSlots(); renderFil(); renderInfo(); bump();
    toast('필라멘트 ' + extra.slots.length + '색으로 칠해진 프로젝트로 열었어요. 붓·스포이드로 다듬어 보세요', 3800);
  }
}
function samplePebble() {
  // 정이십면체를 쪼갠 매끈한 조약돌 (연습용)
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  v = v.map(p => { const l = Math.hypot(...p); return p.map(x => x / l); });
  for (let it = 0; it < 4; it++) {
    const mid = new Map(), nf = [];
    const m = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!mid.has(k)) { const p = v[a].map((x, i) => (x + v[b][i]) / 2), l = Math.hypot(...p); mid.set(k, v.length); v.push(p.map(x => x / l)); } return mid.get(k); };
    for (const [a, b, c] of f) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    f = nf;
  }
  const pos = [];
  for (const p of v) { const z = p[2] < 0 ? p[2] * 0.55 : p[2]; pos.push(p[0] * 30, p[1] * 22, (z + 0.55) * 16); }
  // 바닥을 평평하게
  for (let i = 2; i < pos.length; i += 3) if (pos[i] < 1.2) pos[i] = 0;
  return { pos, idx: f.flat() };
}

function relPath(p) { return (p || '').replace(/^\//, ''); }
async function loadZip(fileOrBlob, name, generated) {
  disposeAll();
  busy(1, '파일 여는 중…', 0.05); await frame();
  const zip = await JSZip.loadAsync(fileOrBlob);
  let rootPath = '3D/3dmodel.model';
  const rel = zip.file('_rels/.rels');
  if (rel) { const t = await rel.async('string'); const m = t.match(/Target="([^"]+\.model)"/i); if (m) rootPath = relPath(m[1]); }
  if (!zip.file(rootPath)) { const any = Object.keys(zip.files).find(k => /\.model$/i.test(k)); if (!any) throw new Error('3MF 안에 모델이 없어요'); rootPath = any; }
  const files = {};
  const total = Object.keys(zip.files).filter(k => /\.model$/i.test(k)).length;
  let done = 0;
  async function getFile(p) {
    if (!files[p]) {
      busy(1, '모델 읽는 중… (' + (done + 1) + '/' + total + ')', 0.1 + 0.75 * done / Math.max(1, total)); await frame();
      const zf = zip.file(p); if (!zf) throw new Error('없는 파일: ' + p);
      const bytes = await zf.async('uint8array');
      files[p] = { bytes, ...parseModel(bytes, p === rootPath) }; done++;
    }
    return files[p];
  }
  const root = await getFile(rootPath);
  // 설정
  let settings = null, msText = null;
  const ps = zip.file('Metadata/project_settings.config'); if (ps) { try { settings = JSON.parse(await ps.async('string')); } catch (e) {} }
  const msf = zip.file('Metadata/model_settings.config'); if (msf) msText = await msf.async('string');
  const msObj = parseModelSettings(msText);
  const meshes = new Map(), list = [];
  async function resolve(fp, oid, T, rootId, depth) {
    const F = await getFile(fp), o = F.objs.find(x => x.id === oid);
    if (!o || depth > 8) return;
    if (o.mesh) {
      const k = fp + '#' + oid;
      let M = meshes.get(k);
      if (!M) {
        M = { key: k, path: fp, oid, pos: o.mesh.pos, idx: o.mesh.idx, paint: o.mesh.paint, raw: o.mesh.raw, obj: o, inst: [], objs: [], refs: [], dirty: false, ext: 1, name: o.name || '' };
        meshes.set(k, M); list.push(M);
      }
      M.inst.push({ T, rootId });
      return;
    }
    for (const c of o.comps) {
      const cp = c.path ? relPath(c.path) : fp;
      const M0 = list.length;
      await resolve(cp, c.objectid, mul(T, tm(c.T)), rootId, depth + 1);
      const M = meshes.get(cp + '#' + c.objectid);
      if (M && depth === 0) {
        const ob = msObj[rootId] || {}, pt = (ob.parts || {})[c.objectid] || {};
        if (!M.refs.length) { M.name = pt.name || ob.name || M.name; M.ext = +(pt.ext || ob.ext || 1) || 1; M.subtype = pt.subtype || 'normal_part'; }
        M.refs.push({ rootId, part: c.objectid });
      }
    }
  }
  for (const it of root.items) {
    await resolve(rootPath, it.objectid, tm(it.T), it.objectid, 0);
  }
  for (const M of list) if (!M.refs.length) { const ob = msObj[M.inst[0].rootId] || {}; M.name = M.name || ob.name || '객체'; M.ext = +(ob.ext || 1) || 1; M.subtype = 'normal_part'; }
  busy(1, '화면 준비 중…', 0.9); await frame();
  // 팔레트
  S.pal = settings && Array.isArray(settings.filament_colour) ? settings.filament_colour.map((h, i) => ({ hex: ('#' + h.replace('#', '').slice(0, 6)).toUpperCase(), type: (settings.filament_type || [])[i] || 'PLA', id: (settings.filament_settings_id || [])[i] || '' })) : ['#FFFFFF', '#1B1A17', '#C12E1F', '#1F5FAD'].map(h => ({ hex: h, type: 'PLA', id: '' }));
  let maxS = 0; for (const M of list) { for (let t = 0; t < M.paint.length; t++) if (M.paint[t] > maxS) maxS = M.paint[t]; maxS = Math.max(maxS, M.ext); }
  while (S.pal.length < maxS) S.pal.push({ hex: '#888888', type: 'PLA', id: '' });
  S.origHex = S.pal.map(p => p.hex); S.palChanged = false; linByte.clear();
  S.proj = { zip, name, rootPath, files, settings, msText, generated, plain: !settings };
  S.meshes = list; S.undo = []; S.redo = []; if (typeof rev !== 'undefined') { savedRev = rev; autoBadge(); }
  // 화면에 올리기
  const plates = new Set();
  for (const M of list) {
    M.objs = [];
    for (const I of M.inst) {
      const o = new THREE.Mesh(undefined, M.subtype && M.subtype !== 'normal_part' ? ghostMat : mat);
      o.matrixAutoUpdate = false; o.matrix.fromArray(I.T); o.matrixWorldNeedsUpdate = true; o.userData.M = M; o.userData.I = I;
      M.objs.push(o); scene.add(o);
      const px = Math.floor((I.T[12] + 25) / (256 * 1.2)), py = Math.floor((I.T[13] + 25) / (256 * 1.2));
      plates.add(px * 256 * 1.2 + ',' + py * 256 * 1.2);
    }
    buildGeo(M);
  }
  drawBeds([...plates].map(s => s.split(',').map(Number)));
  busy(0);
  $('empty').hidden = true; $('tools').hidden = false; $('chip').hidden = false; $('side').hidden = false;
  $('fname').textContent = name + (S.proj.plain ? ' · 일반 3MF' : '') + ' · 객체 ' + list.length + '개';
  $('bSave').disabled = false;
  select(list.find(M => M.subtype === 'normal_part') || list[0]);
  fitView();
  renderSlots(); renderFil(); renderInfo(); updateUndo();
  if (S.proj.plain) toast('Bambu 프로젝트 설정이 없는 3MF예요. 색칠은 저장되지만 필라멘트 색은 Bambu Studio에서 지정하세요.', 5000);
  else if (generated) toast('Bambu X2D 고품질 0.12mm 프로젝트로 만들었어요.', 3200);
}
function parseModelSettings(t) {
  const out = {}; if (!t) return out;
  for (const m of t.matchAll(/<object id="(\d+)">([\s\S]*?)<\/object>/g)) {
    const body = m[2], ob = { parts: {} };
    const head = body.split('<part')[0];
    ob.name = (head.match(/key="name" value="([^"]*)"/) || [])[1];
    ob.ext = (head.match(/key="extruder" value="([^"]*)"/) || [])[1];
    for (const p of body.matchAll(/<part id="(\d+)" subtype="([^"]*)">([\s\S]*?)<\/part>/g)) {
      ob.parts[p[1]] = { subtype: p[2], name: (p[3].match(/key="name" value="([^"]*)"/) || [])[1], ext: (p[3].match(/key="extruder" value="([^"]*)"/) || [])[1] };
    }
    out[m[1]] = ob;
  }
  return out;
}
function disposeAll() {
  // 이전 프로젝트의 되돌리기 사본(지오메트리 통째)을 먼저 놓아, 새 파일을 읽는 동안 메모리가 겹치지 않게 한다
  S.undo = []; S.redo = [];
  for (const M of S.meshes) {
    for (const o of M.objs) { scene.remove(o); if (o.geometry === M.geo) o.geometry = null; }
    M.objs = [];
    dropGeo(M);
  }
  S.meshes = []; S.sel = null; selBox.visible = false; cutPlane.visible = false;
  updateUndo();
}

// ---------------- 선택·보기 ----------------
function worldBox(M, I) {
  const T = (I || M.inst[0]).T, p = M.pos, mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    for (let k = 0; k < 3; k++) { const w = T[k] * x + T[4 + k] * y + T[8 + k] * z + T[12 + k]; if (w < mn[k]) mn[k] = w; if (w > mx[k]) mx[k] = w; }
  }
  return { mn, mx, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]] };
}
function select(M) {
  S.sel = M || null;
  if (M) { M.box = worldBox(M); selBox.box.set(new THREE.Vector3(...M.box.mn), new THREE.Vector3(...M.box.mx)); selBox.visible = true; }
  else selBox.visible = false;
  need = true; renderShape(); renderInfo(); updateChip(); if (curTab === 'shape') renderMergeSel(); if (curTab === 'carve') { $('carveNeed').hidden = !!M; }
}
function fitView(top, front) {
  const b = new THREE.Box3();
  for (const M of S.meshes) for (const o of M.objs) { o.updateMatrixWorld(); const bb = M.geo.boundingBox.clone().applyMatrix4(o.matrixWorld); b.union(bb); }
  if (b.isEmpty()) return;
  const c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() / 2 || 50;
  const vf = THREE.MathUtils.degToRad(camera.fov / 2), hf = Math.atan(Math.tan(vf) * camera.aspect), d = r / Math.sin(Math.min(vf, hf)) * 1.05;
  const dir = top ? new THREE.Vector3(0, -0.001, 1) : front ? new THREE.Vector3(0, -1, 0.15) : new THREE.Vector3(0.45, -1, 0.75);
  controls.target.copy(c); camera.position.copy(c).add(dir.normalize().multiplyScalar(d));
  camera.near = Math.max(0.05, d / 200); camera.far = d * 20; camera.updateProjectionMatrix(); controls.update(); need = true;
}
$('vFit').onclick = () => fitView(); $('vTop').onclick = () => fitView(true); $('vFront').onclick = () => fitView(false, true);
function updateChip() {
  const M = S.sel, c = $('chip');
  if (!M) { c.innerHTML = '선택된 객체 없음'; return; }
  const s = M.box.size, nt = M.idx.length / 3;
  c.innerHTML = '';
  const b = document.createElement('b'); b.textContent = M.name || '객체'; c.append(b, document.createElement('br'));
  c.append(`${s[0].toFixed(1)} × ${s[1].toFixed(1)} × ${s[2].toFixed(1)} mm`, document.createElement('br'), `삼각형 ${nt.toLocaleString()}개` + (M.inst.length > 1 ? ` · 복사본 ${M.inst.length}개` : ''));
}

// ---------------- 도구 바 ----------------
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
function setTool(t) {
  if (t === 'pick' && S.tool !== 'pick') S.prevTool = S.tool === 'view' ? 'brush' : S.tool;
  S.tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  applyControlMode();
  ring.visible = false; need = true;
  updateCur();
}
function applyControlMode() {
  const tool = S.tool !== 'view';
  controls.mouseButtons = { LEFT: tool ? null : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: tool ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN };
  controls.touches = { ONE: tool && !S.penOnly ? null : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
}
applyControlMode();
function updateCur() {
  const sw = $('curSw');
  if (S.slot === 0) { sw.style.background = 'repeating-linear-gradient(45deg,#bbb 0 4px,#fff 4px 8px)'; sw.title = '지우개'; }
  else { sw.style.background = S.pal[S.slot - 1]?.hex || '#999'; sw.title = S.slot + '번 색'; }
}
$('curSw').onclick = () => openPick(0, 'use');

// ---------------- 탭 ----------------
const PANES = { paint: '색칠', shape: '모양 수정', carve: '새기기·구멍', auto: '자동 칠하기', fil: '필라멘트', cloud: '클라우드', info: '정보' };
let curTab = null;
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => (curTab === b.dataset.tab && !$('panel').hidden) ? closePanel() : showTab(b.dataset.tab));
function showTab(t) {
  curTab = t; $('panel').hidden = false; document.body.classList.add('panelOpen'); $('panelT').textContent = PANES[t];
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  Object.keys(PANES).forEach(k => $('p-' + k).hidden = k !== t);
  cutPlane.visible = t === 'shape' && !!S.sel; if (cutPlane.visible) updateCutPlane();
  if (t === 'carve') carveShow(); else carveHide();
  if (t === 'auto') apShow(); else apHide();
  if (t === 'shape') renderMergeSel();
  if (t === 'cloud') { cloudView(); if (me) cloudList(); }
  need = true;
}
function closePanel() {
  $('panel').hidden = true; document.body.classList.remove('panelOpen'); curTab = null;
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.remove('on'));
  cutPlane.visible = false; carveHide(); apHide(); need = true;
}
$('panelX').onclick = closePanel;
addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('setModal').hidden) $('setModal').hidden = true; else closePanel(); } });

// ---------------- 설정 ----------------
const BUILD = '/*BUILD_INFO*/';
$('bSet').onclick = () => { $('setModal').hidden = false; };
$('setX').onclick = () => { $('setModal').hidden = true; };
$('setModal').addEventListener('click', e => { if (e.target === $('setModal')) $('setModal').hidden = true; });
seg('segTheme', () => themePref, v => { themePref = v; applyTheme(v === 'auto' ? null : v); try { localStorage.setItem('e3mf-theme', v); } catch (e) {} setTimeout(syncSceneColors, 30); });
$('verTx').textContent = '웹 ' + BUILD;
$('updMsg').textContent = '웹 버전은 항상 최신이에요';
$('bUpd').hidden = true;

// ---------------- 입력 위젯 ----------------
function bindNum(nId, rId, getter, setter) {
  const n = $(nId), r = $(rId);
  const show = () => { const v = getter(); n.value = +v.toFixed(3); if (r) { if (v > +r.max) r.max = v; if (v < +r.min) r.min = v; r.value = v; } };
  n.addEventListener('change', () => { const v = parseFloat(n.value); if (!isNaN(v)) { setter(v); } show(); });
  n.addEventListener('keydown', e => { if (e.key === 'Enter') n.blur(); });
  if (r) r.addEventListener('input', () => { setter(parseFloat(r.value)); n.value = +getter().toFixed(3); });
  show(); return show;
}
const showBrush = bindNum('nBrush', 'rBrush', () => S.brush, v => { S.brush = Math.max(0.1, v); savePrefs(); });
bindNum('nAngle', 'rAngle', () => S.angle, v => { S.angle = Math.min(180, Math.max(1, v)); savePrefs(); });
bindNum('nSub', 'rSub', () => S.sub, v => { S.sub = Math.max(0.15, v); savePrefs(); renderInfo(); });
bindNum('nSc', 'rSc', () => S.sc, v => { S.sc = Math.max(0.3, v); savePrefs(); });
bindNum('nScs', 'rScs', () => S.scs, v => { S.scs = Math.min(1, Math.max(0.02, v)); savePrefs(); });
const recMap = { brush: ['nBrush', 'rBrush'], angle: ['nAngle', 'rAngle'], sub: ['nSub', 'rSub'], scs: ['nScs', 'rScs'] };
document.querySelectorAll('[data-rec]').forEach(b => b.onclick = e => { e.preventDefault(); const [n] = recMap[b.dataset.rec]; $(n).value = b.dataset.v; $(n).dispatchEvent(new Event('change')); });
$('cFront').checked = S.front; $('cFront').onchange = e => { S.front = e.target.checked; savePrefs(); };
$('cPen').checked = S.penOnly; $('cPen').onchange = e => { S.penOnly = e.target.checked; savePrefs(); applyControlMode(); };
function seg(id, get, set) { const el = $(id); const sh = () => el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === String(get()))); el.onclick = e => { const b = e.target.closest('button'); if (!b) return; set(b.dataset.v); sh(); }; sh(); return sh; }
seg('segFill', () => S.fillMode, v => { S.fillMode = v; $('fAngle').style.display = v === 'angle' ? '' : 'none'; });
seg('segSculpt', () => S.scMode, v => { S.scMode = v; updateCur(); });
const shAxis = seg('segAxis', () => S.cutAxis, v => { S.cutAxis = +v; setupCut(); });
seg('segKeep', () => S.keep, v => { S.keep = +v; });

// ---------------- 슬롯 ----------------
function renderSlots() {
  const el = $('slots'); el.innerHTML = '';
  const mk = (i) => {
    const b = document.createElement('button'); b.className = 'slot' + (i === 0 ? ' erase' : '') + (S.slot === i ? ' on' : '');
    if (i) b.style.background = S.pal[i - 1].hex;
    const sp = document.createElement('span'); sp.textContent = i ? String(i) : '지움'; b.append(sp);
    b.title = i ? i + '번 필라멘트' : '지우개'; b.setAttribute('aria-label', b.title);
    b.onclick = () => { S.slot = i; renderSlots(); updateCur(); if (S.tool === 'view' || S.tool === 'sculpt') setTool('brush'); };
    if (i) b.ondblclick = () => openPick(i, 'edit');
    el.append(b);
  };
  S.pal.forEach((p, i) => mk(i + 1)); mk(0);
  const cs = $('capSlot'), cur = cs.value; cs.innerHTML = '';
  const o0 = document.createElement('option'); o0.value = '0'; o0.textContent = '객체 기본색'; cs.append(o0);
  S.pal.forEach((p, i) => { const o = document.createElement('option'); o.value = String(i + 1); o.textContent = (i + 1) + '번 (' + p.hex + ')'; cs.append(o); });
  cs.value = cur || '0'; if (!cs.value) cs.value = '0';
  updateCur(); if (typeof renderCarveSlots === 'function' && curTab === 'carve') renderCarveSlots();
}

// ---------------- 실행취소 ----------------
// 되돌리기 한 칸이 붙드는 메모리(지오메트리 사본·좌표 배열). 큰 모델을 여러 번 고치면 이게 제일 크게 늘므로 상한을 둔다.
/*UNDO-BEGIN*/
const UNDO_BYTES = 192 * 1024 * 1024;
function undoBytes(u) {
  let n = 0; const add = a => { if (a && a.byteLength) n += a.byteLength; };
  if (u.type === 'geom') { for (const s of [u.before, u.after]) if (s) { add(s.pos); add(s.idx); add(s.paint); } }
  else if (u.type === 'verts' || u.type === 'paint') { add(u.old); add(u.nw); add(u.tris); }
  else if (u.type === 'fn') { add(u.old); add(u.nw); add(u.tris); n += u.bytes || 0; }
  return n;
}
function pushUndo(u) {
  bump(); S.undo.push(u); if (S.undo.length > 60) S.undo.shift();
  let g = 0, bytes = 0, cut = -1;
  for (let i = S.undo.length - 1; i >= 0; i--) {
    const it = S.undo[i];
    bytes += undoBytes(it);
    if (it.type === 'geom' || (it.type === 'fn' && it.bytes)) { if (++g > 6) { cut = i; break; } }
    if (bytes > UNDO_BYTES && i < S.undo.length - 1) { cut = i; break; }
  }
  if (cut >= 0) S.undo.splice(0, cut + 1);
  S.redo = []; updateUndo();
}
/*UNDO-END*/
function updateUndo() { $('bUndo').disabled = !S.undo.length; $('bRedo').disabled = !S.redo.length; }
function applyU(u, back) {
  const M = u.M;
  if (u.type === 'paint') {
    const vals = back ? u.old : u.nw;
    for (let j = 0; j < u.tris.length; j++) M.paint[u.tris[j]] = vals[j];
    if (back) for (const [t, s] of u.raw) M.raw.set(t, s); else for (const t of u.raw.keys()) M.raw.delete(t);
    recolor(M, u.tris);
  } else if (u.type === 'verts') {
    const vals = back ? u.old : u.nw;
    for (let j = 0; j < u.verts.length; j++) { const v = u.verts[j]; M.pos[v * 3] = vals[j * 3]; M.pos[v * 3 + 1] = vals[j * 3 + 1]; M.pos[v * 3 + 2] = vals[j * 3 + 2]; }
    refreshPositions(M, u.tris); M.geo.boundsTree.refit(); M.geo.computeBoundingBox(); M.geo.computeBoundingSphere(); M.nrm = null;
  } else if (u.type === 'geom') {
    const s = back ? u.before : u.after;
    M.pos = s.pos; M.idx = s.idx; M.paint = s.paint; M.raw = new Map(s.raw); buildGeo(M, u.keep);
  }
  M.dirty = true;
  if (S.sel === M) select(M); renderInfo();
}
function undo() { const u = S.undo.pop(); if (!u) return; bump(); if (u.type === 'fn') u.undo(); else applyU(u, true); S.redo.push(u); updateUndo(); toast('되돌렸어요: ' + u.label, 1400); }
function redo() { const u = S.redo.pop(); if (!u) return; bump(); if (u.type === 'fn') u.redo(); else applyU(u, false); S.undo.push(u); updateUndo(); toast('다시 실행: ' + u.label, 1400); }
$('bUndo').onclick = undo; $('bRedo').onclick = redo;
addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (e.key === 'i' || e.key === 'I') setTool('pick');
  else if (e.key === '[') { S.brush = Math.max(0.2, S.brush / 1.2); showBrush(); savePrefs(); }
  else if (e.key === ']') { S.brush = S.brush * 1.2; showBrush(); savePrefs(); }
});

// ---------------- 색칠 동작 ----------------
const stroke = { on: false, M: null, old: new Map(), raw: new Map() };
function paintTris(M, tris, s) {
  const changed = [];
  for (const t of tris) {
    if (M.paint[t] === s && !M.raw.has(t)) continue;
    if (!stroke.old.has(t)) stroke.old.set(t, M.paint[t]);
    if (M.raw.has(t)) { if (!stroke.raw.has(t)) stroke.raw.set(t, M.raw.get(t)); M.raw.delete(t); }
    M.paint[t] = s; changed.push(t);
  }
  if (changed.length) { recolor(M, changed); M.dirty = true; }
}
function beginStroke(M) { stroke.on = true; stroke.M = M; stroke.old = new Map(); stroke.raw = new Map(); }
function endStroke(label) {
  if (!stroke.on) return; stroke.on = false;
  const M = stroke.M; if (!stroke.old.size) return;
  const tris = Uint32Array.from(stroke.old.keys()), old = Uint8Array.from(stroke.old.values()), nw = new Uint8Array(tris.length);
  for (let j = 0; j < tris.length; j++) nw[j] = M.paint[tris[j]];
  pushUndo({ type: 'paint', M, tris, old, nw, raw: stroke.raw, label: label || '칠하기' });
  renderInfo();
}
const _v = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
function triNormal(M, t, out) {
  const p = M.pos, i = M.idx;
  _a.fromArray(p, i[t * 3] * 3); _b.fromArray(p, i[t * 3 + 1] * 3); _d.fromArray(p, i[t * 3 + 2] * 3);
  _c.copy(_a).add(_b).add(_d).multiplyScalar(1 / 3);
  return out.subVectors(_d, _b).cross(_a.sub(_b)).normalize();
}
function brushTris(M, obj, centerLocal, rLocal, camLocal) {
  const out = [], sph = new THREE.Sphere(centerLocal, rLocal);
  M.geo.boundsTree.shapecast({
    intersectsBounds: box => sph.intersectsBox(box),
    intersectsTriangle: (tri, ti) => {
      if (!tri.intersectsSphere(sph)) return false;
      if (S.front && camLocal) { triNormal(M, ti, _n); if (_n.dot(_v.subVectors(camLocal, _c)) <= 0) return false; }
      out.push(ti); return false;
    }
  });
  return out;
}
function localScale(obj) { return obj.matrixWorld.getMaxScaleOnAxis() || 1; }
const ray = new THREE.Raycaster(); ray.firstHitOnly = true;
const ndc = new THREE.Vector2();
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const objs = []; for (const M of S.meshes) if (M.subtype === 'normal_part' || !M.subtype) objs.push(...M.objs);
  const h = ray.intersectObjects(objs, false);
  return h[0] || null;
}
function dab(hit, prev) {
  const obj = hit.object, M = obj.userData.M, inv = obj.matrixWorld.clone().invert();
  const cl = hit.point.clone().applyMatrix4(inv), sc = localScale(obj), rl = S.brush / 2 / sc;
  const camL = camera.position.clone().applyMatrix4(inv);
  let tris = [];
  if (prev && prev.M === M) {
    const d = prev.p.distanceTo(cl), steps = Math.min(40, Math.ceil(d / (rl * 0.5)));
    for (let s = 1; s <= steps; s++) tris.push(...brushTris(M, obj, prev.p.clone().lerp(cl, s / steps), rl, camL));
  } else tris = brushTris(M, obj, cl, rl, camL);
  if (!tris.length && hit.faceIndex != null) tris = [hit.faceIndex];
  paintTris(M, tris, S.slot);
  return { M, p: cl };
}
function ensureAdj(M) { if (!M.adj) M.adj = triAdjacency(M.idx, M.pos.length / 3); return M.adj; }
function fillAt(hit) {
  const M = hit.object.userData.M, seed = hit.faceIndex; if (seed == null) return;
  if (M.idx.length / 3 > 300000) { busy(1, '이웃 면 계산 중…', 0.5); }
  const adj = ensureAdj(M); busy(0);
  const nt = M.idx.length / 3, seen = new Uint8Array(nt), q = [seed], out = []; seen[seed] = 1;
  const cos = Math.cos(THREE.MathUtils.degToRad(S.angle)), n1 = new THREE.Vector3(), n2 = new THREE.Vector3(), base = M.paint[seed];
  while (q.length) {
    const t = q.pop(); out.push(t);
    if (S.fillMode === 'angle') triNormal(M, t, n1);
    for (let e = 0; e < 3; e++) {
      const u = adj[t * 3 + e]; if (u < 0 || seen[u]) continue;
      if (S.fillMode === 'angle') { triNormal(M, u, n2); if (n1.dot(n2) < cos) continue; }
      else if (M.paint[u] !== base) continue;
      seen[u] = 1; q.push(u);
    }
  }
  beginStroke(M); paintTris(M, out, S.slot); endStroke('채우기');
  toast(out.length.toLocaleString() + '개 면을 칠했어요', 1400);
}

// ---------------- 조각 붓 ----------------
function ensureVT(M) { if (!M.vt) M.vt = vertTris(M.idx, M.pos.length / 3); return M.vt; }
const sculpt = { on: false, M: null, old: new Map(), tris: new Set(), last: null };
// 이번 프레임에 지나온 거리를 붓 반경의 절반씩 나눠 몇 번 조각할지 (한 프레임에 최대 48번)
const sculptSteps = (dist, r) => Math.min(48, Math.max(1, Math.ceil(dist / (r * 0.5)))); // SCULPTSTEPS
function sculptDab(hit) {
  const obj = hit.object, M = obj.userData.M, inv = obj.matrixWorld.clone().invert();
  const cl = hit.point.clone().applyMatrix4(inv), sc = localScale(obj), r = S.sc / 2 / sc;
  if (sculpt.last && sculpt.last.distanceTo(cl) < r * 0.2) return;
  const prev = sculpt.last; sculpt.last = cl.clone();
  const camL = camera.position.clone().applyMatrix4(inv);
  // 프레임당 한 번만 레이캐스트하므로, 앞 점에서 이 점까지 붓 반경의 절반 간격으로 이어 조각해 자국이 끊기지 않게 한다
  const n = prev ? sculptSteps(prev.distanceTo(cl), r) : 1;
  for (let i = 1; i <= n; i++) sculptAt(M, obj, prev ? prev.clone().lerp(cl, i / n) : cl, r, camL);
}
function sculptAt(M, obj, cl, r, camL) {
  const tris = brushTris(M, obj, cl, r, camL); if (!tris.length) return;
  const vt = ensureVT(M), P = M.pos, I = M.idx, verts = new Set();
  for (const t of tris) for (let k = 0; k < 3; k++) verts.add(I[t * 3 + k]);
  const vn = new THREE.Vector3(), avgN = new THREE.Vector3(), moves = [];
  // 평균 법선(붓 영역)
  for (const t of tris) avgN.add(triNormal(M, t, _n));
  avgN.normalize();
  const amt = S.scs * r * 0.12 * (S.scMode === 'down' ? -1 : 1);
  for (const v of verts) {
    _v.fromArray(P, v * 3); const d = _v.distanceTo(cl); if (d > r) continue;
    const f = Math.pow(1 - d / r, 2) * (3 - 2 * (1 - d / r)) ; // 부드러운 감쇠
    if (!sculpt.old.has(v)) sculpt.old.set(v, [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
    if (S.scMode === 'smooth') {
      const nb = new Set(); for (let j = vt.off[v]; j < vt.off[v + 1]; j++) { const t = vt.list[j]; for (let k = 0; k < 3; k++) nb.add(I[t * 3 + k]); }
      nb.delete(v); if (!nb.size) continue;
      _c.set(0, 0, 0); for (const u of nb) _c.add(_a.fromArray(P, u * 3)); _c.multiplyScalar(1 / nb.size);
      moves.push([v, _v.clone().lerp(_c, Math.min(1, f * S.scs * 1.2))]);
    } else {
      vn.set(0, 0, 0); for (let j = vt.off[v]; j < vt.off[v + 1]; j++) vn.add(triNormal(M, vt.list[j], _n));
      vn.normalize().lerp(avgN, 0.5).normalize();
      moves.push([v, _v.clone().addScaledVector(vn, amt * f)]);
    }
  }
  const touched = new Set();
  if (!moves.length && !sculpt.warned) { sculpt.warned = true; toast('이 부분은 삼각형이 커서 조각이 안 돼요. 색칠 탭의 ‘면 쪼개기’를 먼저 해 주세요.', 4000); }
  for (const [v, p] of moves) { P[v * 3] = p.x; P[v * 3 + 1] = p.y; P[v * 3 + 2] = p.z; for (let j = vt.off[v]; j < vt.off[v + 1]; j++) touched.add(vt.list[j]); }
  for (const t of touched) sculpt.tris.add(t);
  refreshPositions(M, touched); M.dirty = true;
}
function endSculpt() {
  if (!sculpt.on) return; sculpt.on = false; const M = sculpt.M; sculpt.last = null;
  if (!sculpt.old.size) return;
  const verts = Uint32Array.from(sculpt.old.keys()), old = new Float32Array(verts.length * 3), nw = new Float32Array(verts.length * 3);
  let j = 0; for (const [v, o] of sculpt.old) { old.set(o, j * 3); nw[j * 3] = M.pos[v * 3]; nw[j * 3 + 1] = M.pos[v * 3 + 1]; nw[j * 3 + 2] = M.pos[v * 3 + 2]; j++; }
  M.geo.boundsTree.refit(); M.geo.computeBoundingBox(); M.geo.computeBoundingSphere();
  pushUndo({ type: 'verts', M, verts, old, nw, tris: Array.from(sculpt.tris), label: '조각' });
  if (S.sel === M) select(M);
}

// ---------------- 포인터 ----------------
const pointers = new Map();
let downAt = null, active = null, prevDab = null, strokeT0 = 0;
function isToolPointer(e) {
  if (S.tool === 'view') return false;
  if (e.pointerType === 'mouse') return e.button === 0;
  if (e.pointerType === 'pen') return true;
  return !S.penOnly; // 손가락
}
// ---------------- 포인터 레이캐스트 스로틀 ----------------
// S펜·애플펜슬은 pointermove 를 초당 120번 넘게 보낸다. 그때마다 pick()(BVH 레이캐스트)을 돌리면
// 한 프레임에 교차 검사가 여러 번 겹쳐 획이 끊기고 발열도 커진다. 마지막 이벤트만 남겨 두고
// requestAnimationFrame 콜백에서 프레임당 한 번만 레이캐스트한다. 중간 좌표는 버리지 않고
// dab()·sculptDab() 이 앞 점에서 이 점까지 이어 칠하므로 자국이 빠지지 않는다.
// pointerdown·pointerup 에서는 밀린 좌표를 먼저 비워 획의 시작점과 끝점이 빠지지 않게 한다.
/*PTTHROTTLE-BEGIN*/
const ptThrottle = { ev: null, queued: false, token: 0 };
const nextFrame = fn => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));
function queuePointer(ev) {
  ptThrottle.ev = ev;
  if (ptThrottle.queued) return;
  ptThrottle.queued = true;
  const t = ++ptThrottle.token;
  nextFrame(() => flushPointer(t));
}
function flushPointer(t) {
  if (t !== ptThrottle.token) return; // 그사이 즉시 처리됐으면 버린다
  ptThrottle.queued = false;
  const ev = ptThrottle.ev; ptThrottle.ev = null;
  if (ev) onPointerMove(ev);
}
function flushPointerNow() {
  if (!ptThrottle.queued && !ptThrottle.ev) return false;
  ptThrottle.token++; // 대기 중인 rAF 는 무효
  ptThrottle.queued = false;
  const ev = ptThrottle.ev; ptThrottle.ev = null;
  if (!ev) return false;
  onPointerMove(ev);
  return true;
}
/*PTTHROTTLE-END*/

view.addEventListener('pointerdown', e => {
  flushPointerNow(); // 밀린 좌표를 먼저 칠해 획 시작점이 빠지지 않게
  if (!S.meshes.length || e.target !== renderer.domElement && !e.target.closest('canvas')) return;
  pointers.set(e.pointerId, e.pointerType);
  if (e.pointerType === 'pen' && !S.penOnly && !S._penSeen) { S._penSeen = true; S.penOnly = true; $('cPen').checked = true; applyControlMode(); savePrefs(); toast((IOS ? '애플펜슬' : 'S펜') + '을 감지했어요. 이제 펜으로 칠하고 손가락으로 돌려 보세요.', 3500); }
  downAt = { x: e.clientX, y: e.clientY, t: performance.now(), tool: false };
  if (pointers.size > 1) {
    // 두 번째 손가락: 칠하던 것을 멈추고, 방금 시작한 짧은 칠은 취소 (확대·회전 제스처)
    if (active != null) { const quick = performance.now() - strokeT0 < 350; endStroke(); endSculpt(); active = null; prevDab = null; if (quick && S.undo.length) { const u = S.undo.pop(); applyU(u, true); updateUndo(); } }
    return;
  }
  if (!isToolPointer(e)) return;
  downAt.tool = true; strokeT0 = performance.now();
  const h = pick(e); if (!h) return;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (er) {}
  active = e.pointerId;
  if (S.tool === 'brush') { beginStroke(h.object.userData.M); prevDab = dab(h, null); }
  else if (S.tool === 'fill') { fillAt(h); active = null; }
  else if (S.tool === 'pick') {
    const M = h.object.userData.M, st = M.paint[h.faceIndex] || M.ext || 1;
    S.slot = st; renderSlots(); updateCur(); active = null;
    const p = S.pal[st - 1]; toast('스포이드: ' + st + '번 색' + (p ? ' (' + (colorName(p.hex, p.line) || p.hex) + ')' : '') + '을 골랐어요. 붓으로 바꿨어요', 2200);
    setTool(S.prevTool && S.prevTool !== 'pick' ? S.prevTool : 'brush');
  }
  else if (S.tool === 'sculpt') { sculpt.on = true; sculpt.M = h.object.userData.M; sculpt.old = new Map(); sculpt.tris = new Set(); sculptDab(h); }
}, true);
function onPointerMove(e) {
  if (!S.meshes.length || S.tool === 'view') { ring.visible = false; return; }
  if (pointers.size > 1) return;
  const h = pick(e);
  if (h) {
    const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 0, 1);
    ring.position.copy(h.point).addScaledVector(n, 0.05); ring.lookAt(h.point.clone().add(n));
    const rr = (S.tool === 'sculpt' ? S.sc : S.brush) / 2; ring.scale.setScalar(S.tool === 'fill' || S.tool === 'pick' ? 1.2 : rr);
    ring.visible = true;
  } else ring.visible = false;
  need = true;
  if (active !== e.pointerId || !h) return;
  if (S.tool === 'brush') prevDab = dab(h, prevDab);
  else if (S.tool === 'sculpt') sculptDab(h);
}
view.addEventListener('pointermove', queuePointer, true);
function up(e) {
  flushPointerNow(); // 손을 떼기 전 마지막 좌표까지 칠한다
  pointers.delete(e.pointerId);
  if (active === e.pointerId) { endStroke(); endSculpt(); active = null; prevDab = null; }
  // 회전 모드에서 짧게 누르면 선택
  if (downAt && !downAt.tool && S.tool === 'view' && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 6 && performance.now() - downAt.t < 400 && S.meshes.length) {
    const h = pick(e); if (h) { if (curTab === 'carve' && !$('panel').hidden) placeAt(h); else select(h.object.userData.M); }
  }
  downAt = null;
}
view.addEventListener('pointerup', up, true);
view.addEventListener('pointercancel', up, true);
view.addEventListener('pointerleave', () => { ring.visible = false; need = true; });

// ---------------- 높이·전체·세분화 ----------------
$('bHeight').onclick = () => {
  const M = S.sel; if (!M) return toast('먼저 객체를 선택하세요');
  const z0 = parseFloat($('hz0').value), z1 = parseFloat($('hz1').value); if (isNaN(z0) || isNaN(z1)) return;
  const lo = Math.min(z0, z1), hi = Math.max(z0, z1), T = M.inst[0].T, p = M.pos, I = M.idx, out = [];
  for (let t = 0; t < I.length / 3; t++) {
    let z = 0; for (let k = 0; k < 3; k++) { const v = I[t * 3 + k]; z += T[2] * p[v * 3] + T[6] * p[v * 3 + 1] + T[10] * p[v * 3 + 2] + T[14]; }
    z /= 3; if (z >= lo && z <= hi) out.push(t);
  }
  beginStroke(M); paintTris(M, out, S.slot); endStroke('높이 칠하기');
  toast(out.length ? `${lo}~${hi}mm 구간 ${out.length.toLocaleString()}개 면을 칠했어요` : '그 높이에 면이 없어요', 2000);
};
$('bAll').onclick = () => { const M = S.sel; if (!M) return toast('먼저 객체를 선택하세요'); const all = []; for (let t = 0; t < M.idx.length / 3; t++) all.push(t); beginStroke(M); paintTris(M, all, S.slot); endStroke('전체 칠하기'); };

function geomCommit(M, r, label, keepTopology) {
  // before.raw 는 이 줄 다음부터 쓰이지 않는 지도라 그대로 참조만 둔다(통째 복사하지 않음).
  // after.raw 는 커밋 뒤 칠하기가 같은 지도를 고칠 수 있어 복사해 둔다.
  const before = { pos: M.pos, idx: M.idx, paint: M.paint, raw: M.raw };
  M.pos = r.pos; M.idx = r.idx; M.paint = r.paint; M.raw = r.raw || new Map(); M.dirty = true;
  if ($('cGround').checked && r.ground !== false) groundMesh(M);
  buildGeo(M, keepTopology);
  pushUndo({ type: 'geom', M, before, after: { pos: M.pos, idx: M.idx, paint: M.paint, raw: new Map(M.raw) }, label, keep: !!keepTopology });
  select(M); if (!$('p-shape').hidden) updateCutPlane();
}
// 원래 삼각형 칠 정보(분할 문자열)는 가장 넓은 색으로 바꿔 둠
const flatPaint = M => M.paint;
$('bSub').onclick = async () => {
  const M = S.sel; if (!M) return toast('먼저 객체를 선택하세요');
  const sc = new THREE.Matrix4().fromArray(M.inst[0].T).getMaxScaleOnAxis() || 1;
  busy(1, '면 쪼개는 중…', 0.4); await frame();
  const before = M.idx.length / 3;
  const r = subdivide(M, S.sub / sc, 3000000);
  busy(0);
  const after = r.idx.length / 3;
  if (after === before) return toast('이미 충분히 잘게 나뉘어 있어요');
  r.ground = false;
  geomCommit(M, r, '면 쪼개기');
  toast(`삼각형 ${before.toLocaleString()} → ${after.toLocaleString()}개` + (after >= 3000000 ? ' (최대치에서 멈춤)' : ''), 2600);
};

// ---------------- 변형 ----------------
function lin3(T) { return new THREE.Matrix3().set(T[0], T[4], T[8], T[1], T[5], T[9], T[2], T[6], T[10]); }
function applyWorldLinear(M, A, label) {
  const T = M.inst[0].T, L = lin3(T), Li = L.clone().invert(), Bm = Li.clone().multiply(A).multiply(L);
  const p = M.pos, c = [0, 0, 0], mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]); }
  for (let k = 0; k < 3; k++) c[k] = (mn[k] + mx[k]) / 2;
  const e = Bm.elements, np = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - c[0], y = p[i + 1] - c[1], z = p[i + 2] - c[2];
    np[i] = e[0] * x + e[3] * y + e[6] * z + c[0]; np[i + 1] = e[1] * x + e[4] * y + e[7] * z + c[1]; np[i + 2] = e[2] * x + e[5] * y + e[8] * z + c[2];
  }
  let idx = M.idx;
  if (A.determinant() < 0) { idx = M.idx.slice(); for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; } }
  geomCommit(M, { pos: np, idx, paint: M.paint.slice(), raw: new Map(M.raw) }, label, true);   // 삼각형 순서 그대로 → 버퍼·BVH 재사용
}
function groundMesh(M) {
  const T = M.inst[0].T, p = M.pos; let mz = Infinity;
  for (let i = 0; i < p.length; i += 3) { const z = T[2] * p[i] + T[6] * p[i + 1] + T[10] * p[i + 2] + T[14]; if (z < mz) mz = z; }
  if (Math.abs(mz) < 1e-5) return;
  const d = new THREE.Vector3(0, 0, -mz).applyMatrix3(lin3(T).invert());
  const np = new Float32Array(p.length); for (let i = 0; i < p.length; i += 3) { np[i] = p[i] + d.x; np[i + 1] = p[i + 1] + d.y; np[i + 2] = p[i + 2] + d.z; }
  M.pos = np;
}
function renderShape() {
  const M = S.sel; $('shapeNeed').hidden = !!M; $('shapeBody').hidden = !M;
  if (!M) { cutPlane.visible = false; return; }
  $('selName').textContent = M.name || '객체';
  const s = M.box.size, dl = $('selInfo'); dl.innerHTML = '';
  const add = (a, b) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = a; dd.textContent = b; dl.append(dt, dd); };
  add('크기', `${s[0].toFixed(2)} × ${s[1].toFixed(2)} × ${s[2].toFixed(2)} mm`); add('삼각형', (M.idx.length / 3).toLocaleString() + '개'); add('기본 필라멘트', M.ext + '번');
  $('sx').value = s[0].toFixed(2); $('sy').value = s[1].toFixed(2); $('sz').value = s[2].toFixed(2); $('sp').value = 100;
  const sh = $('sharedHint'); sh.hidden = M.inst.length < 2; sh.textContent = `이 모양을 쓰는 복사본 ${M.inst.length}개가 함께 바뀌어요.`;
  setupCut();
}
['sx', 'sy', 'sz'].forEach((id, k) => $(id).addEventListener('input', () => {
  if (!S.sel || !$('cLock').checked) return; const v = parseFloat($(id).value); if (!(v > 0)) return;
  const f = v / S.sel.box.size[k]; ['sx', 'sy', 'sz'].forEach((j, kk) => { if (kk !== k) $(j).value = (S.sel.box.size[kk] * f).toFixed(2); }); $('sp').value = (f * 100).toFixed(1);
}));
$('sp').addEventListener('input', () => { if (!S.sel) return; const f = parseFloat($('sp').value) / 100; if (!(f > 0)) return; ['sx', 'sy', 'sz'].forEach((j, k) => $(j).value = (S.sel.box.size[k] * f).toFixed(2)); });
$('bScale').onclick = () => {
  const M = S.sel; if (!M) return;
  const f = ['sx', 'sy', 'sz'].map((id, k) => parseFloat($(id).value) / M.box.size[k]);
  if (f.some(x => !(x > 0) || !isFinite(x))) return toast('크기를 올바르게 넣어 주세요');
  if (f.every(x => Math.abs(x - 1) < 1e-6)) return toast('바뀐 크기가 없어요');
  applyWorldLinear(M, new THREE.Matrix3().set(f[0], 0, 0, 0, f[1], 0, 0, 0, f[2]), '크기 변경');
  toast('크기를 바꿨어요');
};
function rotM(ax, deg) { const m = new THREE.Matrix4(); const a = THREE.MathUtils.degToRad(deg); if (ax === 'x') m.makeRotationX(a); else if (ax === 'y') m.makeRotationY(a); else m.makeRotationZ(a); return new THREE.Matrix3().setFromMatrix4(m); }
document.querySelectorAll('[data-rot]').forEach(b => b.onclick = () => { if (!S.sel) return; const [ax, d] = b.dataset.rot.split(','); applyWorldLinear(S.sel, rotM(ax, +d), '회전'); });
$('bRot').onclick = () => { if (!S.sel) return; const d = parseFloat($('rDeg').value); if (!d) return; applyWorldLinear(S.sel, rotM($('rAx').value, d), '회전'); };
$('bMirror').onclick = () => { if (!S.sel) return; applyWorldLinear(S.sel, new THREE.Matrix3().set(-1, 0, 0, 0, 1, 0, 0, 0, 1), '좌우 반전'); };

// ---------------- 자르기 ----------------
let cutVal = 0;
function setupCut() {
  const M = S.sel; if (!M) return;
  const a = S.cutAxis, lo = M.box.mn[a], hi = M.box.mx[a], r = $('rCut');
  r.min = lo; r.max = hi; r.step = Math.max(0.01, (hi - lo) / 1000);
  if (!(cutVal > lo && cutVal < hi)) cutVal = a === 2 ? lo + (hi - lo) * 0.5 : (lo + hi) / 2;
  r.value = cutVal; $('nCut').value = cutVal.toFixed(2);
  const labels = [['왼쪽 남기기', '오른쪽 남기기'], ['앞쪽 남기기', '뒤쪽 남기기'], ['아래쪽 남기기', '위쪽 남기기']][a];
  $('segKeep').querySelectorAll('button').forEach((b, i) => b.textContent = labels[i]);
  updateCutPlane();
}
function updateCutPlane() {
  const M = S.sel; if (!M || $('p-shape').hidden) { cutPlane.visible = false; return; }
  const a = S.cutAxis, s = M.box.size, c = [0, 1, 2].map(k => (M.box.mn[k] + M.box.mx[k]) / 2);
  c[a] = cutVal; cutPlane.position.set(...c);
  cutPlane.rotation.set(0, 0, 0);
  if (a === 0) { cutPlane.rotation.y = Math.PI / 2; cutPlane.scale.set(s[2] * 1.3 + 4, s[1] * 1.3 + 4, 1); }
  else if (a === 1) { cutPlane.rotation.x = Math.PI / 2; cutPlane.scale.set(s[0] * 1.3 + 4, s[2] * 1.3 + 4, 1); }
  else cutPlane.scale.set(s[0] * 1.3 + 4, s[1] * 1.3 + 4, 1);
  cutPlane.visible = true; need = true;
}
$('rCut').addEventListener('input', e => { cutVal = parseFloat(e.target.value); $('nCut').value = cutVal.toFixed(2); updateCutPlane(); });
$('nCut').addEventListener('change', e => { const v = parseFloat(e.target.value); if (!isNaN(v)) { cutVal = v; const r = $('rCut'); if (v < +r.min) r.min = v; if (v > +r.max) r.max = v; r.value = v; updateCutPlane(); } });
function doCut(M, axis, val, keepLow, capState, label) {
  const T = M.inst[0].T, p = M.pos;
  // 세계 좌표 축 성분 = g·v + h
  let g = [T[axis], T[4 + axis], T[8 + axis]], h = T[12 + axis] - val;
  // 평면 위에 정확히 걸친 정점이 있으면 아주 조금 옮김 (얇은 조각 방지)
  for (let tries = 0; tries < 6; tries++) {
    let hit = false; for (let i = 0; i < p.length; i += 3) { if (Math.abs(g[0] * p[i] + g[1] * p[i + 1] + g[2] * p[i + 2] + h) < 1e-5) { hit = true; break; } }
    if (!hit) break; h -= 0.0013;
  }
  if (!keepLow) { g = g.map(x => -x); h = -h; }
  const r = cutMesh(M, g, h, capState, tess);
  if (!r.idx.length) return toast('남는 부분이 없어요. 위치나 남길 쪽을 확인하세요.', 3000);
  if (!r.cut) return toast('자를 위치가 객체를 지나지 않아요', 2500);
  geomCommit(M, r, label);
  const bad = badEdges(M.idx, M.pos.length / 3);
  toast(bad ? `잘랐어요. 단면이 ${bad}곳 덜 닫혔어요 — 원본 모양에 구멍이 있었을 수 있어요` : '잘랐어요. 잘린 면은 막혀 있어요', 3200);
}
$('bCut').onclick = () => { const M = S.sel; if (!M) return; doCut(M, S.cutAxis, cutVal, S.keep === 0, +$('capSlot').value, '자르기'); };
$('bFlat').onclick = () => { const M = S.sel; if (!M) return; const g = $('cGround').checked; $('cGround').checked = true; doCut(M, 2, M.box.mn[2] + 0.3, false, 0, '바닥 평평하게'); $('cGround').checked = g; };

// ---------------- 필라멘트 ----------------
let pickFor = 0, pickLine = 'custom', pickMat = 'PLA Basic';
function renderFil() {
  const el = $('flist'); el.innerHTML = '';
  $('filSrc').textContent = S.proj ? (S.proj.plain ? '프로젝트 설정 없음' : (S.proj.settings.printer_model || '') + ' 프로젝트') : '';
  S.pal.forEach((p, i) => {
    const r = document.createElement('div'); r.className = 'fr';
    const sw = document.createElement('button'); sw.className = 'sw'; sw.style.background = p.hex; sw.setAttribute('aria-label', (i + 1) + '번 색 바꾸기'); sw.onclick = () => openPick(i + 1, 'edit');
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = (i + 1) + '번 · ' + (colorName(p.hex) || p.hex);
    const sm = document.createElement('small'); sm.textContent = (p.id || p.type || 'PLA') + ' · ' + p.hex; nm.append(sm);
    const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = '색 바꾸기'; b.onclick = () => openPick(i + 1, 'edit');
    r.append(sw, nm, b); el.append(r);
  });
  $('bAddSlot').disabled = S.pal.length >= 16 || !S.proj;
}
// Bambu Lab 공식 필라멘트 (Bambu Studio 색상표·X2D 0.4 프로필에서 만든 자료)
const FIL = BD.fil.types, FILMAT = BD.fil.mats, FILBY = Object.fromEntries(FIL.map(t => [t.t, t]));
function colorName(hex, line) {
  hex = hex.toUpperCase();
  const pref = line && FILBY[line] ? [FILBY[line]] : [];
  for (const t of pref.concat(FIL)) for (const c of t.colors) if (c.h[0] === hex) return c.n + (t.t === 'PLA Basic' ? '' : ' · ' + t.t);
  return '';
}
const swatchBg = c => c.h.length < 2 ? c.h[0] : c.k === 'g' ? 'linear-gradient(135deg,' + c.h.join(',') + ')' : 'conic-gradient(' + c.h.map((h, i) => h + ' ' + (i * 100 / c.h.length) + '% ' + ((i + 1) * 100 / c.h.length) + '%').join(',') + ')';
function matInfo(t) {
  const i = t.info || {}, w = [];
  if (!t.p) return t.note || '';
  if (i.nozzle_temperature) w.push('노즐 ' + i.nozzle_temperature + '°C');
  if (i.hot_plate_temp) w.push('베드 ' + i.hot_plate_temp + '°C');
  if (+i.required_nozzle_HRC >= 40) w.push('경화강 노즐 필요');
  if (i.filament_is_support === '1') w.push('서포트 전용');
  if (/^TPU/.test(t.t) && t.t !== 'TPU for AMS') w.push('AMS 사용 불가 — 외부 스풀');
  return 'X2D 0.4 노즐 공식 설정 · ' + w.join(' · ');
}
(function fillMatSel() {
  const sel = $('matSel'), groups = {};
  FIL.forEach(t => { (groups[t.g] = groups[t.g] || []).push(t); });
  for (const g of ['PLA', 'PETG', 'ABS·ASA', 'TPU', '엔지니어링', '서포트']) {
    if (!groups[g]) continue;
    const og = document.createElement('optgroup'); og.label = g;
    groups[g].forEach(t => { const o = document.createElement('option'); o.value = t.t; o.textContent = t.t + ' (' + t.colors.length + '색)' + (t.p ? '' : ' · 프로필 없음'); og.append(o); });
    sel.append(og);
  }
  sel.value = pickMat;
  sel.onchange = () => { pickMat = sel.value; renderPick(); };
  $('colSearch').addEventListener('input', () => renderPick());
})();
// mode: 'use' = 고른 색으로 칠하기(없으면 슬롯 자동 추가), 'edit' = 그 칸 색 바꾸기
let pickMode = 'use';
function openPick(slot, mode) {
  pickMode = mode || 'use';
  if (pickMode === 'edit' && !slot) return toast('지우개 칸은 색을 바꿀 수 없어요. 색 칸을 먼저 고르세요');
  pickFor = slot || 0; showTab('paint'); $('pickCard').hidden = false;
  $('pickT').textContent = pickMode === 'edit' ? slot + '번 칸 색 바꾸기 (칠한 곳도 함께 바뀜)' : '칠할 색 고르기';
  $('bEditSlot').hidden = pickMode !== 'edit'; $('bHex').hidden = pickMode === 'edit';
  if (pickMode === 'edit') $('bEditSlot').textContent = slot + '번 칸을 이 색으로';
  const hex = slot ? S.pal[slot - 1].hex : (S.slot ? S.pal[S.slot - 1].hex : '#FF6A13'); $('cOld').style.background = hex; setPicked(hex, true); renderPick();
  setTimeout(() => $('pickCard').scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
}
function useColor(hex, line) {
  hex = hex.toUpperCase();
  const want = line && FILBY[line] ? FILBY[line].p : null;
  let i = S.pal.findIndex(p => p.hex === hex && (!want || p.line === line || p.id === want));
  if (i < 0) {
    if (S.pal.length >= 16) return toast('필라멘트 슬롯은 16개까지예요. 안 쓰는 칸의 색을 바꿔 주세요', 3500);
    const srcP = [...S.pal].reverse().find(p => /^PLA/i.test(p.type)) || S.pal[0] || {};
    const ft = line && FILBY[line] ? FILBY[line] : null;
    S.pal.push({ hex, type: ft ? (ft.info || {}).filament_type || 'PLA' : srcP.type || 'PLA', id: ft ? ft.p : srcP.id || '', line: line || null, added: true }); S.palChanged = true; linByte.clear();
    i = S.pal.length - 1; toast((i + 1) + '번 필라멘트로 추가했어요. 이제 칠하세요', 2400);
  } else toast((i + 1) + '번 필라멘트와 같은 색이에요. 그 칸으로 칠해요', 2200);
  bump(); S.slot = i + 1; renderSlots(); renderFil(); updateCur(); $('pickCard').hidden = true;
  if (S.tool !== 'brush' && S.tool !== 'fill') setTool('brush');
}
function choose(hex, line) { if (pickMode === 'edit') setSlotColor(pickFor, hex, line); else useColor(hex, line); }
let pickLineShow = () => {};
pickLineShow = seg('segLine', () => pickLine, v => { pickLine = v; renderPick(); });
pickLine = 'custom'; pickLineShow();
function renderPick() {
  const off = pickLine === 'official';
  $('custom').hidden = off; $('offi').hidden = !off; $('pick').hidden = !off;
  if (!off) { drawSV(); return; }
  const q = $('colSearch').value.trim(), el = $('pick'); el.innerHTML = '';
  const list = q ? FIL.flatMap(t => t.colors.filter(c => c.n.includes(q)).map(c => [t, c])) : FILBY[pickMat].colors.map(c => [FILBY[pickMat], c]);
  $('matInfo').textContent = q ? '모든 재질에서 ‘' + q + '’ ' + list.length + '개' : matInfo(FILBY[pickMat]);
  const curHex = pickFor ? S.pal[pickFor - 1].hex : null;
  for (const [t, c] of list) {
    const b = document.createElement('button'), i = document.createElement('i'); i.style.background = swatchBg(c);
    b.append(i, c.n + (q ? ' · ' + t.t : '')); b.title = t.t + ' · ' + c.n + ' ' + c.h.join(' ');
    if (curHex && c.h[0] === curHex) b.classList.add('cur');
    if (!t.p) b.style.opacity = '.55';
    b.onclick = () => { if (!t.p) toast(t.t + ': ' + (t.note || '프로필 없음') + ' — 색만 바뀌고 재질 설정은 그대로예요', 3500); choose(c.h[0], t.p ? t.t : null); };
    el.append(b);
  }
  if (!list.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = '찾는 색이 없어요'; el.append(p); }
}
// ---- 원하는 색 고르기 (채도·명도 판 + 색상 막대) ----
const HSV = { h: 0, s: 0, v: 1 }; let picked = '#FFFFFF', pickedLine = null;
const hsv2hex = (h, s, v) => { const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase(); };
function hex2hsv(hex) { const r = parseInt(hex.substr(1, 2), 16) / 255, g = parseInt(hex.substr(3, 2), 16) / 255, b = parseInt(hex.substr(5, 2), 16) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) { if (mx === r) h = 60 * (((g - b) / d) % 6); else if (mx === g) h = 60 * ((b - r) / d + 2); else h = 60 * ((r - g) / d + 4); } if (h < 0) h += 360; return { h, s: mx ? d / mx : 0, v: mx }; }
function drawSV() {
  const c = $('svC'), r = c.getBoundingClientRect(); if (!r.width) return;
  const W = Math.round(r.width), H = Math.round(r.height); if (c.width !== W) { c.width = W; c.height = H; }
  const x = c.getContext('2d');
  x.fillStyle = hsv2hex(HSV.h, 1, 1); x.fillRect(0, 0, W, H);
  let g = x.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const d = $('svDot'); d.style.left = (HSV.s * 100) + '%'; d.style.top = ((1 - HSV.v) * 100) + '%'; d.style.background = picked;
}
function setPicked(hex, fromOutside, line) {
  picked = hex.toUpperCase(); pickedLine = line || null;
  if (fromOutside) { const t = hex2hsv(picked); if (t.s > 0.001) HSV.h = t.h; HSV.s = t.s; HSV.v = t.v; $('hueR').value = HSV.h; }
  $('cNew').style.background = picked; if (document.activeElement !== $('hexIn')) $('hexIn').value = picked;
  drawSV(); renderNear();
}
function svPointer(e) {
  const r = $('svC').getBoundingClientRect();
  HSV.s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); HSV.v = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
  setPicked(hsv2hex(HSV.h, HSV.s, HSV.v));
}
$('svC').addEventListener('pointerdown', e => { $('svC').setPointerCapture(e.pointerId); svPointer(e); });
$('svC').addEventListener('pointermove', e => { if (e.buttons || e.pressure > 0) svPointer(e); });
$('hueR').addEventListener('input', e => { HSV.h = +e.target.value; setPicked(hsv2hex(HSV.h, HSV.s, HSV.v)); });
$('hexIn').addEventListener('input', e => { let v = e.target.value.trim(); if (!v.startsWith('#')) v = '#' + v; if (/^#[0-9a-f]{6}$/i.test(v)) setPicked(v, true); });
new ResizeObserver(() => { if (!$('pickCard').hidden && pickLine === 'custom') drawSV(); }).observe($('svC'));
// Lab 색차로 가장 비슷한 Bambu 색 3개
function lab(hex) {
  const f = c => { c /= 255; return c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92; };
  const r = f(parseInt(hex.substr(1, 2), 16)), g = f(parseInt(hex.substr(3, 2), 16)), b = f(parseInt(hex.substr(5, 2), 16));
  const X = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, Y = r * 0.2126 + g * 0.7152 + b * 0.0722, Z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const t = v => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))];
}
function renderNear() {
  const L = lab(picked), list = [];
  for (const t of FIL) { if (!t.p) continue; for (const c of t.colors) { if (c.h.length > 1) continue; const q = lab(c.h[0]); list.push({ c, t, d: Math.hypot(L[0] - q[0], L[1] - q[1], L[2] - q[2]) + (/^PLA (Basic|Matte)$/.test(t.t) ? 0 : 1.5) }); } }
  list.sort((a, b) => a.d - b.d);
  const el = $('near'); el.innerHTML = '';
  list.slice(0, 3).forEach(o => {
    const b = document.createElement('button'), i = document.createElement('i'), tx = document.createElement('span');
    i.style.background = o.c.h[0]; tx.textContent = o.c.n + ' · ' + o.t.t + (o.d < 2.5 ? ' · 거의 같음' : '');
    b.append(i, tx); b.onclick = () => choose(o.c.h[0], o.t.t); el.append(b);
  });
}
$('bHex').onclick = () => useColor(picked, pickedLine);
$('bEditSlot').onclick = () => setSlotColor(pickFor, picked, pickedLine);
$('bPickX').onclick = () => { $('pickCard').hidden = true; };
$('bSlotColor').onclick = () => openPick(S.slot, 'edit');
$('bSlotAdd').onclick = () => openPick(0, 'use');
function setSlotColor(slot, hex, line) {
  if (!slot) return;
  bump(); S.pal[slot - 1].hex = hex.toUpperCase(); S.pal[slot - 1].line = line || null; if (line && FILBY[line]) { S.pal[slot - 1].type = (FILBY[line].info || {}).filament_type || S.pal[slot - 1].type; S.pal[slot - 1].id = FILBY[line].p || S.pal[slot - 1].id; } $('cOld').style.background = S.pal[slot - 1].hex; S.palChanged = true; linByte.clear();
  for (const M of S.meshes) recolor(M);
  renderSlots(); renderFil(); renderInfo(); $('pickCard').hidden = true; toast(slot + '번 칸 색을 바꿨어요', 1600);
}
$('bAddSlot').onclick = () => openPick(0, 'use');

// ---------------- 정보 ----------------
function renderInfo() {
  if (!S.proj) return;
  const fi = $('fileInfo'); fi.innerHTML = '';
  const add = (a, b) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = a; dd.textContent = b; fi.append(dt, dd); };
  let tris = 0; for (const M of S.meshes) tris += M.idx.length / 3;
  add('파일', S.proj.name); add('종류', S.proj.plain ? '일반 3MF' : 'Bambu Studio 프로젝트'); if (S.proj.settings) add('프린터', S.proj.settings.printer_model || '-');
  add('객체', S.meshes.length + '개'); add('삼각형', tris.toLocaleString() + '개'); add('수정됨', S.meshes.some(M => M.dirty) || S.palChanged ? '예 (저장 필요)' : '아니요');
  const ol = $('olist'); ol.innerHTML = '';
  S.meshes.forEach(M => { const b = document.createElement('button'); b.className = S.sel === M ? 'on' : ''; const s1 = document.createElement('span'); s1.textContent = (M.name || '객체') + (M.subtype && M.subtype !== 'normal_part' ? ' (보조 파트)' : ''); const s2 = document.createElement('small'); s2.textContent = (M.idx.length / 3).toLocaleString() + '면' + (M.inst.length > 1 ? ' ×' + M.inst.length : ''); b.append(s1, s2); b.onclick = () => select(M); ol.append(b); });
  const st = $('stat'); st.innerHTML = ''; const cnt = new Map();
  for (const M of S.meshes) for (let t = 0; t < M.paint.length; t++) { const s = M.paint[t] || M.ext; cnt.set(s, (cnt.get(s) || 0) + 1); }
  [...cnt].sort((a, b) => a[0] - b[0]).forEach(([s, n]) => { const sp = document.createElement('span'), i = document.createElement('i'); i.style.background = S.pal[s - 1]?.hex || '#999'; sp.append(i, s + '번 ' + (n / Math.max(1, tris) * 100).toFixed(1) + '%'); st.append(sp); });
  const M = S.sel;
  if (M) {
    const sc = new THREE.Matrix4().fromArray(M.inst[0].T).getMaxScaleOnAxis() || 1; let mx = 0; const p = M.pos, I = M.idx, step = Math.max(1, Math.floor(I.length / 3 / 50000));
    for (let t = 0; t < I.length / 3; t += step) for (let e = 0; e < 3; e++) { const a = I[t * 3 + e], b = I[t * 3 + (e + 1) % 3]; const d = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]); if (d > mx) mx = d; }
    $('subHint').textContent = `지금 가장 긴 변 약 ${(mx * sc).toFixed(1)}mm · 삼각형 ${(I.length / 3).toLocaleString()}개. 이 길이보다 긴 변을 반씩 나눠 붓 경계를 매끈하게 합니다. 모양은 그대로예요.`;
    $('hzHint').textContent = `선택한 객체(높이 0 ~ ${M.box.mx[2].toFixed(1)}mm)에 적용돼요.`;
  }
}

// ---------------- 저장 ----------------
let DL = null;
try { if (window.claude && window.claude.use) window.claude.use('downloads').then(d => { DL = d; }).catch(() => {}); } catch (e) {}

let building = null;
async function buildBlob(quiet) {
  while (building) { try { await building; } catch (e) {} }
  let release; building = new Promise(r => release = r);
  const busy = quiet ? (() => {}) : window.__busy;
  try { return await buildBlobInner(quiet, busy); } finally { building = null; release(); }
}
async function buildBlobInner(quiet, busy) {
  if (stroke.on) endStroke(); if (sculpt.on) endSculpt();
  const P = S.proj, zip = P.zip;
  try {
    busy(1, '3MF 만드는 중…', 0.05); await frame();
    // 1) 바뀐 메쉬가 있는 모델 파일 다시 쓰기
    const byFile = new Map();
    for (const M of S.meshes) if (M.dirty) { if (!byFile.has(M.path)) byFile.set(M.path, []); byFile.get(M.path).push(M); }
    let fi = 0;
    for (const [path, ms] of byFile) {
      busy(1, '모델 쓰는 중… (' + (++fi) + '/' + byFile.size + ')', 0.1 + 0.4 * fi / byFile.size); await frame();
      const F = P.files[path], b = F.bytes; ms.sort((a, c) => a.obj.meshStart - c.obj.meshStart);
      const parts = []; let at = 0;
      for (const M of ms) {
        let ls = M.obj.meshStart; while (ls > 0 && b[ls - 1] !== 10) ls--;
        const ind = new TextDecoder().decode(b.subarray(ls, M.obj.meshStart)).replace(/\S/g, '') + ' ';
        parts.push(b.subarray(at, M.obj.meshStart), ...meshXml(M, ind)); at = M.obj.meshEnd;
      }
      parts.push(b.subarray(at));
      zip.file(path, concat(parts));
    }
    // 1-2) 합쳐서 없어진 객체 빼기 (빌드 목록·객체 설정·플레이트)
    const removed = P.removed && P.removed.size ? [...P.removed] : [];
    if (removed.length) {
      const rf = zip.file(P.rootPath); let rt = await rf.async('string');
      for (const id of removed) rt = rt.replace(new RegExp('[ \\t]*<item\\b[^>]*\\bobjectid="' + id + '"[^>]*/>\\r?\\n?', 'g'), '');
      zip.file(P.rootPath, rt);
    }
    // 2) model_settings 의 면 수 갱신
    if (P.msText) {
      let t = P.msText;
      const touched = new Set();
      for (const M of S.meshes) for (const r of M.refs) touched.add(r.rootId);
      t = t.replace(/<object id="(\d+)">([\s\S]*?)<\/object>/g, (all, rid, body) => {
        if (!touched.has(rid)) return all;
        let sum = 0;
        body = body.replace(/<part id="(\d+)"([\s\S]*?)<\/part>/g, (pa, pid, pb) => {
          const M = S.meshes.find(m => m.refs.some(r => r.rootId === rid && r.part === pid));
          if (!M) { const fc = pb.match(/face_count="(\d+)"/); if (fc) sum += +fc[1]; return pa; }
          const n = M.idx.length / 3; sum += n;
          return '<part id="' + pid + '"' + pb.replace(/face_count="\d+"/, 'face_count="' + n + '"') + '</part>';
        });
        body = body.replace(/(<metadata face_count=")\d+(")/, '$1' + sum + '$2');
        return '<object id="' + rid + '">' + body + '</object>';
      });
      for (const id of removed) {
        t = t.replace(new RegExp('[ \\t]*<object id="' + id + '">[\\s\\S]*?</object>\\r?\\n?'), '');
        t = t.replace(new RegExp('[ \\t]*<model_instance>(?:(?!</model_instance>)[\\s\\S])*?key="object_id" value="' + id + '"[\\s\\S]*?</model_instance>\\r?\\n?', 'g'), '');
        t = t.replace(new RegExp('[ \\t]*<assemble_item object_id="' + id + '"[^>]*/>\\r?\\n?', 'g'), '');
      }
      zip.file('Metadata/model_settings.config', t);
    }
    // 3) 필라멘트 색·슬롯 — 새로 추가했지만 한 번도 칠하지 않은 마지막 칸들은 빼고 저장
    const used = new Set(); for (const M of S.meshes) { used.add(M.ext); for (let t = 0; t < M.paint.length; t++) used.add(M.paint[t]); }
    while (S.pal.length > 1 && S.pal[S.pal.length - 1].added && !used.has(S.pal.length)) S.pal.pop();
    renderSlots(); renderFil();
    if (P.settings && (S.palChanged || S.pal.length > P.settings.filament_colour.length)) {
      const c = JSON.parse(JSON.stringify(P.settings));
      const oldHex = c.filament_colour.map(h => ('#' + h.replace('#', '').slice(0, 6)).toUpperCase());
      const n0 = c.filament_colour.length;
      let src = 1; (c.filament_type || []).forEach((t, i) => { if (i < n0 && /^PLA/i.test(t)) src = i + 1; });
      extendSlots(c, S.pal.length, src, BD.filkeys);
      // 공식 필라멘트를 고른 칸: 실제 Bambu Studio 가 내보낸 PLA Basic 값 위에 그 재질의 X2D 0.4 공식 프로필 차이만 덮어씀
      const n = S.pal.length;
      const put = (k, v, i) => {
        if (k === 'filament_extruder_variant' || k === 'filament_self_index' || !Array.isArray(c[k]) || c[k].length % n) return;
        const per = c[k].length / n;
        if (per === v.length) for (let j = 0; j < per; j++) c[k][i * per + j] = v[j];
        else if (v.length === 1) for (let j = 0; j < per; j++) c[k][i * per + j] = v[0];
        else if (per === 1) c[k][i] = v[0];
      };
      S.pal.forEach((p, i) => {
        if (!p.line || !FILMAT[p.line]) return;
        const baseM = BD.materials.Basic; for (const k of Object.keys(baseM)) put(k, baseM[k], i);
        const m = FILMAT[p.line]; for (const k of Object.keys(m)) put(k, m[k], i);
      });      const alpha = h => h.replace('#', '').length > 6;
      c.filament_colour = S.pal.map((p, i) => p.hex + (alpha(P.settings.filament_colour[0] || '') ? 'FF' : ''));
      if (Array.isArray(c.filament_multi_colour) && c.filament_multi_colour.length === S.pal.length) c.filament_multi_colour = c.filament_colour.slice();
      rebuildFlush(c, oldHex, BP.flush);
      zip.file('Metadata/project_settings.config', JSON.stringify(c, null, 4));
    }
    // 4) 오래된 슬라이스 결과 제거
    Object.keys(zip.files).forEach(k => { if (/^Metadata\/plate_\d+\.gcode(\.md5)?$/i.test(k)) zip.remove(k); });
    busy(1, '압축하는 중…', 0.55); await frame();
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } }, m => { if (!quiet) $('busyB').style.width = (55 + m.percent * 0.43).toFixed(0) + '%'; });
    busy(0);
    return blob;
  } catch (e) { busy(0); throw e; }
}
const baseName = () => ((S.proj && S.proj.name) || 'model').replace(/\.3mf$/i, '').replace(/[^\p{L}\p{N} ._-]+/gu, '_').trim() || 'model';
async function save() {
  if (!S.proj) return;
  try { const blob = await buildBlob(); const r = await deliver(blob, baseName() + '_수정.3mf'); if (r === true) setTimeout(askDeleteAuto, 900); }
  catch (e) { console.error(e); busy(0); toast('저장 실패: ' + (e.message || e), 5000); }
}
const APP = window.Android || null;
// 범용 확인 창 (제목, 내용, 아니오, 예) → true/false
async function askBox(title, msg, no, yes) {
  $('askT').textContent = title; $('askMsg').textContent = msg; $('askNo').textContent = no; $('askYes').textContent = yes;
  $('askModal').hidden = false;
  const ans = await new Promise(res => { $('askYes').onclick = () => res(true); $('askNo').onclick = $('askX').onclick = () => res(false); });
  $('askModal').hidden = true; return ans;
}
// 아이패드·아이폰: 공유 창(→ ‘파일에 저장’, AirDrop, Bambu Handy 등)으로 넘김. 공유는 터치 직후에만 열려서 버튼을 한 번 더 누르게 함
async function deliverIOS(blob, name) {
  const file = new File([blob], name, { type: 'application/octet-stream' });
  const canShare = navigator.canShare && navigator.canShare({ files: [file] });
  const mb = (blob.size / 1048576).toFixed(1);
  if (!await askBox('저장 준비 완료', '‘' + name + '’ (' + mb + 'MB) — ' + (canShare ? '다음 창에서 ‘파일에 저장’을 누르면 파일 앱(iCloud Drive·나의 iPad)에 저장돼요. AirDrop으로 PC에 보내도 돼요.' : '다운로드로 저장해요. 저장된 파일은 파일 앱 → 다운로드에 있어요.'), '취소', canShare ? '파일에 저장 · 공유' : '내려받기')) return false;
  if (canShare) {
    try { await navigator.share({ files: [file], title: name }); toast('저장했어요', 2000); return true; }
    catch (e) { if (e && e.name === 'AbortError') { toast('저장을 취소했어요', 1800); return false; } }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 120000);
  toast('내려받았어요 (파일 앱 → 다운로드)', 2600); return true;
}
async function deliver(blob, name) {
  if (APP) {
    busy(1, '파일 넘기는 중…', 0); await frame();
    APP.saveBegin(name);
    const CH = 3 * 1024 * 1024;
    for (let o = 0; o < blob.size; o += CH) {
      const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob.slice(o, o + CH)); });
      APP.saveChunk(b64); $('busyB').style.width = (Math.min(1, (o + CH) / blob.size) * 100).toFixed(0) + '%';
    }
    busy(0); APP.saveEnd(); return 'app';
  }
  if (DL) {
    try { await DL.save({ filename: name, data: blob }); toast('저장했어요', 2000); return true; }
    catch (e) {
      if (e && e.code === 'rejected_extension') {
        try { await DL.save({ filename: name + '.zip', data: blob }); toast('저장했어요. 이 화면에서는 .3mf 저장이 막혀 있어 끝의 .zip 을 지우고 쓰세요.', 6000); return true; } catch (e2) { if (e2 && e2.code === 'declined') return false; }
      } else if (e && e.code === 'declined') return false;
    }
  }
  if (IOS) return deliverIOS(blob, name);
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast('저장했어요', 2000); return true;
}
// ---------------- 모양 엔진 (Manifold: 합치기·빼기, 항상 닫힌 모양) ----------------
let MF = null;
async function getMF() {
  if (MF) return MF;
  busy(1, '모양 엔진 준비 중…', 0.3); await frame();
  try {
    const { default: Module } = await import('manifold-3d');
    const b64 = $('mfwasm').textContent.trim(), bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    MF = await Module({ wasmBinary: bin }); MF.setup();
  } finally { busy(0); }
  return MF;
}
function toMF(pos, idx, id) {
  const m = new MF.Mesh({ numProp: 3, vertProperties: pos instanceof Float32Array ? pos : Float32Array.from(pos), triVerts: idx instanceof Uint32Array ? idx : Uint32Array.from(idx), faceID: Uint32Array.from({ length: idx.length / 3 }, (_, i) => i), runIndex: Uint32Array.from([0, idx.length]), runOriginalID: Uint32Array.from([id]) });
  m.merge();
  const man = new MF.Manifold(m);
  const st = man.status(); if (st && st !== 'NoError') { man.delete(); throw new Error('모델에 열린 곳이 있어서(' + st + ') 이 작업을 할 수 없어요'); }
  return man;
}
// 결과 메쉬 → 우리 형식. paintOf(runOriginalID, faceID) 로 칠 상태 결정
function fromMF(man, paintOf) {
  const g = man.getMesh(), np = g.numProp, vp = g.vertProperties, nv = vp.length / np;
  const pos = new Float32Array(nv * 3); for (let v = 0; v < nv; v++) { pos[v * 3] = vp[v * np]; pos[v * 3 + 1] = vp[v * np + 1]; pos[v * 3 + 2] = vp[v * np + 2]; }
  const idx = Uint32Array.from(g.triVerts), nt = idx.length / 3, paint = new Uint8Array(nt);
  for (let r = 0; r < g.runOriginalID.length; r++) {
    const oid = g.runOriginalID[r];
    for (let t = g.runIndex[r] / 3; t < g.runIndex[r + 1] / 3; t++) paint[t] = paintOf(oid, g.faceID && g.faceID.length ? g.faceID[t] : 0);
  }
  return { pos, idx, paint, raw: new Map() };
}

// ---------------- 새기기·구멍·자석 홈 ----------------
const C = { kind: 'text', op: 'add', size: 8, depth: 1, rot: 0, through: true, hit: null, font: null, fontName: '', logo: null, logoImg: null, traceMode: 'auto', preview: null };
const KIND = {
  text: { size: 8, depth: 1, lSize: '글자 높이 (mm)', lDepth: ['튀어나온 높이 (mm)', '새길 깊이 (mm)'], rec: 1 },
  logo: { size: 20, depth: 1, lSize: '그림 높이 (mm)', lDepth: ['튀어나온 높이 (mm)', '새길 깊이 (mm)'], rec: 1 },
  hole: { size: 4, depth: 5, lSize: '구멍 지름 (mm)', lDepth: ['구멍 깊이 (mm)', '구멍 깊이 (mm)'], rec: 5 },
  magnet: { size: 6.2, depth: 2.2, lSize: '홈 지름 (mm) — 자석 + 0.2', lDepth: ['홈 깊이 (mm) — 자석 + 0.2', '홈 깊이 (mm) — 자석 + 0.2'], rec: 2.2 }
};
const showSize = bindNum('nSize', 'rSize', () => C.size, v => { C.size = Math.max(0.5, v); schedulePreview(); });
const showDepth = bindNum('nDepth', 'rDepth', () => C.depth, v => { C.depth = Math.max(0.1, v); schedulePreview(); });
bindNum('nRot', 'rRot', () => C.rot, v => { C.rot = v; schedulePreview(); });
recMap.depth = ['nDepth', 'rDepth'];
function syncKind() {
  const k = KIND[C.kind], cut = C.kind === 'hole' || C.kind === 'magnet';
  $('kText').hidden = C.kind !== 'text'; $('kLogo').hidden = C.kind !== 'logo';
  $('lSize').textContent = k.lSize; $('segOp').hidden = cut; $('fRot').hidden = cut; $('cThroughL').hidden = C.kind !== 'hole';
  if (cut) C.op = 'sub';
  $('fSize').hidden = false; $('nDepth').disabled = $('rDepth').disabled = C.kind === 'hole' && C.through;
  const lab = $('lDepth'); lab.firstChild.textContent = k.lDepth[C.op === 'add' ? 0 : 1];
  const rv = (C.kind === 'text' || C.kind === 'logo') && C.op === 'sub' ? 0.6 : k.rec; const rb = lab.querySelector('.rec'); rb.dataset.v = rv; rb.textContent = '추천 ' + rv;
  shOp();
}
const shKind = seg('segKind', () => C.kind, v => { C.kind = v; const k = KIND[v]; C.size = k.size; C.depth = k.depth; showSize(); showDepth(); syncKind(); schedulePreview(); });
const shOp = seg('segOp', () => C.op, v => { C.op = v; if (C.kind === 'text' || C.kind === 'logo') { C.depth = v === 'add' ? 1 : 0.6; showDepth(); } syncKind(); schedulePreview(); });
$('cThrough').onchange = e => { C.through = e.target.checked; syncKind(); schedulePreview(); };
seg('segTrace', () => C.traceMode, v => { C.traceMode = v; if (C.logoImg) traceLogo(); });
$('txt').addEventListener('input', () => schedulePreview());
$('cBold').onchange = () => schedulePreview();
const FONTS = [['sans-serif', '기본 고딕'], ['serif', '기본 명조'], ['"Noto Sans KR",sans-serif', 'Noto Sans KR'], ['monospace', '고정폭']];
function renderFonts() {
  const sel = $('fontSel'), cur = sel.value; sel.innerHTML = '';
  FONTS.forEach(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = n; sel.append(o); });
  if (C.font) { const o = document.createElement('option'); o.value = '@file'; o.textContent = '내 폰트: ' + C.fontName; sel.append(o); }
  sel.value = cur && [...sel.options].some(o => o.value === cur) ? cur : (C.font ? '@file' : FONTS[0][0]);
}
renderFonts();
$('fontSel').onchange = () => schedulePreview();
$('bFont').onclick = () => $('fontIn').click();
$('fontIn').onchange = async () => {
  const f = $('fontIn').files[0]; $('fontIn').value = ''; if (!f) return;
  try {
    const opentype = await import('opentype');
    C.font = opentype.parse(await f.arrayBuffer());
    C.fontName = (C.font.names.fullName && (C.font.names.fullName.ko || C.font.names.fullName.en)) || f.name;
    renderFonts(); $('fontSel').value = '@file'; schedulePreview(); toast('폰트를 불러왔어요: ' + C.fontName, 2200);
  } catch (e) { toast('이 폰트 파일은 읽을 수 없어요 (TTF·OTF·WOFF)', 3500); }
};
$('bLogo').onclick = () => $('logoIn').click();
$('logoIn').onchange = () => {
  const f = $('logoIn').files[0]; $('logoIn').value = ''; if (!f) return;
  const img = new Image(); img.onload = () => { C.logoImg = img; traceLogo(); URL.revokeObjectURL(img.src); }; img.onerror = () => toast('이미지를 읽지 못했어요', 3000);
  img.src = URL.createObjectURL(f);
};
function traceLogo() {
  const r = window.LogoTrace.trace(C.logoImg, { mode: C.traceMode, level: null, max: 1200 });
  if (r.empty) { C.logo = null; $('logoHint').textContent = '모양을 찾지 못했어요. 인식 방식을 바꿔 보세요.'; drawLoops(null); return; }
  C.logo = { loops: r.loops, aspect: r.aspect };
  $('logoHint').textContent = '모양 ' + r.loops.length + '개를 찾았어요' + (r.flipped ? ' (배경을 반대로 인식)' : '') + '. 미리보기에서 위치를 정하세요.';
  drawLoops(r.loops); schedulePreview();
}
function drawLoops(loops) {
  const cv = $('logoCv'), x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
  if (!loops) return;
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; loops.forEach(l => l.forEach(p => { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); }));
  const s = Math.min((cv.width - 16) / (b - a), (cv.height - 16) / (d - c));
  x.fillStyle = getComputedStyle(document.body).getPropertyValue('--paw') || '#A46023'; x.beginPath();
  loops.forEach(l => l.forEach((p, i) => { const X = cv.width / 2 + (p[0] - (a + b) / 2) * s, Y = cv.height / 2 - (p[1] - (c + d) / 2) * s; i ? x.lineTo(X, Y) : x.moveTo(X, Y); }));
  x.fill('evenodd');
}
// 글자 → 외곽선 (기기 글꼴은 캔버스로 그려 따라 그림, 폰트 파일은 opentype 으로 그려 따라 그림)
function textLoops() {
  const t = $('txt').value.trim(); if (!t) return null;
  const px = 360, cv = document.createElement('canvas'), x = cv.getContext('2d');
  const fam = $('fontSel').value, bold = $('cBold').checked;
  let w;
  if (fam === '@file' && C.font) { w = C.font.getAdvanceWidth(t, px); }
  else { x.font = (bold ? '700 ' : '400 ') + px + 'px ' + fam; w = x.measureText(t).width; }
  cv.width = Math.ceil(w + px * 0.5); cv.height = Math.ceil(px * 1.6);
  x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.fillStyle = '#000';
  if (fam === '@file' && C.font) {
    const p = C.font.getPath(t, px * 0.25, px * 1.15, px); p.fill = '#000';
    if (bold) { p.stroke = '#000'; p.strokeWidth = px * 0.035; }
    p.draw(x);
  } else { x.font = (bold ? '700 ' : '400 ') + px + 'px ' + fam; x.textBaseline = 'alphabetic'; x.fillText(t, px * 0.25, px * 1.15); }
  const r = window.LogoTrace.trace(cv, { mode: 'dark', level: 0.5, max: Math.min(2400, Math.max(900, cv.width)) });
  return r.empty ? null : r.loops;
}
// 고리 방향 정리: 바깥은 반시계, 구멍은 시계 (짝수/홀수 겹)
function orient(loops) {
  const area = l => { let s = 0; for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
  const inside = (pt, l) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const a = l[i], b = l[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  return loops.map((l, i) => { let depth = 0; loops.forEach((m, j) => { if (j !== i && inside(l[0], m)) depth++; }); const ccw = area(l) > 0; return (depth % 2 === 0) === ccw ? l : l.slice().reverse(); });
}
// 도구 좌표계(z = 바깥쪽 법선) → 메쉬 로컬 좌표 행렬
function frameMat(hit) {
  const T = hit.I.T, L = lin3(T), Li = L.clone().invert(), n = hit.n.clone().normalize();
  const sc = new THREE.Matrix4().fromArray(T).getMaxScaleOnAxis() || 1;
  let up = new THREE.Vector3(0, 0, 1).applyMatrix3(Li).normalize();
  if (Math.abs(up.dot(n)) > 0.92) up = new THREE.Vector3(0, 1, 0).applyMatrix3(Li).normalize();
  const u = up.sub(n.clone().multiplyScalar(up.dot(n))).normalize(), x = new THREE.Vector3().crossVectors(u, n).normalize();
  const a = THREE.MathUtils.degToRad(C.rot), xr = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a)), ur = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(x, -Math.sin(a));
  const k = 1 / sc;
  return [xr.x * k, xr.y * k, xr.z * k, 0, ur.x * k, ur.y * k, ur.z * k, 0, n.x * k, n.y * k, n.z * k, 0, hit.p.x, hit.p.y, hit.p.z, 1];
}
function buildTool() {
  const h = C.hit; if (!h) return null;
  const diag = h.M.box ? Math.hypot(...h.M.box.size) : 200;
  let tool;
  if (C.kind === 'hole' || C.kind === 'magnet') {
    const r = C.size / 2, d = C.kind === 'hole' && C.through ? diag * 2 + 10 : C.depth;
    tool = MF.Manifold.cylinder(d + 2, r, r, Math.max(48, Math.min(160, Math.round(r * 2 * Math.PI / 0.25)))).translate([0, 0, -d]);
  } else {
    let loops = C.kind === 'text' ? textLoops() : (C.logo && C.logo.loops);
    if (!loops || !loops.length) return null;
    loops = orient(loops.map(l => l.map(p => [p[0] * C.size, p[1] * C.size])));
    const cs = new MF.CrossSection(loops);
    let maxW = 0; loops.forEach(l => l.forEach(p => { maxW = Math.max(maxW, Math.abs(p[0]), Math.abs(p[1])); }));
    const sink = Math.min(6, Math.max(1.2, maxW * 0.35));   // 굽은 면에서도 붙거나 끝까지 파이도록 여유
    if (C.op === 'add') tool = MF.Manifold.extrude(cs, C.depth + sink).translate([0, 0, -sink]);
    else tool = MF.Manifold.extrude(cs, C.depth + sink).translate([0, 0, -C.depth]);
    cs.delete();
  }
  const t2 = tool.transform(frameMat(h)); tool.delete();
  return t2;
}
const prevMat = new THREE.MeshStandardMaterial({ color: 0xa46023, transparent: true, opacity: 0.55, roughness: 0.5, depthWrite: false });
let prevT = 0;
function schedulePreview() { clearTimeout(prevT); prevT = setTimeout(updatePreview, 120); }
async function updatePreview() {
  if (!C.hit || $('p-carve').hidden) { clearPreview(); return; }
  await getMF();
  let tool = null;
  try { tool = buildTool(); } catch (e) { console.error(e); }
  clearPreview();
  if (!tool) { $('bCarve').disabled = true; $('placeHint').textContent = C.kind === 'text' ? '새길 글자를 넣어 주세요.' : C.kind === 'logo' ? '먼저 이미지를 골라 주세요.' : '위치를 찍어 주세요.'; return; }
  const g = tool.getMesh(); tool.delete();
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(g.vertProperties.length === g.numVert * 3 ? g.vertProperties : Float32Array.from({ length: g.numVert * 3 }, (_, i) => g.vertProperties[Math.floor(i / 3) * g.numProp + i % 3]), 3)); geo.setIndex(new THREE.BufferAttribute(g.triVerts, 1)); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, prevMat); m.matrixAutoUpdate = false; m.matrix.fromArray(C.hit.I.T); m.renderOrder = 5;
  scene.add(m); C.preview = m; $('bCarve').disabled = false;
  $('placeHint').textContent = '갈색 미리보기 위치가 맞으면 ‘적용’을 누르세요. 다른 곳을 누르면 위치가 옮겨져요.'; need = true;
}
function clearPreview() { if (C.preview) { scene.remove(C.preview); C.preview.geometry.dispose(); C.preview = null; need = true; } }
function carveShow() { renderCarveSlots(); syncKind(); $('carveNeed').hidden = !!S.sel; if (C.hit) schedulePreview(); }
function carveHide() { clearPreview(); }
function renderCarveSlots() {
  const s = $('carveSlot'), cur = s.value; s.innerHTML = '';
  const o0 = document.createElement('option'); o0.value = '0'; o0.textContent = '객체 기본색 그대로'; s.append(o0);
  S.pal.forEach((p, i) => { const o = document.createElement('option'); o.value = String(i + 1); o.textContent = (i + 1) + '번 (' + (colorName(p.hex) || p.hex) + ')'; s.append(o); });
  s.value = cur && [...s.options].some(o => o.value === cur) ? cur : String(S.slot || 0);
}
$('bPlace').onclick = () => { if (!S.meshes.length) return; setTool('view'); toast('모델 표면에서 새길 곳을 누르세요', 2400); };
function placeAt(h) {
  const M = h.object.userData.M, I = h.object.userData.I;
  const inv = h.object.matrixWorld.clone().invert();
  const p = h.point.clone().applyMatrix4(inv);
  const n = triNormal(M, h.faceIndex, new THREE.Vector3()).clone();
  C.hit = { M, I, p, n }; if (S.sel !== M) select(M);
  schedulePreview();
}
$('bCarve').onclick = async () => {
  const h = C.hit; if (!h) return;
  const M = h.M;
  await getMF();
  busy(1, C.kind === 'hole' ? '구멍 뚫는 중…' : C.kind === 'magnet' ? '자석 홈 파는 중…' : C.op === 'add' ? '붙이는 중…' : '새기는 중…', 0.5); await frame();
  let A = null, T = null, R = null;
  try {
    const ids = MF.Manifold.reserveIDs(2), idA = ids, idT = ids + 1;
    A = toMF(M.pos, M.idx, idA);
    const tool = buildTool(); if (!tool) throw new Error('새길 모양이 없어요');
    T = tool.asOriginal(idT); tool.delete();
    R = C.op === 'add' && C.kind !== 'hole' && C.kind !== 'magnet' ? A.add(T) : A.subtract(T);
    const slot = +$('carveSlot').value;
    const r = fromMF(R, (oid, f) => oid === idA ? (M.paint[f] || 0) : slot);
    if (!r.idx.length) throw new Error('결과가 비었어요');
    r.ground = false;
    busy(0);
    geomCommit(M, r, C.kind === 'hole' ? '구멍' : C.kind === 'magnet' ? '자석 홈' : C.op === 'add' ? '붙이기' : '새기기');
    C.hit = null; clearPreview(); $('bCarve').disabled = true;
    toast('적용했어요. 구멍 없이 닫힌 모양이에요. 다른 곳을 눌러 또 할 수 있어요.', 2600);
  } catch (e) { busy(0); console.error(e); toast(e.message || String(e), 4500); }
  finally { [A, T, R].forEach(o => { try { o && o.delete(); } catch (er) {} }); }
};

// ---------------- 합치기 ----------------
function renderMergeSel() {
  const s = $('mergeSel'); if (!s) return; s.innerHTML = '';
  const list = S.meshes.filter(M => M !== S.sel && M.subtype === 'normal_part');
  list.forEach(M => { const o = document.createElement('option'); o.value = S.meshes.indexOf(M); o.textContent = (M.name || '객체') + ' (' + (M.idx.length / 3).toLocaleString() + '면)'; s.append(o); });
  $('bMerge').disabled = !list.length || !S.sel;
  if (!list.length) { const o = document.createElement('option'); o.textContent = '합칠 다른 객체가 없어요'; s.append(o); }
}
$('bMerge').onclick = async () => {
  const A = S.sel, B = S.meshes[+$('mergeSel').value]; if (!A || !B || A === B) return;
  await getMF(); busy(1, '합치는 중…', 0.5); await frame();
  let a = null, b = null, R = null;
  try {
    const TA = new THREE.Matrix4().fromArray(A.inst[0].T), TB = new THREE.Matrix4().fromArray(B.inst[0].T), K = TA.clone().invert().multiply(TB).elements;
    const bp = new Float32Array(B.pos.length);
    for (let i = 0; i < bp.length; i += 3) { const x = B.pos[i], y = B.pos[i + 1], z = B.pos[i + 2]; bp[i] = K[0] * x + K[4] * y + K[8] * z + K[12]; bp[i + 1] = K[1] * x + K[5] * y + K[9] * z + K[13]; bp[i + 2] = K[2] * x + K[6] * y + K[10] * z + K[14]; }
    let bi = B.idx; if (new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().fromArray(K)).determinant() < 0) { bi = B.idx.slice(); for (let t = 0; t < bi.length; t += 3) { const s2 = bi[t + 1]; bi[t + 1] = bi[t + 2]; bi[t + 2] = s2; } }
    const ids = MF.Manifold.reserveIDs(2);
    a = toMF(A.pos, A.idx, ids); b = toMF(bp, bi, ids + 1); R = a.add(b);
    const bExt = B.ext !== A.ext ? B.ext : 0;
    const r = fromMF(R, (oid, f) => oid === ids ? (A.paint[f] || 0) : (B.paint[f] || bExt));
    r.ground = false; busy(0);
    // B 의 첫 번째 배치 제거 (되돌리기 가능)
    const P = S.proj, I0 = B.inst[0], O0 = B.objs[0], wasIn = S.meshes.indexOf(B);
    const removeB = () => { scene.remove(O0); B.inst.shift(); B.objs.shift(); if (!B.inst.length) S.meshes.splice(S.meshes.indexOf(B), 1); (P.removed = P.removed || new Set()).add(I0.rootId); };
    const restoreB = () => { scene.add(O0); B.inst.unshift(I0); B.objs.unshift(O0); if (!S.meshes.includes(B)) S.meshes.splice(wasIn, 0, B); P.removed.delete(I0.rootId); };
    removeB();
    geomCommit(A, r, '합치기');
    const g = S.undo.pop();
    pushUndo({ type: 'fn', M: A, label: '합치기', bytes: undoBytes(g), undo: () => { applyU(g, true); restoreB(); renderInfo(); }, redo: () => { applyU(g, false); removeB(); renderInfo(); } });
    renderInfo(); renderMergeSel(); toast('합쳤어요', 2000);
  } catch (e) { busy(0); console.error(e); toast(e.message || String(e), 4500); }
  finally { [a, b, R].forEach(o => { try { o && o.delete(); } catch (er) {} }); }
};

// ---------------- 면 수 줄이기 (meshoptimizer) ----------------
S.simp = S.simp || 50;
bindNum('nSimp', 'rSimp', () => S.simp, v => { S.simp = Math.min(95, Math.max(5, Math.round(v))); });
recMap.simp = ['nSimp', 'rSimp'];
$('bSimp').onclick = async () => {
  const M = S.sel; if (!M) return toast('먼저 객체를 선택하세요');
  busy(1, '면 줄이는 중…', 0.3); await frame();
  try {
    const { MeshoptSimplifier: MS } = await import('meshoptimizer/simplifier'); await MS.ready;
    const nv = M.pos.length / 3, nt = M.idx.length / 3, target = Math.max(12, Math.floor(nt * S.simp / 100) * 3);
    let lock = null;
    if ($('cSimpLock').checked) {
      lock = new Uint8Array(nv); const adj = ensureAdj(M);
      for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) { const u = adj[t * 3 + e]; if (u >= 0 && M.paint[u] !== M.paint[t]) { lock[M.idx[t * 3 + e]] = 1; lock[M.idx[t * 3 + (e + 1) % 3]] = 1; } }
    }
    const [ni] = MS.simplifyWithAttributes(M.idx, M.pos, 3, new Float32Array(nv), 1, [0], lock, target, 0.01, []);
    if (ni.length >= M.idx.length) { busy(0); return toast('더 줄일 수 없어요 (모양이 많이 바뀌지 않는 범위에서)', 3000); }
    // 새 삼각형의 색: 세 꼭짓점에 붙어 있던 원래 면들의 다수결
    const vt = ensureVT(M), np2 = new Uint8Array(ni.length / 3), cnt = new Uint32Array(20);
    for (let t = 0; t < ni.length / 3; t++) {
      cnt.fill(0);
      for (let k = 0; k < 3; k++) { const v = ni[t * 3 + k]; for (let j = vt.off[v]; j < vt.off[v + 1]; j++) cnt[Math.min(19, M.paint[vt.list[j]])]++; }
      let best = 0; for (let s2 = 1; s2 < 20; s2++) if (cnt[s2] > cnt[best]) best = s2; np2[t] = best;
    }
    const r = dedupeFaces(compact({ pos: M.pos, idx: ni, paint: np2 })); r.raw = new Map(); r.ground = false;
    const bad0 = badEdges(M.idx, M.pos.length / 3);
    busy(0);
    const before = nt; geomCommit(M, r, '면 줄이기');
    const bad = badEdges(M.idx, M.pos.length / 3);
    if (bad > bad0) toast(`삼각형 ${before.toLocaleString()} → ${(M.idx.length / 3).toLocaleString()}개 · 모양이 ${bad - bad0}곳 어긋났어요. 되돌리고 비율을 높여 보세요`, 5000);
    else toast(`삼각형 ${before.toLocaleString()} → ${(M.idx.length / 3).toLocaleString()}개` + (bad ? ' · 원본의 열린 곳은 그대로' : ' · 닫힌 모양 유지'), 3200);
  } catch (e) { busy(0); console.error(e); toast('면 줄이기 실패: ' + (e.message || e), 4000); }
};



// ================= 자동 칠하기 =================
const AP = { mode: 'photo', img: null, data: null, iw: 0, ih: 0, O: { x: 0, y: 0, w: 300, rot: 0, op: 55 }, base: 300, k: 4, det: 48, ref: null };
try { AP.k = +localStorage.getItem('bodam-ap-k') || 4; } catch (e) {}
const ovl = $('ovl'), ovlImg = $('ovlImg');
seg('segAP', () => AP.mode, v => { AP.mode = v; $('apPhoto').hidden = v !== 'photo'; $('apTex').hidden = v !== 'tex'; $('apAI').hidden = v !== 'ai'; apShow(); });
function apShow() { ovl.hidden = !(curTab === 'auto' && AP.mode === 'photo' && AP.img); applyOvl(); aiStateUI(); }
function apHide() { ovl.hidden = true; $('cApMove').checked = false; ovl.classList.remove('move'); }
function applyOvl() {
  if (!AP.img) return; const O = AP.O, h = O.w * AP.ih / AP.iw;
  ovl.style.width = O.w + 'px'; ovl.style.left = (O.x - O.w / 2) + 'px'; ovl.style.top = (O.y - h / 2) + 'px';
  ovl.style.transform = 'rotate(' + O.rot + 'deg)'; ovl.style.opacity = O.op / 100;
}
const showOp = bindNum('nApOp', 'rApOp', () => AP.O.op, v => { AP.O.op = Math.min(90, Math.max(10, v)); applyOvl(); });
const showSc = bindNum('nApSc', 'rApSc', () => Math.round(AP.O.w / AP.base * 100), v => { AP.O.w = AP.base * Math.max(5, v) / 100; applyOvl(); });
const showRot = bindNum('nApRot', 'rApRot', () => AP.O.rot, v => { AP.O.rot = v; applyOvl(); });
bindNum('nApK', 'rApK', () => AP.k, v => { AP.k = Math.min(8, Math.max(1, Math.round(v))); try { localStorage.setItem('bodam-ap-k', AP.k); } catch (e) {} });
$('cApMove').onchange = e => ovl.classList.toggle('move', e.target.checked);
$('bApImg').onclick = () => $('apImgIn').click();
$('bApClear').onclick = () => { AP.img = null; AP.data = null; ovl.hidden = true; $('bApGo').disabled = true; $('bApClear').disabled = true; };
function loadImg(file) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('이미지를 읽지 못했어요')); im.src = URL.createObjectURL(file); }); }
function imgData(im, max) {
  const sc = Math.min(1, max / Math.max(im.naturalWidth || im.width, im.naturalHeight || im.height));
  const w = Math.max(1, Math.round((im.naturalWidth || im.width) * sc)), h = Math.max(1, Math.round((im.naturalHeight || im.height) * sc));
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h);
  return { w, h, d: x.getImageData(0, 0, w, h).data, canvas: c };
}
$('apImgIn').onchange = async () => {
  const f = $('apImgIn').files[0]; $('apImgIn').value = ''; if (!f) return;
  try {
    const im = await loadImg(f); AP.img = im; const D = imgData(im, 1600); AP.data = D; AP.iw = D.w; AP.ih = D.h;
    ovlImg.src = im.src;
    const r = view.getBoundingClientRect(), fit = Math.min(r.width * 0.7, r.height * 0.7 * AP.iw / AP.ih);
    AP.base = fit; AP.O = { x: r.width / 2, y: r.height / 2, w: fit, rot: 0, op: 55 };
    showOp(); showSc(); showRot(); $('bApGo').disabled = !S.meshes.length; $('bApClear').disabled = false;
    $('cApMove').checked = true; ovl.classList.add('move'); apShow();
    toast('사진을 모델 위에 겹쳤어요. 사진을 옮기거나 모델을 돌려 모양을 맞추세요', 3200);
  } catch (e) { toast(e.message, 3000); }
};
// 사진 옮기기·크기·회전 (손가락·마우스)
{
  const pts = new Map(); let st = null;
  const snap = () => { const a = [...pts.values()]; if (a.length >= 2) { const [p, q] = a; return { d: Math.hypot(q.x - p.x, q.y - p.y), ang: Math.atan2(q.y - p.y, q.x - p.x), cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2 }; } return a.length ? { cx: a[0].x, cy: a[0].y } : null; };
  ovl.addEventListener('pointerdown', e => { if (!ovl.classList.contains('move')) return; e.preventDefault(); e.stopPropagation(); ovl.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); st = { s: snap(), O: { ...AP.O } }; });
  ovl.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return; e.stopPropagation(); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const n = snap(); if (!n || !st) return;
    AP.O.x = st.O.x + (n.cx - st.s.cx); AP.O.y = st.O.y + (n.cy - st.s.cy);
    if (n.d && st.s.d) { AP.O.w = Math.max(20, st.O.w * n.d / st.s.d); AP.O.rot = st.O.rot + (n.ang - st.s.ang) * 180 / Math.PI; }
    applyOvl(); showSc(); showRot();
  });
  const end = e => { pts.delete(e.pointerId); st = pts.size ? { s: snap(), O: { ...AP.O } } : null; };
  ovl.addEventListener('pointerup', end); ovl.addEventListener('pointercancel', end);
  ovl.addEventListener('wheel', e => { if (!ovl.classList.contains('move')) return; e.preventDefault(); AP.O.w = Math.max(20, AP.O.w * (e.deltaY < 0 ? 1.06 : 0.94)); applyOvl(); showSc(); }, { passive: false });
}
// ---- 보이는 면 찾기: 삼각형 번호를 색으로 그려 읽기 ----
const idMat = new THREE.ShaderMaterial({
  uniforms: { uBase: { value: 0 } }, toneMapped: false,
  vertexShader: 'attribute float tid; uniform float uBase; varying float vId; void main(){ vId = tid + uBase + 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'precision highp float; varying float vId; void main(){ float id = floor(vId + 0.5); float r = mod(id, 256.0); float g = mod(floor(id / 256.0), 256.0); float b = floor(id / 65536.0); gl_FragColor = vec4(r / 255.0, g / 255.0, b / 255.0, 1.0); }'
});
function ensureTid(M) {
  if (M.geo.attributes.tid) return;
  const n = M.idx.length / 3, a = new Float32Array(n * 3); for (let t = 0; t < n; t++) a[t * 3] = a[t * 3 + 1] = a[t * 3 + 2] = t;
  M.geo.setAttribute('tid', new THREE.BufferAttribute(a, 1));
}
function renderIds(maxW, cam, only) {
  const r = view.getBoundingClientRect(), W = Math.min(maxW || 2048, Math.round(r.width * Math.min(devicePixelRatio || 1, 2))), H = Math.max(1, Math.round(W * r.height / r.width));
  const rt = new THREE.WebGLRenderTarget(W, H), sc = new THREE.Scene(), map = [], mats = []; let base = 0;
  for (const M of S.meshes) {
    if (M.subtype && M.subtype !== 'normal_part') continue;
    if (only && M !== only) continue;
    ensureTid(M); const m = idMat.clone(); m.uniforms.uBase.value = base; mats.push(m);
    for (const o of M.objs) { const x = new THREE.Mesh(M.geo, m); x.matrixAutoUpdate = false; x.matrix.copy(o.matrix); x.matrixWorldNeedsUpdate = true; sc.add(x); }
    map.push({ M, base }); base += M.idx.length / 3;
  }
  const prevBg = scene.background; renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam || camera);
  const buf = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 1); scene.background = prevBg; rt.dispose(); mats.forEach(m => m.dispose()); need = true;
  const ids = new Int32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((H - 1 - y) * W + x) * 4; ids[y * W + x] = buf[i] + buf[i + 1] * 256 + buf[i + 2] * 65536 - 1; }
  const whose = id => { let lo = 0, hi = map.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (map[m].base <= id) lo = m; else hi = m - 1; } return map[lo]; };
  return { W, H, ids, map, whose, rect: r, total: base };
}
// ---- 필라멘트 맞추기 ----
function nearestFilament(L, line) {
  let best = null, bd = Infinity;
  const pool = line === 'any' ? FIL.filter(t => t.p) : [FILBY[line] || FILBY['PLA Basic']];
  for (const t of pool) {
    const pen = line !== 'any' ? 0 : /^PLA (Basic|Matte)$/.test(t.t) ? 0 : /^PLA/.test(t.t) ? 2 : 5;
    for (const c of t.colors) { if (c.h.length > 1) continue; const q = lab(c.h[0]), d = Math.hypot(L[0] - q[0], L[1] - q[1], L[2] - q[2]) + pen; if (d < bd) { bd = d; best = { hex: c.h[0], line: t.t, name: c.n, d }; } }
  }
  return best;
}
function nearestSlot(L) { let best = 1, bd = Infinity; S.pal.forEach((p, i) => { const q = lab(p.hex), d = Math.hypot(L[0] - q[0], L[1] - q[1], L[2] - q[2]); if (d < bd) { bd = d; best = i + 1; } }); return best; }
function slotFor(hex, line) {
  hex = hex.toUpperCase(); const want = line && FILBY[line] ? FILBY[line].p : null;
  const i = S.pal.findIndex(p => p.hex === hex && (!want || p.line === line || p.id === want));
  if (i >= 0) return i + 1;
  if (S.pal.length >= 16) return nearestSlot(lab(hex));
  const ft = line && FILBY[line] ? FILBY[line] : null, srcP = [...S.pal].reverse().find(p => /^PLA/i.test(p.type)) || S.pal[0] || {};
  S.pal.push({ hex, type: ft ? (ft.info || {}).filament_type || 'PLA' : srcP.type || 'PLA', id: ft ? ft.p : srcP.id || '', line: ft ? line : null, added: true });
  S.palChanged = true; linByte.clear(); bump(); return S.pal.length;
}
const hexOf = (r, g, b) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
// 삼각형별 평균 색(rgb, 가중치) → 필라멘트 슬롯 배정
function clusterColors(rgb, w, k, line) {
  const n = w.length, cand = []; for (let i = 0; i < n; i++) if (w[i] > 0) cand.push(i);
  const step = Math.max(1, Math.floor(cand.length / 40000)), samp = cand.filter((_, j) => j % step === 0);
  const P = new Float64Array(samp.length * 3), Wt = new Float64Array(samp.length);
  samp.forEach((i, j) => { const L = rgbLab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]); P[j * 3] = L[0]; P[j * 3 + 1] = L[1]; P[j * 3 + 2] = L[2]; Wt[j] = w[i]; });
  const km = kmeans(P, Wt, k, 3, 25);
  const labels = new Int32Array(n).fill(-1), tmp = new Float64Array(3), sum = new Float64Array(km.k * 4);
  for (const i of cand) { const L = rgbLab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]); tmp[0] = L[0]; tmp[1] = L[1]; tmp[2] = L[2]; const c = nearestCenter(km.centers, km.k, 3, tmp, 0); labels[i] = c; sum[c * 4] += rgb[i * 3] * w[i]; sum[c * 4 + 1] += rgb[i * 3 + 1] * w[i]; sum[c * 4 + 2] += rgb[i * 3 + 2] * w[i]; sum[c * 4 + 3] += w[i]; }
  // 경계에서 섞인 색이 대표색을 흐리지 않게, 중심에 가까운 절반만 다시 평균
  { const dist = new Float64Array(n), per = Array.from({ length: km.k }, () => []);
    for (const i of cand) { const c = labels[i], L = rgbLab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]); dist[i] = Math.hypot(L[0] - km.centers[c * 3], L[1] - km.centers[c * 3 + 1], L[2] - km.centers[c * 3 + 2]); per[c].push(i); }
    for (let c = 0; c < km.k; c++) { const a = per[c]; if (a.length < 4) continue; const ds = a.map(i => dist[i]).sort((x, y) => x - y), cut = ds[Math.floor(ds.length / 2)];
      let r = 0, g = 0, b = 0, ww = 0; for (const i of a) if (dist[i] <= cut) { r += rgb[i * 3] * w[i]; g += rgb[i * 3 + 1] * w[i]; b += rgb[i * 3 + 2] * w[i]; ww += w[i]; }
      if (ww) { const tot = sum[c * 4 + 3]; sum[c * 4] = r / ww * tot; sum[c * 4 + 1] = g / ww * tot; sum[c * 4 + 2] = b / ww * tot; } } }
  const groups = [];
  for (let c = 0; c < km.k; c++) {
    if (!sum[c * 4 + 3]) { groups.push(null); continue; }
    const r = sum[c * 4] / sum[c * 4 + 3], g = sum[c * 4 + 1] / sum[c * 4 + 3], b = sum[c * 4 + 2] / sum[c * 4 + 3], L = rgbLab(r, g, b);
    groups.push(line === 'slots' ? { slot: nearestSlot(L), src: hexOf(r, g, b), weight: sum[c * 4 + 3] } : Object.assign({ src: hexOf(r, g, b), weight: sum[c * 4 + 3] }, nearestFilament(L, line)));
  }
  return { labels, groups };
}
// ---- 1) 사진 비추기 ----
$('bApGo').onclick = async () => {
  if (!AP.data || !S.meshes.length) return;
  busy(1, '사진 색 읽는 중…', 0.2); await frame();
  try {
    const R = renderIds(2048), D = AP.data, O = AP.O, h = O.w * AP.ih / AP.iw, cs = Math.cos(-O.rot * Math.PI / 180), sn = Math.sin(-O.rot * Math.PI / 180);
    // 배경색: 네 모서리
    let bg = null;
    if ($('cApBg').checked) {
      const acc = [0, 0, 0], q = Math.max(2, Math.round(Math.min(D.w, D.h) * 0.04)); let n = 0;
      for (const [x0, y0] of [[0, 0], [D.w - q, 0], [0, D.h - q], [D.w - q, D.h - q]]) for (let y = y0; y < y0 + q; y++) for (let x = x0; x < x0 + q; x++) { const i = (y * D.w + x) * 4; if (D.d[i + 3] < 128) continue; acc[0] += D.d[i]; acc[1] += D.d[i + 1]; acc[2] += D.d[i + 2]; n++; }
      if (n) bg = rgbLab(acc[0] / n, acc[1] / n, acc[2] / n);
    }
    const tot = R.total, rgb = new Float32Array(tot * 3), w = new Float32Array(tot), sx = R.rect.width / R.W, sy = R.rect.height / R.H;
    let hit = 0;
    for (let y = 0; y < R.H; y++) for (let x = 0; x < R.W; x++) {
      const id = R.ids[y * R.W + x]; if (id < 0) continue;
      const dx = (x + 0.5) * sx - O.x, dy = (y + 0.5) * sy - O.y, ux = dx * cs - dy * sn, uy = dx * sn + dy * cs;
      const u = (ux / O.w + 0.5) * D.w, v = (uy / h + 0.5) * D.h; if (u < 0 || v < 0 || u >= D.w || v >= D.h) continue;
      const i = ((v | 0) * D.w + (u | 0)) * 4; if (D.d[i + 3] < 128) continue;
      const r = D.d[i], g = D.d[i + 1], b = D.d[i + 2];
      if (bg) { const L = rgbLab(r, g, b); if (Math.hypot(L[0] - bg[0], L[1] - bg[1], L[2] - bg[2]) < 10) continue; }
      rgb[id * 3] += r; rgb[id * 3 + 1] += g; rgb[id * 3 + 2] += b; w[id]++; hit++;
    }
    for (let i = 0; i < tot; i++) if (w[i]) { rgb[i * 3] /= w[i]; rgb[i * 3 + 1] /= w[i]; rgb[i * 3 + 2] /= w[i]; }
    if ($('cApEmpty').checked) for (const { M, base } of R.map) for (let t = 0; t < M.paint.length; t++) if (M.paint[t]) w[base + t] = 0;
    if (!hit) { busy(0); return toast('사진과 겹친 모델 면이 없어요. 사진을 모델 위로 옮겨 주세요', 3500); }
    busy(1, '색 줄이는 중…', 0.6); await frame();
    const line = $('apLine').value, C2 = clusterColors(rgb, w, AP.k, line);
    const slotOf = C2.groups.map(g => g ? (g.slot || slotFor(g.hex, g.line)) : 0);
    let painted = 0;
    for (const { M, base } of R.map) {
      const nt = M.idx.length / 3, mask = new Uint8Array(nt), labels = Int32Array.from(M.paint); let any = false;
      for (let t = 0; t < nt; t++) { const c = C2.labels[base + t]; if (c >= 0 && w[base + t] > 0) { labels[t] = slotOf[c]; mask[t] = 1; any = true; } }
      if (!any) continue;
      if ($('cApClean').checked) despeckle(labels, ensureAdj(M), mask, 3);
      const by = new Map(); for (let t = 0; t < nt; t++) if (mask[t]) { const s2 = labels[t]; if (!by.has(s2)) by.set(s2, []); by.get(s2).push(t); }
      beginStroke(M); for (const [s2, list] of by) { paintTris(M, list, s2); painted += list.length; } endStroke('사진으로 칠하기');
    }
    busy(0); renderSlots(); renderFil(); renderInfo();
    const names = C2.groups.filter(Boolean).map(g => g.slot ? g.slot + '번' : (g.name || g.hex)).filter((v, i, a) => a.indexOf(v) === i);
    toast(painted.toLocaleString() + '개 면을 칠했어요 · ' + names.join(', '), 4000);
  } catch (e) { busy(0); console.error(e); toast('칠하기 실패: ' + (e.message || e), 4000); }
};
// ---- 2) 색 있는 AI 모델 변환 ----
let TX = null;
$('bApTex').onclick = () => { fileIn.accept = '.glb,.gltf,.obj'; fileIn.click(); setTimeout(() => fileIn.accept = '', 1000); };
async function openGLB(file) {
  busy(1, 'AI 모델 읽는 중…', 0.2); await frame();
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const buf = await file.arrayBuffer();
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, e => rej(new Error('GLB를 읽지 못했어요: ' + (e && e.message || e)))));
  gltf.scene.updateMatrixWorld(true);
  const P = [], COL = [], texCache = new Map(), v = new THREE.Vector3(), cc = new THREE.Color();
  const texOf = tex => {
    if (!tex || !tex.image) return null; if (texCache.has(tex)) return texCache.get(tex);
    const im = tex.image, w = im.width, h = im.height, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    const T = { w, h, d: x.getImageData(0, 0, w, h).data, flip: tex.flipY }; texCache.set(tex, T); return T;
  };
  // 재질 기본색은 선형 공간에서 곱함 (glTF 규칙)
  const s2l = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }, l2s = v => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const tint = (s, mc) => { if (mc.r > 0.999 && mc.g > 0.999 && mc.b > 0.999) return; const L = mc.clone().convertSRGBToLinear(); s[0] = l2s(s2l(s[0]) * L.r); s[1] = l2s(s2l(s[1]) * L.g); s[2] = l2s(s2l(s[2]) * L.b); };
  const samp = (T, u, vv, out) => { u -= Math.floor(u); vv -= Math.floor(vv); const x = Math.min(T.w - 1, (u * T.w) | 0), y = Math.min(T.h - 1, ((T.flip ? 1 - vv : vv) * T.h) | 0), i = (y * T.w + x) * 4; out[0] += T.d[i]; out[1] += T.d[i + 1]; out[2] += T.d[i + 2]; };
  gltf.scene.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    const g = o.geometry, pa = g.attributes.position, uv = g.attributes.uv, ca = g.attributes.color, ix = g.index, mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = g.groups && g.groups.length ? g.groups : [{ start: 0, count: ix ? ix.count : pa.count, materialIndex: 0 }];
    for (const gr of groups) {
      const mat = mats[gr.materialIndex || 0] || mats[0] || {}, T = texOf(mat.map), mc = mat.color ? mat.color.clone().convertLinearToSRGB() : new THREE.Color(1, 1, 1);
      for (let k = gr.start; k + 2 < gr.start + gr.count; k += 3) {
        const vi = [0, 1, 2].map(j => ix ? ix.getX(k + j) : k + j);
        for (const i of vi) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); P.push(v.x, v.y, v.z); }
        const s = [0, 0, 0];
        if (T && uv) { let us = 0, vs = 0; for (const i of vi) { samp(T, uv.getX(i), uv.getY(i), s); us += uv.getX(i); vs += uv.getY(i); } samp(T, us / 3, vs / 3, s); s[0] /= 4; s[1] /= 4; s[2] /= 4; tint(s, mc); }
        else if (ca) { for (const i of vi) { cc.setRGB(ca.getX(i), ca.getY(i), ca.getZ(i)).convertLinearToSRGB(); s[0] += cc.r * 85; s[1] += cc.g * 85; s[2] += cc.b * 85; } tint(s, mc); }
        else { s[0] = mc.r * 255; s[1] = mc.g * 255; s[2] = mc.b * 255; }
        COL.push(s[0], s[1], s[2]);
      }
    }
  });
  if (!P.length) throw new Error('GLB 안에 모양이 없어요');
  return { soup: P, col: COL };
}
function weldSoup(P, COL) {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i + k]); mx[k] = Math.max(mx[k], P[i + k]); }
  const q = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) * 1e-6 || 1e-6, map = new Map(), pos = [], idx = [], col = [];
  const vid = i => { const k = Math.round(P[i] / q) + ',' + Math.round(P[i + 1] / q) + ',' + Math.round(P[i + 2] / q); let v = map.get(k); if (v === undefined) { v = pos.length / 3; map.set(k, v); pos.push(P[i], P[i + 1], P[i + 2]); } return v; };
  for (let t = 0; t < P.length / 9; t++) { const a = vid(t * 9), b = vid(t * 9 + 3), c = vid(t * 9 + 6); if (a === b || b === c || a === c) continue; idx.push(a, b, c); col.push(COL[t * 3], COL[t * 3 + 1], COL[t * 3 + 2]); }
  return { pos, idx, col };
}
function objToSoup(r) {
  const P = [], COL = [];
  for (let t = 0; t < r.idx.length; t += 3) { const s = [0, 0, 0]; for (let k = 0; k < 3; k++) { const v = r.idx[t + k]; P.push(r.pos[v * 3], r.pos[v * 3 + 1], r.pos[v * 3 + 2]); s[0] += r.vcol[v * 3] * 85; s[1] += r.vcol[v * 3 + 1] * 85; s[2] += r.vcol[v * 3 + 2] * 85; } COL.push(...s); }
  return { soup: P, col: COL };
}
bindNum('nTexK', 'rTexK', () => AP.k, v => { AP.k = Math.min(8, Math.max(1, Math.round(v))); texPreview(); });
$('texLine').onchange = () => texPreview();
function texPreview() {
  if (!TX) return; const W = TX.w;
  TX.C = clusterColors(TX.col, W, AP.k, $('texLine').value);
  const el = $('texPrev'); el.innerHTML = '';
  TX.C.groups.filter(Boolean).sort((a, b) => b.weight - a.weight).forEach(g => { const i = document.createElement('i'); i.style.background = g.hex; i.title = g.line + ' · ' + g.name; el.append(i); });
}
async function openColored(name, soup, colors, defUp) {
  busy(1, '모양 정리 중…', 0.5); await frame();
  const r = weldSoup(soup, colors), nt = r.idx.length / 3;
  TX = { name, r, col: Float32Array.from(r.col), w: new Float32Array(nt).fill(1) };
  busy(0);
  $('texInfo').textContent = name + ' · 삼각형 ' + nt.toLocaleString() + '개. 색을 몇 가지 필라멘트로 줄일지 정하면 Bambu Studio에서 바로 칠해진 프로젝트로 열려요.';
  $('texUp').value = defUp || 'y'; $('texModal').hidden = false; texPreview();
}
$('texX').onclick = $('texCancel').onclick = () => { $('texModal').hidden = true; TX = null; };
$('texGo').onclick = async () => {
  if (!TX) return; $('texModal').hidden = true;
  busy(1, '필라멘트 색으로 바꾸는 중…', 0.4); await frame();
  try {
    const { r } = TX, C2 = TX.C || clusterColors(TX.col, TX.w, AP.k, $('texLine').value), nt = r.idx.length / 3;
    // 위쪽 방향·크기
    let pos = r.pos.slice();
    if ($('texUp').value === 'y') for (let i = 0; i < pos.length; i += 3) { const y = pos[i + 1], z = pos[i + 2]; pos[i + 1] = -z; pos[i + 2] = y; }
    let z0 = Infinity, z1 = -Infinity; for (let i = 2; i < pos.length; i += 3) { z0 = Math.min(z0, pos[i]); z1 = Math.max(z1, pos[i]); }
    const sc = (+$('texH').value || 60) / Math.max(1e-6, z1 - z0); for (let i = 0; i < pos.length; i++) pos[i] *= sc;
    // 필라멘트 슬롯 (많이 쓰는 색부터)
    const order = C2.groups.map((g, i) => [g, i]).filter(x => x[0]).sort((a, b) => b[0].weight - a[0].weight), slots = [], slotOf = new Array(C2.groups.length).fill(1);
    for (const [g, i] of order) { let s2 = slots.findIndex(x => x.hex === g.hex && x.line === g.line); if (s2 < 0) { slots.push({ hex: g.hex, line: g.line }); s2 = slots.length - 1; } slotOf[i] = s2 + 1; }
    let paint = new Int32Array(nt); for (let t = 0; t < nt; t++) paint[t] = slotOf[Math.max(0, C2.labels[t])];
    if ($('cTexClean').checked) despeckle(paint, triAdjacency(r.idx, pos.length / 3), null, 3);
    const nm = TX.name; TX = null;
    await openMeshAsProject({ pos, idx: r.idx }, nm, { slots, paint: Uint8Array.from(paint) });
  } catch (e) { busy(0); console.error(e); toast('변환 실패: ' + (e.message || e), 4000); }
};
// ---- 3) 어시스턴트 (ChatGPT · Gemini · Claude API) ----
const PROV = {
  openai: { name: 'ChatGPT', ph: 'sk-...', re: /^sk-/, site: 'platform.openai.com → API keys', note: 'ChatGPT 유료 구독과 API 요금은 따로예요. OpenAI API 계정에 결제 수단이나 크레딧이 있어야 해요.',
    models: [['chat-latest', 'ChatGPT 최신 모델 (추천)']] },
  gemini: { name: 'Gemini', ph: 'AIza...', re: /^AIza/, site: 'aistudio.google.com → Get API key', note: 'Google 계정만 있으면 무료 한도 안에서 쓸 수 있어요 (무료 한도에서는 보낸 내용이 Google 품질 개선에 쓰일 수 있어요).',
    models: [['gemini-flash-latest', 'Gemini Flash 최신 (추천·무료 한도)'], ['gemini-pro-latest', 'Gemini Pro 최신 (더 정확)']] },
  claude: { name: 'Claude', ph: 'sk-ant-...', re: /^sk-ant-/, site: 'console.anthropic.com → API Keys', note: 'Claude 유료 구독과 API 요금은 따로예요. Anthropic 콘솔에 크레딧이 있어야 해요.',
    models: [['claude-sonnet-5-5', 'Claude Sonnet 5.5 (추천)'], ['claude-opus-5-5', 'Claude Opus 5.5 (더 정확·비쌈)'], ['claude-haiku-5-5', 'Claude Haiku 5.5 (빠름·저렴)']] }
};
// ---- AI 키 보관 ----
// 정적 웹앱이라 키를 서버에 맡길 수 없다. 그래서 기본은 '이번 실행에만'(sessionStorage) 두고,
// 설정에서 '이 기기에 기억하기'를 켰을 때만 localStorage 에 남긴다.
// 브라우저 저장소는 같은 사이트 스크립트가 읽을 수 있으므로, 무엇을 오래 둘지는 사용자가 정한다.
/*AISTORE-BEGIN*/
const AI_KEY = 'bodam-ai', AI_REMEMBER = 'bodam-ai-remember', AI_LEGACY = ['bodam-ai-key', 'bodam-ai-model'];
const aiStoreRemember = ls => { try { return ls.getItem(AI_REMEMBER) === '1'; } catch (e) { return false; } };
const aiStoreRead = (st, key) => { try { return JSON.parse(st.getItem(key) || 'null'); } catch (e) { return null; } };
// 사생활 보호 모드 등으로 저장소를 못 쓰면 이번 실행 메모리에만 둔다
function aiStoreSafe(get) {
  try { const st = get(); const k = '__bodam-ai'; st.setItem(k, '1'); if (st.getItem(k) !== '1') return null; st.removeItem(k); return st; } catch (e) { return null; }
}
function aiStoreMemory() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; }
function aiStoreLoad(ls, ss) {
  const rem = aiStoreRemember(ls);
  let c = (rem ? aiStoreRead(ls, AI_KEY) : aiStoreRead(ss, AI_KEY)) || {};
  if (!rem) {
    // 예전 버전은 키를 localStorage 에 그대로 두었다 → 이번 실행 저장소로 옮기고 기기에는 남기지 않는다
    const old = aiStoreRead(ls, AI_KEY);
    if (old) {
      if (!c.keys || !Object.keys(c.keys).length) { c = old; try { ss.setItem(AI_KEY, JSON.stringify(c)); } catch (e) {} }
      try { ls.removeItem(AI_KEY); } catch (e) {}
      c.moved = true;
    }
    // 더 예전 한 칸짜리 저장(bodam-ai-key)도 같이 옮긴다
    try {
      const one = ls.getItem(AI_LEGACY[0]);
      if (one) {
        c.keys = c.keys || {}; c.models = c.models || {};
        if (!c.keys.claude) { c.keys.claude = one; c.models.claude = ls.getItem(AI_LEGACY[1]) || 'claude-sonnet-5-5'; c.use = c.use || 'claude'; }
        AI_LEGACY.forEach(k => ls.removeItem(k));
        try { ss.setItem(AI_KEY, JSON.stringify(c)); } catch (e) {}
        c.moved = true;
      }
    } catch (e) {}
  }
  c.keys = c.keys || {}; c.models = c.models || {}; c.use = c.use || '';
  return c;
}
function aiStoreSave(ls, ss, c) {
  const s = JSON.stringify(c);
  try {
    if (aiStoreRemember(ls)) { ls.setItem(AI_KEY, s); ss.removeItem(AI_KEY); }
    else { ss.setItem(AI_KEY, s); ls.removeItem(AI_KEY); }
  } catch (e) {}
}
function aiStoreSetRemember(ls, ss, c, on) {
  try { if (on) ls.setItem(AI_REMEMBER, '1'); else ls.removeItem(AI_REMEMBER); } catch (e) {}
  aiStoreSave(ls, ss, c);
}
// 키를 지운다: 두 저장소에 있는 사본을 한 번에 지운다(메모리의 AIC 는 호출한 쪽에서 비운다)
function aiStoreClear(ls, ss) {
  for (const st of [ls, ss]) for (const k of [AI_KEY].concat(AI_LEGACY)) { try { st.removeItem(k); } catch (e) {} }
}
/*AISTORE-END*/
const AI_LS = aiStoreSafe(() => window.localStorage) || aiStoreMemory();
const AI_SS = aiStoreSafe(() => window.sessionStorage) || aiStoreMemory();
const AIC = aiStoreLoad(AI_LS, AI_SS);
const aiSaveCfg = () => aiStoreSave(AI_LS, AI_SS, AIC);
// 예전에 기기에 남아 있던 키를 이번 실행 저장소로 옮긴 경우 한 번만 알려 준다
if (AIC.moved) {
  delete AIC.moved;
  setTimeout(() => toast('AI 키를 기기에 남기지 않도록 이번 실행 저장소로 옮겼어요. 다음에도 쓰려면 설정 → AI 연결에서 ‘이 기기에 기억하기’를 켜세요.', 7000), 1500);
}
let aiEdit = AIC.use || 'gemini';
const aiModelOf = p => AIC.models[p] || PROV[p].models[0][0];
// ChatGPT 계정 로그인(앱 전용): 토큰은 앱(Java)만 갖고, 웹은 상태만 봄
const GPTOK = !!(APP && APP.gptStatus);
let GPT = { signedIn: false };
const gptRefresh = () => { if (GPTOK) try { GPT = JSON.parse(APP.gptStatus()) || {}; } catch (e) {} if (!GPT.signedIn && AIC.use === 'chatgpt') { AIC.use = Object.keys(AIC.keys).find(p => AIC.keys[p]) || ''; aiSaveCfg(); } };
const gptCalls = {};
window.__gpt = (what, ok, data) => {
  if (what === 'gptLogin') {
    busy(0); gptRefresh();
    if (ok) { AIC.use = 'chatgpt'; aiSaveCfg(); toast('ChatGPT 계정을 연결했어요' + (data ? ': ' + data : ''), 2600); APP.gptModels(); }
    else toast('ChatGPT 로그인 실패: ' + data, 4500);
    aiStateUI(); return;
  }
  if (what === 'gptModels') {
    if (ok) { try { AIC.gptModels = JSON.parse(data); } catch (e) { AIC.gptModels = []; }
      const cur = AIC.models.chatgpt; if (AIC.gptModels.length && !AIC.gptModels.some(m => m.id === cur)) { const pick = AIC.gptModels.find(m => /sol/i.test(m.id)) || AIC.gptModels[0]; AIC.models.chatgpt = pick.id; APP.gptSetModel(pick.id); }
      aiSaveCfg(); aiStateUI(); }
    else toast('ChatGPT 모델 목록을 못 받았어요: ' + data, 3500);
    return;
  }
  if (what.startsWith('gptAsk:')) { const f = gptCalls[what.slice(7)]; if (f) { delete gptCalls[what.slice(7)]; f(ok, data); } }
};
gptRefresh();
document.addEventListener('visibilitychange', () => { if (!document.hidden && GPTOK) { gptRefresh(); aiStateUI(); } });
if (GPT.signedIn && !(AIC.gptModels && AIC.gptModels.length)) setTimeout(() => APP.gptModels(), 1500);
const aiKey = () => AIC.use === 'chatgpt' ? (GPT.signedIn ? 'login' : '') : AIC.use ? AIC.keys[AIC.use] || '' : '';
function aiStateUI() {
  const P = PROV[aiEdit], k = AIC.keys[aiEdit];
  // 키 글자는 화면에 보여 주지 않는다(앞 몇 자도 남기지 않음). 바꾸려면 새 키를 넣게 한다.
  $('aiKey').placeholder = k ? '저장됨 — 바꾸려면 새 키 입력' : P.ph;
  $('aiProvHint').textContent = '키 만드는 곳: ' + P.site + '. ' + P.note;
  const sel = $('aiModel'), cur = aiModelOf(aiEdit); sel.innerHTML = '';
  for (const [v, t] of P.models) sel.add(new Option(t, v));
  sel.add(new Option('직접 입력…', '__custom'));
  const known = P.models.some(m => m[0] === cur); sel.value = known ? cur : '__custom';
  $('aiModelX').hidden = known; if (!known) $('aiModelX').value = cur;
  $('segAiProv').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === aiEdit); b.classList.toggle('has', !!AIC.keys[b.dataset.v] || (b.dataset.v === 'openai' && GPT.signedIn)); });
  // ChatGPT 계정 칸
  $('gptBox').hidden = aiEdit !== 'openai';
  if (!GPTOK) { $('gptState').textContent = '앱 전용'; $('gptHint').textContent = 'ChatGPT 계정 로그인은 갤럭시탭 Bodam Studio 앱에서만 돼요 (OpenAI가 기기 안 앱에만 허용). 웹에서는 아래 API 키를 쓰세요.'; $('bGptLogin').hidden = true; }
  else {
    $('gptState').textContent = GPT.signedIn ? (GPT.email || '로그인됨') + (AIC.use === 'chatgpt' ? ' · 사용 중' : '') : '로그인 안 됨';
    $('bGptLogin').hidden = GPT.signedIn; $('bGptOut').hidden = !GPT.signedIn; $('bGptUse').hidden = !GPT.signedIn || AIC.use === 'chatgpt';
    $('gptIn').hidden = !GPT.signedIn;
    const gs = $('gptModel'), list = AIC.gptModels || [], cm = AIC.models.chatgpt || GPT.model || ''; gs.innerHTML = '';
    for (const m of list) gs.add(new Option(m.name && m.name !== m.id ? m.name + ' (' + m.id + ')' : m.id, m.id));
    if (cm && !list.some(m => m.id === cm)) gs.add(new Option(cm, cm));
    if (!gs.options.length) gs.add(new Option('모델 목록 받는 중…', ''));
    gs.value = cm;
  }
  const u = aiKey();
  $('aiState').textContent = u ? (AIC.use === 'chatgpt' ? 'ChatGPT 계정' : PROV[AIC.use].name) + ' 사용 중' : '연결 안 됨';
  $('bAiUse').disabled = !k || AIC.use === aiEdit; $('bAiUse').textContent = AIC.use === aiEdit && k ? '지금 쓰는 AI' : '이 AI로 쓰기';
  $('bAiDel').disabled = !k;
  if ($('apAINoKey')) $('apAINoKey').hidden = !!u;
  if ($('apAIWho')) $('apAIWho').textContent = u ? (AIC.use === 'chatgpt' ? 'ChatGPT 계정 · ' + (AIC.models.chatgpt || '') : PROV[AIC.use].name + ' · ' + aiModelOf(AIC.use)) : '';
  shAiStore();
}
// 키를 이 기기에 남길지 안내·토글 (기본은 이번 실행에만)
function shAiStore() {
  const on = aiStoreRemember(AI_LS);
  $('aiRemember').checked = on;
  $('aiStoreHint').textContent = on
    ? '키를 이 기기에 저장해 다음에도 씁니다. 다른 사람과 쓰는 기기라면 끄세요.'
    : '키는 이번 실행에만 두고, 앱·탭을 닫으면 지웁니다. 다음에도 쓰려면 위를 켜세요.';
}
$('aiRemember').onchange = e => {
  aiStoreSetRemember(AI_LS, AI_SS, AIC, e.target.checked); shAiStore();
  toast(e.target.checked ? '키를 이 기기에 저장할게요' : '키를 이번 실행에만 둘게요 (닫으면 지워짐)', 2600);
};
$('bAiWipe').onclick = () => {
  const b = $('bAiWipe');
  if (b.dataset.sure !== '1') {
    b.dataset.sure = '1'; b.textContent = '정말 모두 지울까요?';
    setTimeout(() => { if (b.dataset.sure === '1') { b.dataset.sure = ''; b.textContent = 'AI 키 모두 지우기'; } }, 4000);
    return;
  }
  b.dataset.sure = ''; b.textContent = 'AI 키 모두 지우기';
  AIC.keys = {}; AIC.gptModels = []; if (AIC.use !== 'chatgpt') AIC.use = '';
  aiStoreClear(AI_LS, AI_SS); aiSaveCfg(); aiStateUI();
  toast('이 기기에 있던 AI 키를 모두 지웠어요. 쓰려면 새 키를 넣어 주세요', 3200);
};
$('segAiProv').onclick = e => { const b = e.target.closest('button'); if (!b) return; aiEdit = b.dataset.v; $('aiKey').value = ''; aiStateUI(); };
$('aiModel').onchange = () => { $('aiModelX').hidden = $('aiModel').value !== '__custom'; if (!$('aiModelX').hidden) $('aiModelX').focus(); };
$('bAiSave').onclick = () => {
  const P = PROV[aiEdit], k = $('aiKey').value.trim();
  if (k && !P.re.test(k)) return toast(P.name + ' API 키는 ' + P.ph.replace('...', '') + ' 로 시작해요', 3000);
  if (!k && !AIC.keys[aiEdit]) return toast(P.name + ' API 키를 넣어 주세요', 2500);
  let m = $('aiModel').value; if (m === '__custom') { m = $('aiModelX').value.trim(); if (!m) return toast('모델 이름을 적어 주세요', 2500); }
  if (k) AIC.keys[aiEdit] = k; AIC.models[aiEdit] = m; AIC.use = aiEdit; aiSaveCfg(); $('aiKey').value = ''; aiStateUI();
  toast(P.name + '를 연결했어요 (' + (aiStoreRemember(AI_LS) ? '이 기기에 저장' : '이번 실행에만') + ')', 2400);
};
$('bGptLogin').onclick = () => { if (!GPTOK) return; busy(1, '브라우저에서 ChatGPT 로그인을 마치고 돌아오세요…', 0.3); APP.gptLogin(); };
$('busy').addEventListener('click', () => { if (GPTOK && $('busyT').textContent.startsWith('브라우저에서 ChatGPT')) { APP.gptCancel(); busy(0); } });
$('bGptOut').onclick = () => { APP.gptLogout(); gptRefresh(); aiStateUI(); toast('ChatGPT 계정 연결을 끊었어요', 2000); };
$('bGptUse').onclick = () => { AIC.use = 'chatgpt'; aiSaveCfg(); aiStateUI(); toast('ChatGPT 계정으로 쓸게요', 1800); };
$('gptModel').onchange = () => { const m = $('gptModel').value; if (!m) return; AIC.models.chatgpt = m; APP.gptSetModel(m); aiSaveCfg(); aiStateUI(); };
$('bAiUse').onclick = () => { if (!AIC.keys[aiEdit]) return; AIC.use = aiEdit; aiSaveCfg(); aiStateUI(); toast(PROV[aiEdit].name + '로 바꿨어요', 1800); };
$('bAiDel').onclick = () => { delete AIC.keys[aiEdit]; if (AIC.use === aiEdit) AIC.use = Object.keys(AIC.keys).find(p => AIC.keys[p]) || ''; aiStoreClear(AI_LS, AI_SS); aiSaveCfg(); aiStateUI(); toast(PROV[aiEdit].name + ' 키를 지웠어요', 1800); };
// 세 AI 공통 호출: 이미지(JPEG base64 배열) + 글 → 답 글
async function callAI(images, text) {
  if (AIC.use === 'chatgpt') {
    if (!GPT.signedIn) throw new Error('ChatGPT 계정 로그인이 필요해요');
    const id = String(Date.now()) + Math.random().toString(36).slice(2, 6);
    return await new Promise((res, rej) => { gptCalls[id] = (ok, d) => ok ? res(d) : rej(new Error(d)); APP.gptAsk(id, JSON.stringify({ model: AIC.models.chatgpt || '', images, text })); });
  }
  const p = AIC.use, key = aiKey(), model = aiModelOf(p), P = PROV[p];
  let url, opt;
  if (p === 'claude') {
    url = 'https://api.anthropic.com/v1/messages';
    opt = { headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: { model, max_tokens: 2000, messages: [{ role: 'user', content: [...images.map(d => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d } })), { type: 'text', text }] }] } };
  } else if (p === 'openai') {
    url = 'https://api.openai.com/v1/chat/completions';
    opt = { headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: { model, max_completion_tokens: 6000, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: [...images.map(d => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + d } })), { type: 'text', text }] }] } };
  } else {
    url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
    opt = { headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: { contents: [{ role: 'user', parts: [...images.map(d => ({ inline_data: { mime_type: 'image/jpeg', data: d } })), { text }] }], generationConfig: { responseMimeType: 'application/json' } } };
  }
  let res;
  try { res = await fetch(url, { method: 'POST', headers: opt.headers, body: JSON.stringify(opt.body) }); }
  catch (e) { throw new Error(P.name + '에 연결하지 못했어요. 인터넷 연결을 확인해 주세요'); }
  const js = await res.json().catch(() => ({}));
  if (!res.ok) {
    const er = Array.isArray(js) ? (js[0] || {}).error || {} : js.error || {}, m = String(er.message || res.status), code = String(er.code || er.status || er.type || '');
    if (res.status === 401 || /API_KEY_INVALID|invalid_api_key|authentication/i.test(code + m)) throw new Error(P.name + ' API 키가 맞지 않아요. 설정에서 다시 넣어 주세요');
    if (/insufficient_quota|credit|billing/i.test(code + m)) throw new Error(P.name + ' API 계정에 크레딧(결제)이 부족해요');
    if (res.status === 429 || res.status === 529 || res.status === 503) throw new Error(P.name + '가 바쁘거나 사용 한도에 닿았어요. 잠시 뒤 다시 해 주세요');
    if (res.status === 404 || /model/i.test(m) && /not found|does not exist|not supported/i.test(m)) throw new Error('모델 ‘' + model + '’을 찾지 못했어요. 설정에서 다른 모델을 골라 주세요');
    throw new Error(P.name + ' 오류: ' + m);
  }
  if (p === 'claude') return (js.content || []).map(c => c.text || '').join('');
  if (p === 'openai') return ((js.choices || [])[0] || {}).message ? js.choices[0].message.content || '' : '';
  const c0 = (js.candidates || [])[0]; if (!c0) throw new Error('Gemini가 답하지 않았어요' + (js.promptFeedback && js.promptFeedback.blockReason ? ' (' + js.promptFeedback.blockReason + ')' : ''));
  return ((c0.content || {}).parts || []).map(x => x.text || '').join('');
}
$('bApToSet').onclick = () => { $('setModal').hidden = false; setTimeout(() => $('aiKey').focus(), 100); };
seg('segApDet', () => String(AP.det), v => { AP.det = +v; });
$('bApRef').onclick = () => $('apRefIn').click();
$('apRefIn').onchange = async () => { const f = $('apRefIn').files[0]; $('apRefIn').value = ''; if (!f) return; try { const im = await loadImg(f); AP.ref = imgData(im, 1024).canvas.toDataURL('image/jpeg', 0.85).split(',')[1]; $('bApRef').textContent = '참고 사진 바꾸기'; $('bApRefX').hidden = false; toast('참고 사진을 넣었어요', 1600); } catch (e) { toast(e.message, 3000); } };
$('bApRefX').onclick = () => { AP.ref = null; $('bApRef').textContent = '참고 사진 넣기 (선택)'; $('bApRefX').hidden = true; };
// 모델을 비슷한 위치·방향끼리 조각내기
function segmentMesh(M, K) {
  const nt = M.idx.length / 3, p = M.pos, I = M.idx, F = new Float64Array(nt * 6);
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]); }
  const dg = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1, n = new THREE.Vector3();
  for (let t = 0; t < nt; t++) {
    for (let k = 0; k < 3; k++) F[t * 6 + k] = (p[I[t * 3] * 3 + k] + p[I[t * 3 + 1] * 3 + k] + p[I[t * 3 + 2] * 3 + k]) / 3 / dg;
    triNormal(M, t, n); F[t * 6 + 3] = n.x * 0.12; F[t * 6 + 4] = n.y * 0.12; F[t * 6 + 5] = n.z * 0.12;
  }
  const step = Math.max(1, Math.floor(nt / 30000)), m = Math.ceil(nt / step), Sp = new Float64Array(m * 6), Sw = new Float64Array(m).fill(1);
  for (let j = 0, t = 0; t < nt; t += step, j++) for (let k = 0; k < 6; k++) Sp[j * 6 + k] = F[t * 6 + k];
  const km = kmeans(Sp, Sw, K, 6, 15), lab0 = new Int32Array(nt);
  for (let t = 0; t < nt; t++) lab0[t] = nearestCenter(km.centers, km.k, 6, F, t * 6);
  // 같은 무리라도 떨어져 있으면 다른 조각으로, 아주 작은 조각은 이웃에 붙임
  const adj = ensureAdj(M), comp = new Int32Array(nt).fill(-1), size = []; let nc = 0;
  for (let t = 0; t < nt; t++) { if (comp[t] >= 0) continue; const q = [t]; comp[t] = nc; let s2 = 0; while (q.length) { const u = q.pop(); s2++; for (let e = 0; e < 3; e++) { const v2 = adj[u * 3 + e]; if (v2 >= 0 && comp[v2] < 0 && lab0[v2] === lab0[t]) { comp[v2] = nc; q.push(v2); } } } size.push(s2); nc++; }
  const minS = Math.max(20, nt * 0.003);
  for (let pass = 0; pass < 6; pass++) {
    let ch = 0;
    for (let t = 0; t < nt; t++) { const c = comp[t]; if (size[c] >= minS) continue; for (let e = 0; e < 3; e++) { const v2 = adj[t * 3 + e]; if (v2 >= 0 && comp[v2] !== c && size[comp[v2]] >= size[c]) { size[comp[v2]]++; size[c]--; comp[t] = comp[v2]; ch++; break; } } }
    if (!ch) break;
  }
  const order = [...new Set(comp)].sort((a, b) => size[b] - size[a]), ren = new Map(order.map((c, i) => [c, i + 1]));
  const out = new Int32Array(nt); for (let t = 0; t < nt; t++) out[t] = ren.get(comp[t]);
  return { labels: out, count: order.length };
}
// 번호 붙인 화면 사진
function shotWithNumbers(M, seg2, cam) {
  const R = renderIds(1024, cam, M), base = R.map.find(x => x.M === M).base, W = R.W, H = R.H;
  const rt = new THREE.WebGLRenderTarget(W, H); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const hide = [ring, selBox, cutPlane, bedGroup, C.preview, ...S.meshes.filter(o => o !== M).flatMap(o => o.objs)].filter(Boolean), vis = hide.map(o => o.visible); hide.forEach(o => o.visible = false);
  renderer.setRenderTarget(rt); renderer.render(scene, cam); const buf = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf); renderer.setRenderTarget(null); rt.dispose();
  hide.forEach((o, i) => o.visible = vis[i]); need = true;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'), im = x.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) { const s = ((H - 1 - y) * W + xx) * 4, d = (y * W + xx) * 4; im.data[d] = buf[s]; im.data[d + 1] = buf[s + 1]; im.data[d + 2] = buf[s + 2]; im.data[d + 3] = 255; }
  const P = new Int32Array(W * H).fill(0), stat = new Map();
  for (let i = 0; i < W * H; i++) { const id = R.ids[i] - base; if (R.ids[i] < 0 || id < 0 || id >= seg2.labels.length) continue; const pl = seg2.labels[id]; P[i] = pl; let s = stat.get(pl); if (!s) stat.set(pl, s = [0, 0, 0]); s[0] += i % W; s[1] += (i / W) | 0; s[2]++; }
  for (let y = 0; y < H - 1; y++) for (let xx = 0; xx < W - 1; xx++) { const i = y * W + xx; if (P[i] && (P[i] !== P[i + 1] || P[i] !== P[i + W])) { const d = i * 4; im.data[d] = im.data[d] * 0.3; im.data[d + 1] = im.data[d + 1] * 0.3; im.data[d + 2] = im.data[d + 2] * 0.3; } }
  x.putImageData(im, 0, 0);
  x.font = 'bold 15px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const [pl, s] of stat) { if (s[2] < 80) continue; const cx = s[0] / s[2], cy = s[1] / s[2]; x.fillStyle = 'rgba(255,255,255,.92)'; x.strokeStyle = '#111'; x.lineWidth = 1.5; x.beginPath(); x.arc(cx, cy, 12, 0, 7); x.fill(); x.stroke(); x.fillStyle = '#111'; x.fillText(String(pl), cx, cy + 1); }
  return { b64: cv.toDataURL('image/jpeg', 0.85).split(',')[1], visible: [...stat.keys()].filter(k => stat.get(k)[2] >= 80) };
}
$('bApAI').onclick = async () => {
  if (!aiKey()) return toast('설정에서 AI(ChatGPT·Gemini·Claude)를 먼저 연결해 주세요', 3000);
  if (!APP && window.claude) return toast('이 미리보기 화면에서는 AI를 쓸 수 없어요. 앱이나 PC용 웹(bodamstudio.github.io)에서 써 주세요', 4500);
  const M = S.sel || S.meshes.find(m => m.subtype === 'normal_part'); if (!M) return toast('먼저 모델을 여세요');
  const ask = $('apPrompt').value.trim(); if (!ask) return toast('어떻게 칠할지 적어 주세요 (예: 모자는 빨강)', 3000);
  try {
    busy(1, '모델을 조각으로 나누는 중…', 0.15); await frame();
    const sg = segmentMesh(M, AP.det);
    busy(1, '앞·뒤 사진 찍는 중…', 0.3); await frame();
    // 선택한 객체가 화면을 꽉 채우게 앞·뒤 카메라를 따로 맞춤
    const box = new THREE.Box3(); M.geo.computeBoundingBox(); for (const o of M.objs) box.union(M.geo.boundingBox.clone().applyMatrix4(o.matrix));
    const ctr = box.getCenter(new THREE.Vector3()), rad = box.getSize(new THREE.Vector3()).length() / 2 || 1;
    const fitCam = rot => { const c = camera.clone(), dir = camera.position.clone().sub(controls.target).normalize(); dir.applyAxisAngle(new THREE.Vector3(0, 0, 1), rot); const asp = view.clientWidth / view.clientHeight, fov = THREE.MathUtils.degToRad(c.fov) / 2, d = rad / Math.sin(Math.min(fov, Math.atan(Math.tan(fov) * asp))) * 1.08; c.position.copy(ctr).addScaledVector(dir, d); c.up.set(0, 0, 1); c.near = d / 100; c.far = d * 10; c.lookAt(ctr); c.updateProjectionMatrix(); c.updateMatrixWorld(); return c; };
    const s1 = shotWithNumbers(M, sg, fitCam(0)), s2 = shotWithNumbers(M, sg, fitCam(Math.PI));
    const pal = S.pal.map((p, i) => (i + 1) + '번 ' + p.hex + ' ' + (colorName(p.hex, p.line) || '')).join(', ');
    const text = `너는 3D 프린팅 색칠 도우미야. 첫 번째 사진은 모델을 지금 방향에서, 두 번째 사진은 반대쪽(180도 돌린 쪽)에서 본 모습이야. 모델은 ${sg.count}개 조각으로 나뉘어 있고, 같은 번호는 같은 조각이야. 조각 경계는 어두운 선으로 그려져 있어.${AP.ref ? ' 마지막 사진은 사용자가 원하는 완성 모습의 참고 사진이야.' : ''}
사용자 요청: «${ask}»
지금 필라멘트 슬롯: ${pal}. 요청한 색과 맞는 슬롯 색이 있으면 그 색을 그대로 써.
요청에 해당하는 조각만 골라서 색을 정해. 요청과 관계없는 조각은 넣지 마. 확실하지 않은 조각은 빼.
아래 형식의 JSON 하나만 답해 (설명 문장 없이):
{"assignments":[{"patches":[번호,...],"color":"#RRGGBB","label":"부위 이름"}],"note":"한 줄 설명"}`;
    const imgs = [s1.b64, s2.b64]; if (AP.ref) imgs.push(AP.ref);
    busy(1, (AIC.use === 'chatgpt' ? 'ChatGPT' : PROV[AIC.use].name) + '가 부위를 보는 중… (10~40초)', 0.55); await frame();
    const out = await callAI(imgs, text);
    const mjs = out.match(/\{[\s\S]*\}/); if (!mjs) throw new Error('답을 이해하지 못했어요. 요청을 조금 더 구체적으로 적어 주세요');
    const ans = JSON.parse(mjs[0]), asg = (ans.assignments || []).filter(a => Array.isArray(a.patches) && /^#?[0-9a-f]{6}$/i.test(a.color || ''));
    if (!asg.length) throw new Error('어시스턴트가 칠할 부위를 찾지 못했어요' + (ans.note ? ': ' + ans.note : ''));
    busy(1, '칠하는 중…', 0.85); await frame();
    beginStroke(M); const used = [];
    for (const a of asg) {
      const hex = ('#' + a.color.replace('#', '')).toUpperCase(), L = lab(hex);
      const same = S.pal.findIndex(p => { const q = lab(p.hex); return Math.hypot(L[0] - q[0], L[1] - q[1], L[2] - q[2]) < 6; });
      const f = nearestFilament(L, 'any'), slot = same >= 0 ? same + 1 : slotFor(f.hex, f.line);
      const set = new Set(a.patches.map(Number)), list = []; for (let t2 = 0; t2 < sg.labels.length; t2++) if (set.has(sg.labels[t2])) list.push(t2);
      paintTris(M, list, slot); used.push((a.label || '') + '→' + slot + '번');
    }
    endStroke('어시스턴트로 칠하기'); busy(0); renderSlots(); renderFil(); renderInfo();
    $('apAIMsg').textContent = (AIC.use === 'chatgpt' ? 'ChatGPT' : PROV[AIC.use].name) + ': ' + (ans.note || '') + ' (' + used.join(', ') + ')';
    toast('어시스턴트가 칠했어요. 마음에 안 들면 되돌리기를 누르세요', 3500);
  } catch (e) { busy(0); console.error(e); toast(e.message || String(e), 5000); $('apAIMsg').textContent = e.message || String(e); }
};
aiStateUI();
// ---------------- 열기·저장 선택 메뉴 ----------------
function popMenu(anchor, items) {
  closeMenu();
  const m = document.createElement('div'); m.className = 'menu glass'; m.id = 'popMenu';
  items.forEach(it => {
    if (it.sep) { const h = document.createElement('div'); h.className = 'msep'; m.append(h); return; }
    const b = document.createElement(it.toggle ? 'label' : 'button'); b.className = 'mi' + (it.dim ? ' dim' : '');
    const ic = document.createElement('span'); ic.className = 'mic'; ic.innerHTML = it.icon || '';
    const tx = document.createElement('span'); tx.className = 'mtx'; const t1 = document.createElement('b'); t1.textContent = it.label; tx.append(t1);
    if (it.sub) { const t2 = document.createElement('small'); t2.textContent = it.sub; tx.append(t2); }
    b.append(ic, tx);
    if (it.toggle) { const c = document.createElement('input'); c.type = 'checkbox'; c.className = 'sw2'; c.checked = it.checked; c.disabled = !!it.disabled; c.onchange = () => it.onchange(c.checked); b.append(c); }
    else b.onclick = () => { closeMenu(); it.onclick(); };
    m.append(b);
  });
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth;
  m.style.top = (r.bottom + 8) + 'px'; m.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.right - w)) + 'px';
  setTimeout(() => addEventListener('pointerdown', outside, true), 0);
}
function outside(e) { const m = $('popMenu'); if (m && !m.contains(e.target)) closeMenu(); }
function closeMenu() { const m = $('popMenu'); if (m) m.remove(); removeEventListener('pointerdown', outside, true); }
const ICO = {
  dev: '<svg viewBox="0 0 24 24"><rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M10 18h4"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18z"/></svg>',
  auto: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg>',
  sample: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="13" rx="8" ry="5.5"/></svg>'
};
$('bOpen').onclick = () => popMenu($('bOpen'), [
  { icon: ICO.dev, label: '이 기기에서 열기', sub: '3MF · STL · OBJ 파일 고르기', onclick: () => fileIn.click() },
  { icon: ICO.cloud, label: '클라우드에서 열기', sub: me ? '내 클라우드 파일 목록' : '로그인하고 내 파일 열기', onclick: () => showTab('cloud') },
  { sep: 1 },
  { icon: ICO.sample, label: '연습용 모델', sub: '바로 칠해 보기', onclick: () => $('bSample').click() }
]);
$('bSave').onclick = () => {
  const can = !!me && cloudReady();
  popMenu($('bSave'), [
    { icon: ICO.dev, label: '이 기기에 파일로 저장', sub: baseName() + '_수정.3mf', onclick: () => save() },
    { icon: ICO.cloud, label: '클라우드에 저장', sub: can ? '‘' + cloudName() + '’ 이름으로 (같은 이름은 덮어쓰기)' : '로그인이 필요해요', onclick: () => can ? cloudSaveNow(false) : showTab('cloud') },
    { sep: 1 },
    { toggle: 1, icon: ICO.auto, label: '클라우드 자동 저장', sub: can ? '고칠 때마다 30초 뒤 ‘' + autoName() + '.3mf’ 로 올려요' : '클라우드에 로그인하면 쓸 수 있어요', checked: autoOn && can, disabled: !can, onchange: v => setAuto(v) }
  ]);
};
// ---------------- 클라우드 자동 저장 ----------------
let rev = 0, savedRev = 0, autoOn = false, autoT = 0, autoBusy = false;
try { autoOn = localStorage.getItem('bodam-auto') === '1'; } catch (e) {}
function bump() { rev++; scheduleAuto(); }
const AUTOSFX = '(자동저장)';
const cloudName = () => ((S.proj && S.proj.cloud) || ($('cName') && $('cName').value.trim()) || baseName()).replace(/\.3mf$/i, '').replace(/\s*\(자동저장\)$/, '');
const autoName = () => cloudName() + AUTOSFX;
function setAuto(v) {
  autoOn = v; try { localStorage.setItem('bodam-auto', v ? '1' : '0'); } catch (e) {}
  toast(v ? '자동 저장을 켰어요. ‘' + autoName() + '.3mf’ 로 클라우드에 따로 올려요' : '자동 저장을 껐어요', 2600);
  autoBadge(); if (v) { rev++; scheduleAuto(2000); }
}
function scheduleAuto(ms) {
  clearTimeout(autoT); autoBadge();
  if (!autoOn || !me || !S.proj || rev === savedRev) return;
  autoT = setTimeout(autoRun, ms || 30000);
}
async function autoRun() {
  if (!autoOn || !me || !S.proj || rev === savedRev) return;
  if (stroke.on || sculpt.on || $('busy').classList.contains('on') || autoBusy) { scheduleAuto(8000); return; }
  autoBusy = true; autoBadge('저장 중…');
  const r0 = rev;
  try { await cloudSaveNow(true, true); savedRev = Math.max(savedRev, r0); autoBadge(); }
  catch (e) { console.error(e); autoBadge('자동 저장 실패'); toast('자동 저장 실패: ' + errKo(e), 3500); }
  finally { autoBusy = false; if (rev !== savedRev) scheduleAuto(); }
}
async function cloudSaveNow(quiet, asAuto) {
  const name = asAuto ? autoName() : cloudName(); if (!name || name === AUTOSFX) return;
  const r0 = rev;
  try {
    const blob = await buildBlob(quiet);
    if (!quiet) busy(1, '클라우드에 올리는 중…', 0.7);
    await cloudPut(name, blob);
    if (!quiet) busy(0);
    if (asAuto) S.proj.autoKey = name; else { S.proj.cloud = name; if ($('cName')) $('cName').value = name; }
    savedRev = Math.max(savedRev, r0); lastSaved = new Date(); autoBadge();
    if (!quiet) { toast('클라우드에 저장했어요: ' + name, 2400); if (curTab === 'cloud') cloudList(); setTimeout(askDeleteAuto, 900); }
  } catch (e) { if (!quiet) { busy(0); toast('클라우드 저장 실패: ' + errKo(e), 4500); } else throw e; }
}
let lastSaved = null;
// 최종 저장 뒤: 클라우드에 남은 ‘(자동저장)’ 파일을 지울지 묻기
async function askDeleteAuto() {
  if (!me || !cloudReady() || !S.proj) return;
  const name = autoName(), key = keyOf(name), file = key.split('/').pop();
  let found = false;
  try { const { data } = await sb.storage.from(BUCKET).list(me.id, { limit: 1000 }); found = (data || []).some(o => o.name === file); } catch (e) {}
  if (!found) return;
  const ans = await askBox('자동 저장 파일 정리', '최종 저장을 마쳤어요. 클라우드에 남아 있는 ‘' + name + '.3mf’ 자동 저장 파일을 지울까요?', '남겨두기', '지우기');
  if (!ans) return toast('자동 저장 파일을 남겨 뒀어요', 1800);
  try {
    const { error } = await sb.storage.from(BUCKET).remove([key]); await removeParts(key); if (error) throw error;
    if (S.proj.autoKey === name) S.proj.autoKey = null;
    toast('자동 저장 파일을 지웠어요', 2000); if (curTab === 'cloud') cloudList();
  } catch (e) { toast('삭제 실패: ' + errKo(e), 3500); }
}
function autoBadge(msg) {
  const b = $('autoBadge'); if (!b) return;
  const on = autoOn && !!me && !!S.proj;
  b.hidden = !on && !msg;
  if (!on && !msg) return;
  b.textContent = msg || (rev !== savedRev ? '자동 저장 대기' : lastSaved ? '자동 저장됨 ' + lastSaved.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '자동 저장 켜짐');
  b.classList.toggle('pend', !msg && rev !== savedRev);
}
// ---------------- 클라우드 (Supabase: 이메일 로그인 + 내 파일 보관함) ----------------
const CLOUD = (() => { try { return JSON.parse($('cloudCfg').textContent); } catch (e) { return {}; } })();
const BUCKET = 'models', MAXB = 50 * 1024 * 1024, PART = 40 * 1024 * 1024;
const isAdmin = () => !!(me && (CLOUD.admins || []).map(x => x.toLowerCase()).includes((me.email || '').toLowerCase()));
let sb = null, me = null;
const inArtifact = !APP && !!window.claude;
function cloudReady() { return !!(CLOUD.url && CLOUD.key && window.supabase && !inArtifact); }
function cloudView() {
  document.querySelectorAll('.pcweb').forEach(e => e.hidden = /github\.io$/.test(location.hostname));
  const ok = cloudReady();
  $('cloudOff').hidden = ok; $('cloudLogin').hidden = !ok || !!me; $('cloudIn').hidden = !ok || !me;
  if (!ok) $('cloudOffMsg').textContent = inArtifact ? '이 미리보기 화면은 외부 연결이 막혀 있어요. 클라우드는 Bodam Studio 앱이나 PC용 웹 주소(bodamstudio.github.io)에서 써요.' : (CLOUD.url && CLOUD.key ? '클라우드 연결을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 앱을 다시 열어 주세요.' : '클라우드 연결 정보가 아직 들어가지 않았어요.');
  if (me) { $('cWho').textContent = (me.email || '로그인됨') + (isAdmin() ? ' · 관리자(용량 제한 없음)' : ''); $('bCloudSave').disabled = !S.proj; if (!$('cName').value && S.proj) $('cName').value = baseName(); }
}
const enc64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec64 = s => { try { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(Uint8Array.from(b, c => c.charCodeAt(0))); } catch (e) { return s; } };
const keyOf = name => me.id + '/' + enc64(name) + '.3mf';
const nameOf = obj => dec64(obj.name.replace(/\.3mf$/, ''));
const errKo = e => { const m = (e && (e.message || e.error_description || e.msg)) || String(e); if (/Invalid login/i.test(m)) return '이메일이나 비밀번호가 맞지 않아요'; if (/already registered/i.test(m)) return '이미 가입된 이메일이에요. 로그인해 주세요'; if (/Email not confirmed/i.test(m)) return '가입 확인 메일의 링크를 먼저 눌러 주세요'; if (/Password should be/i.test(m)) return '비밀번호는 6자 이상이어야 해요'; if (/Failed to fetch|NetworkError/i.test(m)) return '인터넷 연결을 확인해 주세요'; if (/exceeded|too large|Payload/i.test(m)) return '파일이 너무 커요 (50MB까지)'; return m; };
async function cloudInit() {
  if (!cloudReady()) { cloudView(); return; }
  sb = window.supabase.createClient(CLOUD.url, CLOUD.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'bodam-cloud' } });
  const { data } = await sb.auth.getSession(); me = data && data.session ? data.session.user : null;
  sb.auth.onAuthStateChange((ev, session) => { me = session ? session.user : null; cloudView(); autoBadge(); scheduleAuto(); if (me && curTab === 'cloud') cloudList(); });
  cloudView();
}
async function cloudList() {
  if (!me) return;
  const el = $('cList'); el.innerHTML = '<p class="hint">불러오는 중…</p>';
  const { data, error } = await sb.storage.from(BUCKET).list(me.id, { limit: 1000, sortBy: { column: 'updated_at', order: 'desc' } });
  el.innerHTML = '';
  if (error) { el.innerHTML = ''; const p = document.createElement('p'); p.className = 'hint warn'; p.textContent = '목록을 못 불러왔어요: ' + errKo(error); el.append(p); return; }
  const files = (data || []).filter(o => o.name && o.name.endsWith('.3mf') && o.id !== null);
  $('cCount').textContent = files.length + '개';
  if (!files.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = '아직 저장한 파일이 없어요.'; el.append(p); return; }
  for (const o of files) {
    const row = document.createElement('div'); row.className = 'ci';
    const info = document.createElement('div'), b = document.createElement('b'), sm = document.createElement('small');
    const nm = nameOf(o); b.textContent = nm; if (nm.endsWith(AUTOSFX)) row.classList.add('auto');
    const sz = (o.metadata && o.metadata.size) || 0, dt = new Date(o.updated_at || o.created_at || Date.now());
    sm.textContent = (sz < 2048 ? '큰 파일(나눠 저장)' : (sz / 1048576).toFixed(1) + 'MB') + ' · ' + dt.toLocaleDateString('ko-KR') + ' ' + dt.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    info.append(b, sm);
    const op = document.createElement('button'); op.className = 'btn sm pri'; op.textContent = '열기'; op.onclick = () => cloudOpen(o, nm);
    const del = document.createElement('button'); del.className = 'btn sm'; del.textContent = '삭제';
    del.onclick = async () => {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = '정말 삭제'; setTimeout(() => { del.dataset.sure = ''; del.textContent = '삭제'; }, 3000); return; }
      const { error: e2 } = await sb.storage.from(BUCKET).remove([me.id + '/' + o.name]); await removeParts(me.id + '/' + o.name); if (e2) return toast('삭제 실패: ' + errKo(e2), 3500); toast('삭제했어요', 1600); cloudList();
    };
    row.append(info, op, del); el.append(row);
  }
}
async function cloudOpen(o, nm) {
  busy(1, '클라우드에서 받는 중…', 0.2); await frame();
  let data;
  try { data = await cloudGet(me.id + '/' + o.name); } catch (e) { busy(0); return toast('받기 실패: ' + errKo(e), 3500); }
  busy(0);
  await openFile(new File([data], nm + '.3mf'));
  if (S.proj) { S.proj.name = nm; S.proj.cloud = nm; $('cName').value = nm; }
  closePanel(); toast('클라우드에서 열었어요: ' + nm, 2000);
}
async function cloudPut(name, blob) {
  const st = sb.storage.from(BUCKET), key = keyOf(name);
  if (blob.size <= MAXB) {
    const { error } = await st.upload(key, blob, { upsert: true, contentType: 'application/octet-stream', cacheControl: '0' });
    if (error) throw error;
    await removeParts(key);
    return;
  }
  if (!isAdmin()) throw new Error('파일이 ' + (blob.size / 1048576).toFixed(0) + 'MB라 클라우드 한도(50MB)를 넘어요. 면 줄이기로 가볍게 만들어 보세요');
  // 관리자: 40MB 조각으로 나눠 올리고, 원래 이름에는 조각 목록(작은 파일)을 둠
  await removeParts(key);
  const n = Math.ceil(blob.size / PART);
  for (let i = 0; i < n; i++) {
    busy(1, '큰 파일 올리는 중… (' + (i + 1) + '/' + n + ')', (i + 1) / (n + 1));
    const { error } = await st.upload(key + '.p/' + String(i).padStart(4, '0'), blob.slice(i * PART, (i + 1) * PART), { upsert: true, contentType: 'application/octet-stream', cacheControl: '0' });
    if (error) throw error;
  }
  const man = new Blob([JSON.stringify({ bodamParts: n, size: blob.size, v: 1 })], { type: 'application/json' });
  const { error } = await st.upload(key, man, { upsert: true, contentType: 'application/json', cacheControl: '0' });
  if (error) throw error;
}
async function removeParts(key) {
  const st = sb.storage.from(BUCKET), { data } = await st.list(key + '.p', { limit: 1000 });
  const ps = (data || []).filter(o => o.name).map(o => key + '.p/' + o.name);
  if (ps.length) await st.remove(ps);
}
async function cloudGet(key) {
  const st = sb.storage.from(BUCKET), { data, error } = await st.download(key);
  if (error) throw error;
  if (data.size < 2048) {
    try {
      const m = JSON.parse(await data.text());
      if (m && m.bodamParts) {
        const parts = [];
        for (let i = 0; i < m.bodamParts; i++) {
          busy(1, '큰 파일 받는 중… (' + (i + 1) + '/' + m.bodamParts + ')', (i + 1) / (m.bodamParts + 1));
          const r = await st.download(key + '.p/' + String(i).padStart(4, '0')); if (r.error) throw r.error; parts.push(r.data);
        }
        return new Blob(parts);
      }
    } catch (e) { if (e && e.message && !/JSON|Unexpected/.test(e.message)) throw e; }
  }
  return data;
}
$('bSignIn').onclick = async () => {
  const email = $('cEmail').value.trim(), password = $('cPass').value; if (!email || !password) return toast('이메일과 비밀번호를 넣어 주세요');
  $('cloudMsg').textContent = '로그인 중…';
  const { error } = await sb.auth.signInWithPassword({ email, password });
  $('cloudMsg').textContent = error ? errKo(error) : '로그인했어요'; if (!error) { $('cPass').value = ''; cloudList(); }
};
$('bSignUp').onclick = async () => {
  const email = $('cEmail').value.trim(), password = $('cPass').value; if (!email || password.length < 6) return toast('이메일과 6자 이상 비밀번호를 넣어 주세요');
  $('cloudMsg').textContent = '가입 중…';
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) { $('cloudMsg').textContent = errKo(error); return; }
  $('cloudMsg').textContent = data.session ? '가입하고 로그인했어요' : '가입했어요. 메일함의 확인 링크를 누른 뒤 로그인해 주세요';
};
$('bSignOut').onclick = async () => { await sb.auth.signOut(); me = null; cloudView(); toast('로그아웃했어요', 1500); };
$('bCloudRe').onclick = () => cloudList();
$('bCloudSave').onclick = () => { if (!S.proj) return toast('먼저 파일을 여세요'); const n = ($('cName').value || baseName()).replace(/\.3mf$/i, '').trim(); if (S.proj) S.proj.cloud = n; cloudSaveNow(false); };
$('bCloudUp').onclick = () => $('cloudIn2').click();
$('cloudIn2').onchange = async () => {
  const fs = [...$('cloudIn2').files]; $('cloudIn2').value = ''; let ok = 0;
  for (const f of fs) {
    try { busy(1, '올리는 중… ' + f.name, 0.5); await frame(); await cloudPut(f.name.replace(/\.(3mf|stl|obj)$/i, '').trim(), f); ok++; }
    catch (e) { toast(f.name + ': ' + errKo(e), 4000); }
  }
  busy(0); if (ok) { toast(ok + '개 파일을 올렸어요', 2000); cloudList(); }
};
document.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('주소를 복사했어요', 1600); } catch (e) { toast('복사가 안 되면 주소를 길게 눌러 복사하세요', 2600); } });
cloudInit().catch(e => { console.error(e); cloudView(); });
// ---------------- 안드로이드 앱 연동 ----------------
if (APP) {
  document.documentElement.classList.add('in-app');
  const openPending = async name => {
    try { busy(1, '파일 받는 중…', 0.05); const r = await fetch('/open/current?t=' + Date.now()); if (!r.ok) throw new Error('파일을 읽지 못했어요'); const b = await r.blob(); busy(0); await openFile(new File([b], name || 'model.3mf')); }
    catch (e) { busy(0); toast('열기 실패: ' + (e.message || e), 4000); }
  };
  window.__appOpen = name => { openPending(name); };
  window.__appSaved = (ok, where) => { toast(ok ? '저장했어요' + (where ? ': ' + where : '') : '저장을 취소했어요', 2600); if (ok) setTimeout(askDeleteAuto, 900); };
  window.__appBack = () => {
    if (!$('setModal').hidden) { $('setModal').hidden = true; return true; }
    if (!$('panel').hidden) { closePanel(); return true; }
    const dirty = S.meshes.some(M => M.dirty) || S.palChanged;
    if (dirty && !window.__backWarned) { window.__backWarned = true; setTimeout(() => window.__backWarned = false, 2500); toast('저장하지 않은 수정이 있어요. 한 번 더 누르면 나가요', 2500); return true; }
    return false;
  };
  const info = (() => { try { return JSON.parse(APP.appInfo()); } catch (e) { return {}; } })();
  const ub = $('bUpd'); ub.hidden = false;
  $('verTx').textContent = (info.versionName || '-') + ' (앱)';
  $('updMsg').textContent = '확인 전';
  let upd = null;
  const newer = () => upd && !upd.error && upd.latest > (info.versionCode || 0);
  const showUpd = () => {
    $('updProg').hidden = true;
    if (!upd) { $('updMsg').textContent = '확인 중…'; $('updGo').hidden = true; $('updNotes').textContent = ''; return; }
    if (upd.error) { $('updMsg').textContent = '확인하지 못했어요'; $('updNotes').textContent = upd.error; $('updGo').hidden = true; return; }
    $('updMsg').textContent = newer() ? '새 버전 ' + (upd.latestName || upd.latest) + ' 있음' : '최신 버전이에요';
    $('updNotes').textContent = newer() ? (upd.notes || '') : '';
    $('updGo').hidden = !newer() || !upd.url;
  };
  window.__appUpdate = r => { upd = r; showUpd(); $('bSet').classList.toggle('dot', newer()); if (newer() && r.quiet) toast('새 버전이 나왔어요. 오른쪽 위 설정에서 업데이트하세요.', 4000); };
  window.__appProgress = (p, msg) => { $('setModal').hidden = false; $('updProg').hidden = false; $('updBar').style.width = Math.round(p * 100) + '%'; $('updMsg').textContent = msg || ('내려받는 중… ' + Math.round(p * 100) + '%'); };
  ub.onclick = () => { upd = null; showUpd(); APP.checkUpdate(false); };
  $('updGo').onclick = () => { if (upd && upd.url) { $('updGo').hidden = true; APP.downloadUpdate(upd.url); } };
  setTimeout(() => { try { APP.checkUpdate(true); } catch (e) {} }, 2500);
  setTimeout(() => { try { const n = APP.pendingName(); if (n) openPending(n); } catch (e) {} }, 300);
}
window.__e3mf = { autoRun: () => autoRun(), autoState: () => ({ rev, savedRev, autoOn }), cloud: { put: (n, b) => cloudPut(n, b), get: k => cloudGet(k), key: n => keyOf(n), list: () => cloudList() }, S, openFile, loadZip, save, select, setTool, pick, camera, renderer, scene, dab, fillAt, doCut, applyWorldLinear, deliver };
renderSlots(); updateCur();
{ const sp = $('splash'), t0 = performance.now(); const hide = () => { sp.classList.add('out'); setTimeout(() => sp.remove(), 600); }; setTimeout(hide, Math.max(0, (APP ? 1300 : 700) - (performance.now() - t0))); }
// ---------------- 아이패드(사파리) 웹 앱 ----------------
if (IOS) {
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
  let lastTouch = 0;
  document.addEventListener('touchend', e => { const t = Date.now(); if (t - lastTouch < 320 && !e.target.closest('input,textarea,select')) e.preventDefault(); lastTouch = t; }, { passive: false });
  if (!APP && !window.claude && !STANDALONE) {
    let shown = false; try { shown = localStorage.getItem('bodam-a2hs') === '1'; } catch (e) {}
    if (!shown) setTimeout(() => { toast('공유 버튼 → ‘홈 화면에 추가’를 누르면 전체화면 앱처럼 쓸 수 있어요', 6500); try { localStorage.setItem('bodam-a2hs', '1'); } catch (e) {} }, 2500);
  }
}
// 인터넷이 없어도 열리게 (PC용 웹·아이패드 홈 화면 앱)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !APP && !window.claude && !/\/dist\//.test(location.pathname)) {
  const reg = () => navigator.serviceWorker.register('sw.js').catch(() => {});
  if (document.readyState === 'complete') reg(); else addEventListener('load', reg);
}
}
