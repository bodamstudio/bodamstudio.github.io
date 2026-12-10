/* 로고 이미지(PNG/JPG/SVG) → 매끈한 외곽선 다각형 (마칭 스퀘어 + 서브픽셀 보간 + 단순화) */
(function (root) {
  'use strict';
  function otsu(hist, total) {
    var sum = 0, i; for (i = 0; i < 256; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, best = 0, th = 128;
    for (i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue; var wF = total - wB; if (!wF) break;
      sumB += i * hist[i]; var mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; th = i; }
    }
    return th;
  }
  // field: Float32Array (W×H), 값이 level보다 크면 로고
  function march(field, W, H, level) {
    var segs = new Map(), P = [], pid = new Map();
    function pt(key, x, y) { var k = pid.get(key); if (k === undefined) { k = P.length; P.push([x, y]); pid.set(key, k); } return k; }
    function v(x, y) { return field[y * W + x]; }
    function eh(x, y) { var a = v(x, y), b = v(x + 1, y); return pt(((y * (W + 1) + x) * 2), x + (level - a) / (b - a), y); }
    function ev(x, y) { var a = v(x, y), b = v(x, y + 1); return pt(((y * (W + 1) + x) * 2 + 1), x, y + (level - a) / (b - a)); }
    var adj = [];
    function link(a, b) { (adj[a] = adj[a] || []).push(b); (adj[b] = adj[b] || []).push(a); }
    for (var y = 0; y < H - 1; y++) for (var x = 0; x < W - 1; x++) {
      var tl = v(x, y) > level, tr = v(x + 1, y) > level, br = v(x + 1, y + 1) > level, bl = v(x, y + 1) > level;
      var c = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (c === 0 || c === 15) continue;
      var T = function () { return eh(x, y); }, B = function () { return eh(x, y + 1); }, L = function () { return ev(x, y); }, R = function () { return ev(x + 1, y); };
      switch (c) {
        case 1: case 14: link(L(), B()); break;
        case 2: case 13: link(B(), R()); break;
        case 3: case 12: link(L(), R()); break;
        case 4: case 11: link(T(), R()); break;
        case 6: case 9: link(T(), B()); break;
        case 7: case 8: link(L(), T()); break;
        case 5: case 10:
          var ctr = (v(x, y) + v(x + 1, y) + v(x + 1, y + 1) + v(x, y + 1)) / 4 > level;
          if ((c === 5) === ctr) { link(L(), T()); link(B(), R()); } else { link(T(), R()); link(L(), B()); }
          break;
      }
    }
    var used = new Uint8Array(P.length), loops = [];
    for (var s = 0; s < P.length; s++) {
      if (used[s] || !adj[s]) continue;
      var loop = [], cur = s, prev = -1;
      while (cur !== undefined && !used[cur]) {
        used[cur] = 1; loop.push(P[cur]);
        var n = adj[cur], nx = n[0] !== prev ? n[0] : n[1];
        if (n.length < 2 && n[0] === prev) break;
        prev = cur; cur = nx;
      }
      if (loop.length >= 3) loops.push(loop);
    }
    return loops;
  }
  function dp(pts, tol) { // Douglas–Peucker (닫힌 선)
    if (pts.length < 8) return pts;
    var keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1;
    var mid = Math.floor(pts.length / 2); keep[mid] = 1;
    var stack = [[0, mid], [mid, pts.length - 1]];
    while (stack.length) {
      var r = stack.pop(), a = pts[r[0]], b = pts[r[1]], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9, md = 0, mi = -1;
      for (var i = r[0] + 1; i < r[1]; i++) { var d = Math.abs((pts[i][0] - a[0]) * dy - (pts[i][1] - a[1]) * dx) / L; if (d > md) { md = d; mi = i; } }
      if (md > tol && mi > 0) { keep[mi] = 1; stack.push([r[0], mi], [mi, r[1]]); }
    }
    return pts.filter(function (_, i) { return keep[i]; });
  }

  /* img: HTMLImageElement 또는 ImageBitmap. opt: {mode:'auto'|'alpha'|'dark'|'light', level:0~1 또는 null(자동)} */
  function trace(img, opt) {
    var iw = img.naturalWidth || img.width || 1000, ih = img.naturalHeight || img.height || 1000;
    var MAX = opt.max || 900, sc = MAX / Math.max(iw, ih), W = Math.round(iw * sc), H = Math.round(ih * sc), PAD = 2;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var cx = cv.getContext('2d'); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(img, 0, 0, W, H);
    var d = cx.getImageData(0, 0, W, H).data, n = W * H, i;
    var transp = 0, opaque = 0; for (i = 0; i < n; i++) { var a = d[i * 4 + 3]; if (a < 20) transp++; else if (a > 235) opaque++; }
    var hasAlpha = transp > n * 0.03 && opaque > n * 0.01;
    var mode = opt.mode === 'auto' ? (hasAlpha ? 'alpha' : 'dark') : opt.mode;
    if (opt.mode === 'auto' && hasAlpha) { // 불투명 부분 안에 흰색 디테일과 진한 색이 섞여 있으면 '어두운 부분' 방식이 정확
      var lt = 0, dk = 0, op = 0;
      for (i = 0; i < n; i++) if (d[i * 4 + 3] > 200) { op++; var LL = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255; if (LL > 0.9) lt++; else if (LL < 0.6) dk++; }
      if (lt > op * 0.08 && dk > op * 0.08) mode = 'dark';
    }
    var FW = W + PAD * 2, FH = H + PAD * 2, f = new Float32Array(FW * FH), hist = new Array(256).fill(0), lum = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var al = d[i * 4 + 3] / 255, L = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
      L = L * al + (1 - al); // 흰 배경 위에 합성
      lum[i] = L; hist[Math.round(L * 255)]++;
    }
    var level, autoLevel;
    if (mode === 'alpha') { autoLevel = 0.5; for (i = 0; i < n; i++) { var y0 = Math.floor(i / W), x0 = i % W; f[(y0 + PAD) * FW + x0 + PAD] = d[i * 4 + 3] / 255; } }
    else {
      autoLevel = otsu(hist, n) / 255;
      var inv = mode === 'light';
      for (i = 0; i < n; i++) { var y1 = Math.floor(i / W), x1 = i % W; f[(y1 + PAD) * FW + x1 + PAD] = inv ? lum[i] : 1 - lum[i]; }
      if (!inv) autoLevel = 1 - autoLevel;
    }
    level = opt.level == null ? autoLevel : opt.level;
    level = Math.min(0.98, Math.max(0.02, level));
    // 테두리 쪽이 대부분 로고로 잡히면(색 배경 위 흰 로고 등) 반대 방식으로 다시 인식
    if (opt.mode === 'auto' && mode !== 'alpha') {
      var edge = 0, cnt = 0;
      for (var x = 0; x < W; x++) { edge += f[PAD * FW + x + PAD] > level; edge += f[(PAD + H - 1) * FW + x + PAD] > level; cnt += 2; }
      for (var y2 = 0; y2 < H; y2++) { edge += f[(y2 + PAD) * FW + PAD] > level; edge += f[(y2 + PAD) * FW + PAD + W - 1] > level; cnt += 2; }
      if (edge / cnt > 0.6) { var r2 = trace(img, { mode: mode === 'dark' ? 'light' : 'dark', level: opt.level }); r2.flipped = true; return r2; }
    }
    var flipped = false;
    var loops = march(f, FW, FH, level).map(function (l) { return dp(l, 0.3); }).filter(function (l) { return l.length >= 3; });
    var x0b = Infinity, y0b = Infinity, x1b = -Infinity, y1b = -Infinity;
    loops.forEach(function (l) { l.forEach(function (p) { x0b = Math.min(x0b, p[0]); x1b = Math.max(x1b, p[0]); y0b = Math.min(y0b, p[1]); y1b = Math.max(y1b, p[1]); }); });
    if (!loops.length) return { loops: [], aspect: 1, mode: mode, level: level, autoLevel: autoLevel, flipped: flipped, empty: true };
    var h = y1b - y0b, w = x1b - x0b, mx = (x0b + x1b) / 2, my = (y0b + y1b) / 2;
    var norm = loops.map(function (l) { return l.map(function (p) { return [(p[0] - mx) / h, -(p[1] - my) / h]; }); });
    return { loops: norm, aspect: w / h, mode: mode, level: level, autoLevel: autoLevel, flipped: flipped, px: Math.max(w, h) };
  }
  root.LogoTrace = { trace: trace };
})(window);
