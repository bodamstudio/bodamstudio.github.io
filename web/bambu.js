/* Bambu Studio 프로젝트 3MF 작성기 — X2D 0.4, 고품질 공정, PLA Basic/Matte 슬롯, 플레이트 배치 */
(function (root) {
  'use strict';
  var BED = 256, STRIDE = BED * 1.2; // Bambu 플레이트 간격 (LOGICAL_PART_PLATE_GAP = 1/5)

  function rgb(h) { h = h.replace('#', ''); return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255]; }
  function hsv(c) {
    var r = c[0], g = c[1], b = c[2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) { if (mx === r) h = 60 * (((g - b) / d) % 6); else if (mx === g) h = 60 * ((b - r) / d + 2); else h = 60 * ((r - g) / d + 4); }
    if (h < 0) h += 360;
    return [h, mx ? d / mx : 0, mx];
  }
  // Bambu Studio FlushVolCalc 공식 기반 + 품질 우선 여유분
  function flush(fromHex, toHex) {
    var a = rgb(fromHex), b = rgb(toHex), A = hsv(a), B = hsv(b);
    var r1 = A[0] * Math.PI / 180, r2 = B[0] * Math.PI / 180;
    var dx = Math.cos(r1) * A[1] * A[2] - Math.cos(r2) * B[1] * B[2], dy = Math.sin(r1) * A[1] * A[2] - Math.sin(r2) * B[1] * B[2];
    var hs = Math.min(1.2, Math.hypot(dx, dy));
    var L = function (c) { return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; }, lf = L(a), lt = L(b), lumi;
    if (lt >= lf) lumi = Math.pow(lt - lf, 0.7) * 560 * 1.5;
    else { lumi = (lf - lt) * 80 * 1.3; hs = Math.min(0.67 * B[2] + 0.33 * A[2], hs); }
    var h = 230 * hs, v = Math.sqrt(h * h + lumi * lumi + h * lumi); // 120° 끼인각
    return Math.round(Math.min(900, Math.max(90, v + 40)));
  }

  function projectConfig(data, opt) {
    var c = JSON.parse(JSON.stringify(data.template));
    var q = data.quality[opt.quality];
    Object.keys(q).forEach(function (k) { c[k] = q[k]; });
    if (opt.ironing) { c.ironing_type = 'top'; c.different_settings_to_system[0] = 'ironing_type'; }
    // 필라멘트 3개 이상: 필라멘트별 배열만 1번 필라멘트 값을 복사해 늘림 (노즐별 배열은 그대로)
    var n0 = 2, n = opt.slots.length;
    if (n > n0) {
      var FK = {}; (data.filkeys || []).forEach(function (k) { FK[k] = 1; });
      Object.keys(c).forEach(function (k) {
        var v = c[k]; if (!Array.isArray(v) || k === 'filament_map_2' || k === 'flush_volumes_matrix' || k === 'different_settings_to_system') return;
        if (!(FK[k] || k.indexOf('filament_') === 0)) return;
        var per = v.length / n0; if (per !== Math.floor(per) || per < 1) return;
        for (var i = n0; i < n; i++) for (var j = 0; j < per; j++) v.push(k === 'filament_self_index' ? String(i + 1) : v[j]);
      });
      var d = c.different_settings_to_system; c.different_settings_to_system = [d[0]].concat(new Array(n).fill('')).concat([d[d.length - 1]]);
    }
    if (opt.supports) { c.enable_support = '1'; c.support_type = 'normal(auto)'; c.support_interface_top_layers = '3'; c.support_interface_spacing = '0.2'; c.different_settings_to_system[0] = (c.different_settings_to_system[0] ? c.different_settings_to_system[0] + ';' : '') + 'enable_support;support_type;support_interface_top_layers;support_interface_spacing'; }
    opt.slots.forEach(function (s, i) {
      var m = data.materials[s.line];
      Object.keys(m).forEach(function (k) {
        var v = m[k];
        var per = c[k].length / opt.slots.length;
        if (per === 6 && v.length === 6) for (var j = 0; j < 6; j++) c[k][i * 6 + j] = v[j];
        else if (per === 1) c[k][i] = v[0];
      });
      c.filament_colour[i] = s.hex + 'FF';
      c.filament_multi_colour[i] = s.hex + 'FF';
    });
    var n = opt.slots.length, mat = [];
    for (var nz = 0; nz < 2; nz++) for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) mat.push(i === j ? '0' : String(flush(opt.slots[i].hex, opt.slots[j].hex)));
    c.flush_volumes_matrix = mat;
    var wx = [], wy = [];
    for (var p = 0; p < opt.plates; p++) { wx.push(String(opt.tower[0])); wy.push(String(opt.tower[1])); }
    c.wipe_tower_x = wx; c.wipe_tower_y = wy;
    return c;
  }

  // 판 위 배치: 오른쪽 위 프라임 타워 자리(x>158, y>196)를 비우고 선반식 first-fit으로 채움
  function arrange(items, gap) {
    gap = gap || 5;
    var X0 = 8, X1 = BED - 8, YT = BED - 8, Y0 = 8, TX = 156, TY = 194;
    var plates = [], cur = null;
    function newPlate() { cur = { rows: [], list: [] }; plates.push(cur); }
    function rowLimit(top) { return top > TY ? TX : X1; }
    function tryPlace(P, it, k) {
      for (var r = 0; r < P.rows.length; r++) {
        var R = P.rows[r];
        if (it.h <= R.h + 0.01 && R.x + it.w <= rowLimit(R.top)) { P.list.push({ k: k, cx: R.x + it.w / 2, cy: R.top - it.h / 2 }); R.x += it.w + gap; return true; }
      }
      var top = P.rows.length ? P.rows[P.rows.length - 1].top - P.rows[P.rows.length - 1].h - gap : YT;
      if (X0 + it.w > rowLimit(top)) top = Math.min(top, TY); // 타워 옆이 좁으면 타워 아래 줄로
      if (top - it.h < Y0) return false;
      var R2 = { top: top, h: it.h, x: X0 + it.w + gap };
      P.rows.push(R2); P.list.push({ k: k, cx: X0 + it.w / 2, cy: top - it.h / 2 });
      return true;
    }
    items.forEach(function (it, k) {
      if (it.w > X1 - X0 || it.h > TY - Y0) { newPlate(); cur.list.push({ k: k, cx: BED / 2, cy: BED / 2 - 20 }); cur = null; return; }
      if (!cur || !tryPlace(cur, it, k)) { newPlate(); tryPlace(cur, it, k); }
    });
    plates = plates.map(function (P) { return P.list; });
    // 1개면 판 중앙(타워 피해서 약간 아래)
    if (items.length === 1) { plates[0][0].cx = BED / 2; plates[0][0].cy = Math.min(BED / 2, TY - items[0].h / 2 - 6); }
    return plates;
  }

  function n6(x) { return (Math.round(x * 1e5) / 1e5).toString(); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  var NS = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"';
  function uuid(a, b) { var h = ('00000000' + a.toString(16)).slice(-8); return h + '-' + ('0000' + (b || 0).toString(16)).slice(-4) + '-4c03-9d28-80fed5dfa1dc'; }

  /* objs: [{name, res}]  opt: {data, quality, ironing, slots:[{line,hex}], thumbs:{plate_1:Uint8Array,...}, title} */
  function project(JSZip, objs, opt) {
    var zip = new JSZip();
    var plates = arrange(objs.map(function (o) { return { w: o.res.width, h: o.res.height }; }));
    var cols = Math.round(Math.sqrt(plates.length)); if (Math.sqrt(plates.length) > cols) cols++;
    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n <Default Extension="png" ContentType="image/png"/>\n <Default Extension="gcode" ContentType="text/x.gcode"/>\n</Types>');
    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n' +
      (opt.thumbs && opt.thumbs.plate_1 ? ' <Relationship Target="/Metadata/plate_1.png" Id="rel-2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>\n <Relationship Target="/Metadata/plate_1.png" Id="rel-4" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-middle"/>\n <Relationship Target="/Metadata/plate_1_small.png" Id="rel-5" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-small"/>\n' : '') +
      '</Relationships>');
    var id = 1, resXml = [], buildXml = [], rels = [], cfgObj = [], plateOf = {}, posOf = {};
    plates.forEach(function (p, pi) { p.forEach(function (e) { plateOf[e.k] = pi; posOf[e.k] = e; }); });
    objs.forEach(function (o, k) {
      var file = '/3D/Objects/object_' + (k + 1) + '.model', parts = [], comps = [], partCfg = [];
      o.res.parts.forEach(function (p) {
        var m = p.mesh, s = ['  <object id="' + id + '" p:UUID="' + uuid(id, 1) + '" type="model">\n   <mesh>\n    <vertices>\n'];
        for (var i = 0; i < m.v.length; i += 3) s.push('     <vertex x="' + n6(m.v[i]) + '" y="' + n6(m.v[i + 1]) + '" z="' + n6(m.v[i + 2]) + '"/>\n');
        s.push('    </vertices>\n    <triangles>\n');
        for (i = 0; i < m.f.length; i += 3) s.push('     <triangle v1="' + m.f[i] + '" v2="' + m.f[i + 1] + '" v3="' + m.f[i + 2] + '"/>\n');
        s.push('    </triangles>\n   </mesh>\n  </object>\n');
        parts.push(s.join(''));
        comps.push('    <component p:path="' + file + '" objectid="' + id + '" p:UUID="' + uuid(id, 2) + '" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>');
        partCfg.push('    <part id="' + id + '" subtype="normal_part">\n      <metadata key="name" value="' + esc(p.name) + '"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n      <metadata key="extruder" value="' + p.extruder + '"/>\n      <mesh_stat edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>');
        id++;
      });
      zip.file(file.slice(1), '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" ' + NS + '>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n' + parts.join('') + ' </resources>\n <build/>\n</model>\n');
      rels.push(' <Relationship Target="' + file + '" Id="rel-' + (k + 1) + '" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>');
      var oid = id++; o._oid = oid;
      resXml.push('  <object id="' + oid + '" p:UUID="' + uuid(oid, 3) + '" type="model">\n   <components>\n' + comps.join('\n') + '\n   </components>\n  </object>');
      var pi = plateOf[k], col = pi % cols, row = Math.floor(pi / cols), e = posOf[k];
      var tx = col * STRIDE + e.cx, ty = -row * STRIDE + e.cy;
      o._tr = '1 0 0 0 1 0 0 0 1 ' + n6(tx) + ' ' + n6(ty) + ' 0';
      buildXml.push('  <item objectid="' + oid + '" p:UUID="' + uuid(oid, 4) + '" transform="' + o._tr + '" printable="1"/>');
      cfgObj.push('  <object id="' + oid + '">\n    <metadata key="name" value="' + esc(o.name) + '"/>\n    <metadata key="extruder" value="1"/>\n' + partCfg.join('\n') + '\n  </object>');
    });
    zip.file('3D/_rels/3dmodel.model.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n' + rels.join('\n') + '\n</Relationships>');
    zip.file('3D/3dmodel.model', '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" ' + NS + '>\n <metadata name="Application">BambuStudio-02.08.01.55</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <metadata name="Title">' + esc(opt.title) + '</metadata>\n <metadata name="Thumbnail_Middle">/Metadata/plate_1.png</metadata>\n <metadata name="Thumbnail_Small">/Metadata/plate_1_small.png</metadata>\n <resources>\n' + resXml.join('\n') + '\n </resources>\n <build p:UUID="' + uuid(999, 5) + '">\n' + buildXml.join('\n') + '\n </build>\n</model>\n');
    var plateXml = plates.map(function (p, pi) {
      var th = opt.thumbs && opt.thumbs['plate_' + (pi + 1)] ? '    <metadata key="thumbnail_file" value="Metadata/plate_' + (pi + 1) + '.png"/>\n' : '';
      return '  <plate>\n    <metadata key="plater_id" value="' + (pi + 1) + '"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n' + th +
        p.map(function (e) { return '    <model_instance>\n      <metadata key="object_id" value="' + objs[e.k]._oid + '"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="' + (objs[e.k]._oid + 1000) + '"/>\n    </model_instance>'; }).join('\n') + '\n  </plate>';
    });
    var asm = objs.map(function (o) { return '   <assemble_item object_id="' + o._oid + '" instance_id="0" transform="' + o._tr + '" offset="0 0 0" />'; });
    zip.file('Metadata/model_settings.config', '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n' + cfgObj.join('\n') + '\n' + plateXml.join('\n') + '\n  <assemble>\n' + asm.join('\n') + '\n  </assemble>\n</config>\n');
    var cfg = projectConfig(opt.data, { quality: opt.quality, ironing: opt.ironing, supports: opt.supports, slots: opt.slots, plates: plates.length, tower: [164.864, 205.296] });
    zip.file('Metadata/project_settings.config', JSON.stringify(cfg, null, 4));
    if (opt.thumbs) Object.keys(opt.thumbs).forEach(function (k) { zip.file('Metadata/' + k + '.png', opt.thumbs[k]); });
    return { zip: zip, plates: plates.length };
  }

  // ---------- 출력 시간·필라멘트 추정 ----------
  function regionStats(paths, S) {
    var CL = root.ClipperLib || require('clipper-lib'), A = 0, P = 0, islands = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    paths.forEach(function (p) {
      var a = CL.Clipper.Area(p) / S / S; A += a; if (a > 0) islands++;
      for (var i = 0; i < p.length; i++) { var q = p[(i + 1) % p.length]; P += Math.hypot(q.X - p[i].X, q.Y - p[i].Y) / S; x0 = Math.min(x0, p[i].X); x1 = Math.max(x1, p[i].X); y0 = Math.min(y0, p[i].Y); y1 = Math.max(y1, p[i].Y); }
    });
    var minDim = Math.min(x1 - x0, y1 - y0) / S || 1;
    return { A: Math.abs(A), P: P, islands: islands, L: Math.max(0.8, Math.min(minDim * 1.25, 1.4 * 2 * Math.abs(A) / (P || 1))) };
  }
  function lineT(L, v, a) { var d = v * v / a; return L > d ? L / v + v / a : 2 * Math.sqrt(L / a); }
  function layerT(r, lh, kind, sp) { // kind: first | solid | top | sparse
    if (!r || r.A <= 0) return { t: 0, v: 0 };
    var wallT = r.P * 1.2 / sp.outer + Math.max(0, r.P - 0.9 * r.islands * 4) * 1.15 / sp.inner + r.islands * 0.25;
    if (kind === 'first') wallT = r.P * 2 * 1.15 / sp.first;
    var Ai = Math.max(0, r.A - r.P * 0.87), w = 0.42, fillV = kind === 'first' ? sp.firstFill : kind === 'top' ? sp.top : kind === 'solid' ? sp.solid : sp.sparse;
    var dens = kind === 'sparse' ? 0.15 : 1, n = Ai * dens / (w * r.L), fillT = n * (lineT(r.L, fillV, kind === 'top' ? 2000 : 5000) + 0.015);
    var vol = r.P * 0.87 * lh + Ai * lh * dens * (kind === 'sparse' ? 1.05 : 1);
    return { t: wallT + fillT + 0.6, v: vol };
  }
  function estimate(res, opt) {
    var g = res.geo, S = g.S, data = opt.data, L = parseFloat(opt.quality), q = data.quality[opt.quality], T = data.template;
    var gv = function (k, i) { var v = q[k] !== undefined ? q[k] : T[k]; return parseFloat(Array.isArray(v) ? v[i || 0] : v); };
    var spd = function (i) { return { outer: gv('outer_wall_speed', i), inner: gv('inner_wall_speed', i), top: gv('top_surface_speed', i), solid: gv('internal_solid_infill_speed', i), sparse: gv('sparse_infill_speed', i), first: gv('initial_layer_speed', i), firstFill: gv('initial_layer_infill_speed', i) }; };
    var sp1 = spd(0), sp2 = spd(3), TOPN = gv('top_shell_layers'), BOTN = gv('bottom_shell_layers');
    var rimR = g.rim && g.rim.length ? regionStats(g.rim, S) : null;
    var plate = regionStats(g.plate, S), top = regionStats(g.top, S), band = g.band ? regionStats(g.band, S) : null;
    var FIRST = 0.2, nTop = Math.round(g.raise / L), nBaseAll = Math.round((g.base - FIRST) / L) + 1;
    var nLower = g.inlay ? nBaseAll - nTop : nBaseAll, t = 0, vol1 = 0, vol2 = 0, vol3 = 0, VX = {}, layers = 0, switches = 0;
    var nBack = g.back ? Math.round((g.backDepth - FIRST) / L) + 1 : 0, backR = g.back && g.back.length ? regionStats(g.back, S) : null, bRimR = g.backRim && g.backRim.length ? regionStats(g.backRim, S) : null, backBandR = g.back ? regionStats(g.backBand, S) : null;
    var zoL = g.backRaised ? nBack : 0;
    for (var bi = 0; bi < zoL; bi++) { // 튀어나온 뒷면: 뒷면 글자 + 판 아래 서포트
      var lb = bi ? L : FIRST, rb1 = layerT(backR, lb, bi === 0 ? 'first' : 'solid', sp2), rs = layerT(backBandR, lb, 'sparse', sp1), rr = layerT(bRimR, lb, bi === 0 ? 'first' : 'solid', sp2);
      t += rb1.t + rs.t * 0.9 + rr.t; vol2 += rb1.v; VX[g.backRimExt] = (VX[g.backRimExt] || 0) + rr.v; if (bRimR) switches++; layers++;
    }
    if (g.backRaised) { switches += 1; nBack = 0; }
    for (var i = 0; i < nLower; i++) {
      var lh = (i || zoL) ? L : FIRST, fromTop = (g.inlay ? nBaseAll : nLower) - i;
      var kind = i === 0 ? (zoL ? 'solid' : 'first') : i < BOTN ? 'solid' : fromTop <= TOPN ? (fromTop === 1 && !g.inlay ? 'top' : 'solid') : 'sparse';
      if (i < nBack) {
        var ra = layerT(backBandR, lh, kind, sp1), rb = layerT(backR, lh, i === 0 ? 'first' : 'solid', sp2), rr2 = layerT(bRimR, lh, i === 0 ? 'first' : 'solid', sp2);
        t += ra.t + rb.t + rr2.t; vol1 += ra.v; vol2 += rb.v; VX[g.backRimExt] = (VX[g.backRimExt] || 0) + rr2.v; switches += bRimR && backR ? 2 : 1;
      } else { var r = layerT(plate, lh, kind, sp1); t += r.t; vol1 += r.v; }
      layers++;
    }
    for (var j = 0; j < nTop; j++) {
      var last = j === nTop - 1, r2 = layerT(top, L, last ? 'top' : 'solid', sp2); t += r2.t; vol2 += r2.v;
      if (rimR) { var r4 = layerT(rimR, L, last ? 'top' : 'solid', sp1); t += r4.t; VX[g.rimExt] = (VX[g.rimExt] || 0) + r4.v; switches++; }
      if (g.inlay) { var r3 = layerT(band, L, last ? 'top' : 'solid', sp1); t += r3.t; vol1 += r3.v; switches++; }
      layers++;
    }
    if (!g.inlay) switches += 1;
    var lastSwitchLayer = g.inlay ? layers : nLower + 1;
    // 프라임 타워(마지막 색 전환 층까지 매 층) + 노즐 전환
    var towerT = lastSwitchLayer * 3.5, towerVol = lastSwitchLayer * 60 * 0.45 * 2 * L * 1.2;
    var dualSwitchT = switches * 14, dualPurge = switches * 45;
    var ncol = res.colors || 2; if (ncol > 2) dualSwitchT += (ncol - 2) * (70 + 300 / 12); // 3색 이상은 노즐 2개라 AMS 교체 필요
    var fl = opt.flush || [300, 300], singleSwitchT = switches * (29 + 29 + 12) + (switches > 1 ? Math.ceil(switches / 2) * fl[0] + Math.floor(switches / 2) * fl[1] : fl[0]) / 12;
    var prep = 260 + 30, cal = opt.factor || 1;
    var printT = (t + towerT) * cal;
    var dens = opt.density || [1.26, 1.26];
    return {
      dual: prep + printT + dualSwitchT, single: prep + printT + singleSwitchT, prep: prep, layers: layers, switches: switches,
      g1: (vol1 + (VX[1] || 0)) * dens[0] / 1000, g2: (vol2 + (VX[2] || 0)) * dens[1] / 1000, g3: (VX[3] || 0) * (dens[2] || 1.26) / 1000, g4: (VX[4] || 0) * (dens[3] || 1.26) / 1000, waste: (towerVol + dualPurge) * 1.26 / 1000,
      wasteSingle: (towerVol + (switches > 1 ? switches / 2 * (fl[0] + fl[1]) : fl[0])) * 1.26 / 1000, raw: t + towerT
    };
  }

  var api = { estimate: estimate, project: project, flush: flush, arrange: arrange, projectConfig: projectConfig };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BambuProject = api;
})(typeof window !== 'undefined' ? window : globalThis);
