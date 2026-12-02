/*
 * Sanal Tarım Bahçem – üç boyutlu sera sahnesi (WebGL, three.js yerel kopyası)
 * - Masa, saksılar, toprak, cetveller ve ışık gerçek 3D nesnelerdir; bitkiler hazırlanmış gelişim
 *   görsellerinden oluşturulan ve kameraya dönen panolardır (gövde tabanı toprağa sabitlenir).
 * - Kamera: hazır açılar (önden, yandan, üstten, gelişim), sürükleyerek döndürme, tekerlek/iki parmakla
 *   yakınlaştırma. Sınırlar, sahnenin dışına çıkılmayacak biçimde ayarlanmıştır.
 * - Yalnızca bir şey değiştiğinde çizer (etkileşimli tahtalarda işlemciyi yormaz).
 * - WebGL yoksa create() null döner; uygulama iki boyutlu görünümle çalışmayı sürdürür.
 * Birim: santimetre. Masa yüzeyi y = 0.
 */
(function (root) {
  'use strict';
  var T = root.THREE, TX = root.STBTextures;

  var STAGE_W = 1920, STAGE_H = 1080;
  var POT_X = [-37, 0, 37];
  var POT_H = 14.6, RIM_R = 9.1, SOIL_Y = 12.3, SOIL_R = 7.75, INNER_RIM_R = 8.05;
  var PLANT_CANVAS = 29.5;                 // bitki görselinin tuvali (cm); 2B sürümdeki 430 px'e karşılık gelir
  var RULER_H = 30;
  var DEG = Math.PI / 180;

  var PRESETS = {
    front:  { az: 0,   el: 15, r: 138, tx: 0,  ty: 19.7, tz: 0 },
    growth: { az: 0,   el: 11, r: 150, tx: 20, ty: 25, tz: 0 },
    side:   { az: 38,  el: 20, r: 128, tx: 0,  ty: 18, tz: 0 },
    top:    { az: 0,   el: 50, r: 125, tx: 0,  ty: 12, tz: 6 }
  };
  var LIMITS = { az: [-55, 55], el: [4, 52], r: [45, 200] };

  function webglOK() {
    try {
      var c = document.createElement('canvas');
      return !!(root.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch (e) { return false; }
  }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function create(stage, opts) {
    opts = opts || {};
    if (!T || !TX || !webglOK()) return null;
    var renderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' });
    } catch (e) { return null; }

    var canvas = renderer.domElement;
    canvas.className = 'view3d';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.width = STAGE_W + 'px'; canvas.style.height = STAGE_H + 'px';
    if (opts.after && opts.after.parentNode) opts.after.parentNode.insertBefore(canvas, opts.after.nextSibling); else stage.insertBefore(canvas, stage.firstChild);

    renderer.autoClear = false;
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;

    var scene = new T.Scene();
    scene.background = new T.Color('#c9b48d');
    var camera = new T.PerspectiveCamera(30, STAGE_W / STAGE_H, 5, 1500);

    var dirty = true, tweens = [], visible = true, listeners = [];
    var maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;

    /* ---------- Dokular ---------- */
    var loader = new T.TextureLoader();
    var pending = 0;
    function tex(key, cfg) {
      pending++;
      var t = loader.load(TX[key], function () { pending--; dirty = true; kick(); if (!pending && opts.onReady) opts.onReady(); },
        undefined, function () { pending--; dirty = true; kick(); });
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = Math.min(4, maxAniso);
      if (cfg && cfg.repeat) { t.wrapS = t.wrapT = cfg.mirror ? T.MirroredRepeatWrapping : T.RepeatWrapping; t.repeat.set(cfg.repeat[0], cfg.repeat[1]); }
      return t;
    }

    /* ---------- Işık ---------- */
    var hemi = new T.HemisphereLight(0xfff3dc, 0x7a5636, 1.55);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xfff0d6, 2.1);
    sun.position.set(-70, 140, 90);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    var sc = sun.shadow.camera; sc.left = -95; sc.right = 95; sc.top = 70; sc.bottom = -60; sc.near = 20; sc.far = 400;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4; sun.shadow.radius = 4;
    scene.add(sun);
    var fill = new T.DirectionalLight(0xe8f2ff, 0.45);
    fill.position.set(80, 60, 120);
    scene.add(fill);

    /* ---------- Sera arka planı (hazırlanmış sera görseli, kavisli perde) ---------- */
    var span = 165 * DEG, BR = 235;
    var bdTex = tex('backdrop');
    bdTex.wrapS = T.RepeatWrapping; bdTex.repeat.x = -1; bdTex.offset.x = 1;   // içten bakıldığında ayna görüntüsü olmasın
    var bdH = (span * BR) / (1600 / 650);
    var backdrop = new T.Mesh(new T.CylinderGeometry(BR, BR, bdH, 64, 1, true, Math.PI - span / 2, span),
      new T.MeshBasicMaterial({ map: bdTex, side: T.BackSide, toneMapped: false }));
    backdrop.position.set(0, -78 + bdH / 2, 0);
    scene.add(backdrop);

    /* ---------- Zemin ve masa ---------- */
    var floor = new T.Mesh(new T.PlaneGeometry(900, 900), new T.MeshStandardMaterial({ map: tex('panel', { repeat: [14, 28] }), color: 0x9a7452, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -78; floor.receiveShadow = true;
    scene.add(floor);

    var woodTop = tex('wood', { repeat: [1, 1] });
    var woodSide = tex('wood', { repeat: [1, 0.12] });
    var topMat = new T.MeshStandardMaterial({ map: woodTop, roughness: 0.72, metalness: 0, color: 0xd8bc98 });
    var sideMat = new T.MeshStandardMaterial({ map: woodSide, roughness: 0.8, color: 0xd9b48c });
    var table = new T.Mesh(new T.BoxGeometry(170, 4.5, 66), [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    table.position.set(0, -2.25, 0); table.receiveShadow = true; table.castShadow = true;
    scene.add(table);
    var apron = new T.Mesh(new T.BoxGeometry(160, 8, 58), sideMat);
    apron.position.set(0, -8.5, 0); scene.add(apron);
    var legMat = new T.MeshStandardMaterial({ map: woodSide, roughness: 0.85, color: 0xc89a6c });
    [[-78, -27], [78, -27], [-78, 27], [78, 27]].forEach(function (p) {
      var leg = new T.Mesh(new T.BoxGeometry(6, 74, 6), legMat);
      leg.position.set(p[0], -41, p[1]); leg.castShadow = true; scene.add(leg);
    });

    /* ---------- Saksılar ---------- */
    var potTex = tex('pot', { repeat: [6, 1], mirror: true });
    var potMat = new T.MeshStandardMaterial({ map: potTex, roughness: 0.88, color: 0xffffff });
    var innerMat = new T.MeshStandardMaterial({ color: 0x8a4424, roughness: 1, side: T.DoubleSide });
    var soilTex = tex('soil', { repeat: [2, 2] });
    var profile = [
      [0, 0], [6.2, 0], [6.35, 0.35], [8.15, 11.4], [8.25, 11.5], [9.0, 11.6], [9.15, 12.0], [9.15, 14.2], [9.0, 14.6], [8.6, 14.65], [INNER_RIM_R, 14.4]
    ].map(function (p) { return new T.Vector2(p[0], p[1]); });
    var innerProfile = [[INNER_RIM_R, 14.4], [7.75, 12.0], [5.9, 1.1], [0, 1.1]].map(function (p) { return new T.Vector2(p[0], p[1]); });
    var potGeo = new T.LatheGeometry(profile, 56);
    var innerGeo = new T.LatheGeometry(innerProfile, 56);

    // Saksı tabağı: fazla verilen su tabakta birikir.
    var saucerGeo = new T.LatheGeometry([[0, 0], [9.6, 0], [10.6, 0.25], [11.0, 1.7], [10.75, 1.85], [10.3, 0.55], [0, 0.55]].map(function (p) { return new T.Vector2(p[0], p[1]); }), 56);
    var saucerMat = new T.MeshStandardMaterial({ map: potTex, roughness: 0.9, color: 0xe8c4ac });
    var puddleGeo = new T.CircleGeometry(10.35, 48);
    var rulerTex = makeRulerTexture();
    var rulerMat = [new T.MeshStandardMaterial({ color: 0xe9d39a }), new T.MeshStandardMaterial({ color: 0xe9d39a }),
      new T.MeshStandardMaterial({ color: 0xe9d39a }), new T.MeshStandardMaterial({ color: 0xe9d39a }),
      new T.MeshStandardMaterial({ map: rulerTex, roughness: 0.6 }), new T.MeshStandardMaterial({ color: 0xe9d39a })];
    var markerMat = new T.MeshStandardMaterial({ color: 0xffc928, emissive: 0x6b4a00, roughness: 0.4 });

    var pots = POT_X.map(function (x, i) {
      var g = new T.Group(); g.position.set(x, 0, 0); scene.add(g);
      var body = new T.Mesh(potGeo, potMat.clone()); body.castShadow = true; body.receiveShadow = true; body.userData.pot = i; g.add(body);
      var inner = new T.Mesh(innerGeo, innerMat); inner.receiveShadow = true; g.add(inner);
      var soilMat = new T.MeshStandardMaterial({ map: soilTex, roughness: 1, color: 0xffffff });
      var soil = new T.Mesh(new T.CircleGeometry(SOIL_R, 48), soilMat);
      soil.rotation.x = -Math.PI / 2; soil.position.y = SOIL_Y; soil.receiveShadow = true; soil.visible = false; g.add(soil);
      var mound = new T.Mesh(new T.SphereGeometry(1.5, 20, 12), new T.MeshStandardMaterial({ color: 0x4a2e18, roughness: 1 }));
      mound.scale.set(1.25, 0.45, 1); mound.position.set(0, SOIL_Y, 0); mound.visible = false; mound.castShadow = true; g.add(mound);
      var ruler = new T.Mesh(new T.BoxGeometry(2.2, RULER_H, 0.35), rulerMat);
      ruler.position.set(6.8, SOIL_Y - 1.2 + RULER_H / 2, -3.6); ruler.castShadow = true; ruler.visible = false; g.add(ruler);
      var marker = new T.Mesh(new T.BoxGeometry(7.6, 0.32, 0.32), markerMat);
      marker.position.set(3.2, SOIL_Y, -1.8); marker.visible = false; g.add(marker);
      var plantGroup = new T.Group(); plantGroup.position.set(0, SOIL_Y - 0.25, 0); g.add(plantGroup);
      var saucer = new T.Mesh(saucerGeo, saucerMat); saucer.position.y = -0.3; saucer.receiveShadow = true; saucer.castShadow = true; g.add(saucer);
      var puddle = new T.Mesh(puddleGeo, new T.MeshStandardMaterial({ color: 0x2f86d6, emissive: 0x0b3d70, emissiveIntensity: 0.6, transparent: true, opacity: 0, roughness: 0.3, metalness: 0, depthWrite: false }));
      puddle.rotation.x = -Math.PI / 2; puddle.position.y = 0.32; puddle.visible = false; g.add(puddle);
      return { i: i, group: g, body: body, soil: soil, mound: mound, ruler: ruler, marker: marker, plantGroup: plantGroup, puddle: puddle, puddleK: 0, rulerOn: false,
        hasSoil: false, hasSeed: false, plant: null, plantKey: null, height: 0, moisture: 0, glow: false };
    });

    /* ---------- Bitki panoları ---------- */
    var plantTex = {}, plantGeo = {};
    function plantAssets(key, base) {
      if (!plantTex[key]) {
        plantTex[key] = tex(key);
        var g = new T.PlaneGeometry(PLANT_CANVAS, PLANT_CANVAS);
        // Gövde tabanı (görselde ölçülen oran) yerel orijine taşınır: ölçek ve dönüş bu noktaya göre yapılır.
        g.translate(-(base[0] - 0.5) * PLANT_CANVAS, -(0.5 - base[1]) * PLANT_CANVAS, 0);
        plantGeo[key] = g;
      }
      return { map: plantTex[key], geo: plantGeo[key] };
    }

    function makeRulerTexture() {
      var c = document.createElement('canvas'); c.width = 128; c.height = 1024;
      var x = c.getContext('2d');
      x.fillStyle = '#f3e2b0'; x.fillRect(0, 0, 128, 1024);
      x.fillStyle = '#3a2a18'; x.strokeStyle = '#3a2a18';
      var px = 1024 / RULER_H, zeroY = 1024 - 1.2 * px;   // 0 cm toprak yüzeyindedir
      x.font = 'bold 30px sans-serif'; x.textAlign = 'right'; x.textBaseline = 'middle';
      for (var cm = 0; cm <= 28; cm++) {
        var y = zeroY - cm * px;
        var len = cm % 5 === 0 ? 56 : 30;
        x.fillRect(0, y - 2, len, 4);
        if (cm % 5 === 0) x.fillText(String(cm), 122, y);
      }
      var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = Math.min(4, maxAniso);
      return t;
    }

    /* ---------- Kamera ---------- */
    var cam = { az: 0, el: 15, r: 138, tx: 0, ty: 19.7, tz: 0 };
    var presetName = 'front';
    function applyCam() {
      var a = cam.az * DEG, e = cam.el * DEG;
      camera.position.set(cam.tx + cam.r * Math.cos(e) * Math.sin(a), cam.ty + cam.r * Math.sin(e), cam.tz + cam.r * Math.cos(e) * Math.cos(a));
      camera.lookAt(cam.tx, cam.ty, cam.tz);
      camera.updateMatrixWorld();
      dirty = true; kick();
    }
    function tweenCam(to, ms, cb) {
      tweens = tweens.filter(function (t) { return t.kind !== 'cam'; });
      var from = { az: cam.az, el: cam.el, r: cam.r, tx: cam.tx, ty: cam.ty, tz: cam.tz };
      if (!ms) { Object.keys(to).forEach(function (k) { cam[k] = to[k]; }); applyCam(); if (cb) cb(); return; }
      tweens.push({ kind: 'cam', t0: now(), ms: ms, step: function (k) {
        var e = ease(k);
        Object.keys(to).forEach(function (n) { cam[n] = from[n] + (to[n] - from[n]) * e; });
        applyCam();
      }, done: cb });
      kick();
    }
    function setPreset(name, instant, cb) {
      var p = PRESETS[name]; if (!p) return;
      presetName = name;
      var d = Math.abs(cam.az - p.az) + Math.abs(cam.el - p.el) + Math.abs(cam.r - p.r) + Math.abs(cam.tx - p.tx) + Math.abs(cam.ty - p.ty);
      tweenCam({ az: p.az, el: p.el, r: p.r, tx: p.tx, ty: p.ty, tz: p.tz }, instant || d < 0.01 ? 0 : 750, cb);
    }
    function atPreset(name) {
      var p = PRESETS[name];
      return Math.abs(cam.az - p.az) < 0.05 && Math.abs(cam.el - p.el) < 0.05 && Math.abs(cam.r - p.r) < 0.05 &&
        Math.abs(cam.tx - p.tx) < 0.05 && Math.abs(cam.ty - p.ty) < 0.05 && Math.abs(cam.tz - p.tz) < 0.05 && !tweens.some(function (t) { return t.kind === 'cam'; });
    }
    function zoom(f, instant) {
      presetName = null;
      tweenCam({ r: clamp(cam.r * f, LIMITS.r[0], LIMITS.r[1]) }, instant ? 0 : 320);
    }
    function focusPot(i) {
      presetName = null;
      var h = pots[i].height;
      tweenCam({ tx: POT_X[i], ty: SOIL_Y + Math.max(4, h * 0.5), tz: 0, r: clamp(62 + h * 1.6, LIMITS.r[0], LIMITS.r[1]), el: 12, az: clamp(cam.az, -30, 30) }, 700);
    }

    /* ---------- Döndürme ve yakınlaştırma girişi ---------- */
    var pointers = {}, orbit = null, enabled = false, tapCb = null;
    function canInteract() { return enabled && visible && (!opts.canInteract || opts.canInteract()); }
    function stageXY(e) {
      var r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * STAGE_W / r.width, y: (e.clientY - r.top) * STAGE_H / r.height };
    }
    canvas.addEventListener('pointerdown', function (e) {
      if (!canInteract()) return;
      pointers[e.pointerId] = stageXY(e);
      try { canvas.setPointerCapture(e.pointerId); } catch (er) { /* */ }
      var ids = Object.keys(pointers);
      if (ids.length === 1) orbit = { x: pointers[ids[0]].x, y: pointers[ids[0]].y, moved: 0, start: { x: pointers[ids[0]].x, y: pointers[ids[0]].y } };
      else if (ids.length === 2) { orbit = { pinch: dist(), r: cam.r, moved: 99 }; }
    });
    function dist() { var p = Object.keys(pointers).map(function (k) { return pointers[k]; }); return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1; }
    canvas.addEventListener('pointermove', function (e) {
      if (!pointers[e.pointerId] || !orbit) return;
      pointers[e.pointerId] = stageXY(e);
      if (orbit.pinch) {
        cam.r = clamp(orbit.r * orbit.pinch / dist(), LIMITS.r[0], LIMITS.r[1]);
        presetName = null; applyCam(); return;
      }
      var p = pointers[e.pointerId];
      var dx = p.x - orbit.x, dy = p.y - orbit.y;
      orbit.x = p.x; orbit.y = p.y;
      orbit.moved += Math.abs(dx) + Math.abs(dy);
      if (orbit.moved < 10) return;
      tweens = tweens.filter(function (t) { return t.kind !== 'cam'; });
      cam.az = clamp(cam.az - dx * 0.12, LIMITS.az[0], LIMITS.az[1]);
      cam.el = clamp(cam.el + dy * 0.09, LIMITS.el[0], LIMITS.el[1]);
      presetName = null; applyCam();
    });
    function up(e) {
      if (!pointers[e.pointerId]) return;
      var wasTap = orbit && !orbit.pinch && orbit.moved < 10 && e.type === 'pointerup';
      var at = pointers[e.pointerId];
      delete pointers[e.pointerId];
      if (!Object.keys(pointers).length) orbit = null;
      else if (orbit && orbit.pinch) orbit = null;
      if (wasTap && tapCb) { var hit = pick(at); if (hit != null) tapCb(hit); }
    }
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    // Tekerlek: saksı etiketlerinin ve dokunma alanlarının üzerindeyken de çalışsın (sahnenin tamamı).
    stage.addEventListener('wheel', function (e) {
      if (!canInteract()) return;
      if (e.target.closest && e.target.closest('.notebook-page, .dialog-card, .graph-panel, .guide, .controls, .cam-panel, .day-track, .pot-controls')) return;
      e.preventDefault();
      cam.r = clamp(cam.r * (e.deltaY > 0 ? 1.08 : 0.92), LIMITS.r[0], LIMITS.r[1]);
      presetName = null; applyCam();
    }, { passive: false });

    var ray = new T.Raycaster(), ndc = new T.Vector2();
    function pick(pt) {
      ndc.set(pt.x / STAGE_W * 2 - 1, 1 - pt.y / STAGE_H * 2);
      ray.setFromCamera(ndc, camera);
      var objs = [];
      pots.forEach(function (p) { objs.push(p.body); if (p.plant) objs.push(p.plant.mesh); });
      var hits = ray.intersectObjects(objs, false);
      for (var k = 0; k < hits.length; k++) {
        var o = hits[k].object;
        if (o.userData.pot != null) return o.userData.pot;
      }
      return null;
    }

    /* ---------- Saksı durumu ---------- */
    function setSoil(i, on, instant) {
      var p = pots[i]; if (p.hasSoil === on) return; p.hasSoil = on;
      tweens = tweens.filter(function (t) { return t.kind !== 'soil' + i; });
      if (!on) { p.soil.visible = false; p.mound.visible = false; dirty = true; return; }
      p.soil.visible = true;
      if (instant) { p.soil.position.y = SOIL_Y; p.soil.scale.setScalar(1); dirty = true; return; }
      tweens.push({ kind: 'soil' + i, t0: now(), ms: 900, step: function (k) {
        var e = ease(k);
        p.soil.position.y = 1.4 + (SOIL_Y - 1.4) * e;
        p.soil.scale.setScalar((5.95 + (SOIL_R - 5.95) * e) / SOIL_R);
      } });
      kick();
    }
    /** Seçilebilir saksı: kare çerçeve yerine saksı yumuşakça parlar. */
    function setGlow(i, on) {
      var p = pots[i]; on = !!on;
      if (p.glow === on) return;
      p.glow = on;
      if (!on) { p.body.material.emissive.setHex(0x000000); p.body.material.emissiveIntensity = 1; }
      dirty = true; kick();
    }
    function glowStep(t) {
      var any = false;
      pots.forEach(function (p) {
        if (!p.glow) return;
        any = true;
        p.body.material.emissive.setHex(0xffc23a);
        p.body.material.emissiveIntensity = 0.18 + 0.16 * (0.5 + 0.5 * Math.sin(t / 260));
      });
      return any;
    }
    function setSeed(i, on) { pots[i].hasSeed = on; pots[i].mound.visible = on && pots[i].hasSoil; dirty = true; kick(); }
    function setMoisture(i, ml, instant) {
      // Islak toprak daha koyu görünür (0–200 mL).
      var k = ml == null ? 0 : clamp(ml / 200, 0, 1), p = pots[i], k0 = p.moisture;
      p.moisture = k;
      function paint(m) { p.soil.material.color.setRGB(1 - 0.45 * m, 1 - 0.48 * m, 1 - 0.42 * m); }
      tweens = tweens.filter(function (t) { return t.kind !== 'wet' + i; });
      if (instant || k === k0) paint(k);
      else tweens.push({ kind: 'wet' + i, t0: now(), ms: 1400, step: function (q) { paint(k0 + (k - k0) * q); } });
      // Fazla su (yeterli sudan fazlası) saksının altındaki tabakta birikir.
      var w = ml == null || ml <= 130 ? 0 : clamp((ml - 130) / 70, 0.25, 1), w0 = p.puddleK;
      p.puddleK = w;
      function fill(q) {
        p.puddle.visible = q > 0.01;
        p.puddle.material.opacity = 0.6 + 0.3 * q;
        p.puddle.position.y = 0.32 + 0.95 * q;
        p.puddle.scale.setScalar(0.9 + 0.1 * q);
      }
      tweens = tweens.filter(function (t) { return t.kind !== 'pud' + i; });
      if (instant || w === w0) fill(w);
      else tweens.push({ kind: 'pud' + i, t0: now() + 500, ms: 1600, step: function (q) { fill(w0 + (w - w0) * Math.max(0, q)); } });
      dirty = true; kick();
    }
    /** Bitkiye dokununca yapraklar hafifçe sallanır (gövde tabanı yerinde kalır). */
    function sway(i) {
      var p = pots[i]; if (!p.plant) return false;
      var m = p.plant.mesh;
      tweens = tweens.filter(function (t) { return t.kind !== 'sway' + i; });
      tweens.push({ kind: 'sway' + i, t0: now(), ms: 1700, step: function (k) {
        var a = 0.14 * Math.sin(k * Math.PI * 5) * (1 - k);
        m.rotation.z = a; m.scale.x = p.plant.scale * (1 - Math.abs(a) * 0.25);
      }, done: function () { m.rotation.z = 0; m.scale.x = p.plant.scale; } });
      kick();
      return true;
    }
    /* Günler geçtikçe güneşin yönü değişir: gölgeler saksıların çevresinde döner; geçişte ışık bir gece kadar kısılır. */
    var sunDay = 0;
    function sunAt(day) {
      var a = (-38 + 76 * clamp(day / 21, 0, 1)) * DEG;
      return { x: 114 * Math.sin(a), z: 114 * Math.cos(a) };
    }
    function setDay(day, instant) {
      var from = sunAt(sunDay), to = sunAt(day), jump = day !== sunDay;
      sunDay = day;
      tweens = tweens.filter(function (t) { return t.kind !== 'sun'; });
      function put(q, dim) {
        sun.position.set(from.x + (to.x - from.x) * q, 140, from.z + (to.z - from.z) * q);
        sun.intensity = 2.1 * (1 - 0.55 * dim); hemi.intensity = 1.55 * (1 - 0.3 * dim);
        sun.color.setRGB(1, 0.94 - 0.12 * dim, 0.84 - 0.25 * dim);
      }
      if (instant || !jump) { put(1, 0); dirty = true; kick(); return; }
      tweens.push({ kind: 'sun', t0: now(), ms: 1100, step: function (k) { put(ease(k), Math.sin(Math.PI * k)); } });
      kick();
    }

    /**
     * Bitkiyi göster. key: 'normal_21' gibi görsel anahtarı (null: bitki yok). height: hesaplanan boy (cm).
     * imgHeight: görseldeki doğal boy (cm). Ölçek = height / imgHeight; gövde tabanı toprağa sabittir.
     */
    function setPlant(i, key, base, height, imgHeight, instant) {
      var p = pots[i];
      var scale = key ? clamp(height / imgHeight, 0.45, 1.35) : 0;
      p.height = key ? height : 0;
      if (key !== p.plantKey) {
        var old = p.plant;
        p.plantKey = key; p.plant = null;
        if (key) {
          var a = plantAssets(key, base);
          var mat = new T.MeshStandardMaterial({ map: a.map, transparent: true, alphaTest: 0.08, side: T.DoubleSide, roughness: 0.85, opacity: instant ? 1 : 0 });
          var mesh = new T.Mesh(a.geo, mat);
          mesh.castShadow = true; mesh.userData.pot = i;
          var startScale = old ? old.scale : (instant ? scale : scale * 0.6);
          mesh.scale.setScalar(startScale);
          p.plantGroup.add(mesh);
          p.plant = { mesh: mesh, mat: mat, scale: startScale };
        }
        if (old) fadeOut(old);
      }
      if (p.plant) {
        var pl = p.plant, from = pl.scale, mat2 = pl.mat;
        tweens = tweens.filter(function (t) { return t.kind !== 'plant' + i; });
        if (instant) { pl.scale = scale; pl.mesh.scale.setScalar(scale); mat2.opacity = 1; }
        else {
          var o0 = mat2.opacity;
          tweens.push({ kind: 'plant' + i, t0: now(), ms: 650, step: function (k) {
            var e = ease(k);
            pl.scale = from + (scale - from) * e; pl.mesh.scale.setScalar(pl.scale);
            mat2.opacity = o0 + (1 - o0) * Math.min(1, k * 1.6);
          } });
        }
      }
      updateMarker(i, instant);
      dirty = true; kick();
    }
    function fadeOut(old) {
      tweens.push({ kind: 'fade', t0: now(), ms: 520, step: function (k) { old.mat.opacity = 1 - k; }, done: function () {
        if (old.mesh.parent) old.mesh.parent.remove(old.mesh);
        old.mat.dispose();
      } });
    }
    function showRulers(on) {
      pots.forEach(function (p, i) { showRuler(i, on, true); });
    }
    /** Tek saksının cetveli (öğrenci cetveli o saksıya götürünce görünür). */
    function showRuler(i, on, instant) {
      var p = pots[i]; p.rulerOn = !!on;
      p.ruler.visible = p.rulerOn && p.hasSoil;
      tweens = tweens.filter(function (t) { return t.kind !== 'rul' + i; });
      if (p.ruler.visible && !instant) {
        var y1 = SOIL_Y - 1.2 + RULER_H / 2;
        tweens.push({ kind: 'rul' + i, t0: now(), ms: 600, step: function (k) { p.ruler.position.y = y1 + 22 * (1 - ease(k)); } });
      } else p.ruler.position.y = SOIL_Y - 1.2 + RULER_H / 2;
      updateMarker(i, true);
      dirty = true; kick();
    }
    function updateMarker(i, instant) {
      var p = pots[i];
      p.marker.visible = p.rulerOn && p.height > 0.4;
      var y = SOIL_Y + p.height;
      tweens = tweens.filter(function (t) { return t.kind !== 'mark' + i; });
      if (instant) { p.marker.position.y = y; return; }
      var y0 = p.marker.position.y;
      tweens.push({ kind: 'mark' + i, t0: now(), ms: 650, step: function (k) { p.marker.position.y = y0 + (y - y0) * ease(k); } });
    }
    function reset() {
      pots.forEach(function (p, i) {
        setPlant(i, null, null, 0, 1, true);
        setSoil(i, false, true); setSeed(i, false); setMoisture(i, 0, true);
      });
      showRulers(false);
      setDay(0, true);
      handHide();
    }

    /* ---------- El: araçlar kameranın arkasındaki bir el tarafından tutulur ----------
       El ve tuttuğu araç ayrı bir sahnede, derinlik tamponu temizlendikten sonra çizilir:
       saksıların içine girmez, her zaman öndedir. Kol, kameranın sağ altındaki bir "omuz" noktasına doğru uzanır. */
    var handScene = new T.Scene();
    handScene.add(new T.HemisphereLight(0xfff6e6, 0x8a6a4a, 1.7));
    var hLight = new T.DirectionalLight(0xfff0d8, 1.6); hLight.position.set(-60, 160, 140); handScene.add(hLight);
    // İnsan eli: ten rengi el ve ön kol, kısa kıvrılmış gömlek kolu (eldiven ya da yaratık eli değil)
    var skinMat = new T.MeshStandardMaterial({ color: 0xe9b796, roughness: 0.62, metalness: 0 });
    var skinShade = new T.MeshStandardMaterial({ color: 0xdea583, roughness: 0.65, metalness: 0 });
    var nailMat = new T.MeshStandardMaterial({ color: 0xf6d6c8, roughness: 0.35, metalness: 0 });
    var sleeveMat = new T.MeshStandardMaterial({ color: 0x7d9cc2, roughness: 0.9 });
    var cuffMat = new T.MeshStandardMaterial({ color: 0x6d8bb1, roughness: 0.9 });
    var handRoot = new T.Group(); handRoot.visible = false; handScene.add(handRoot);
    var handBody = new T.Group(); handRoot.add(handBody);   // dönme (eğme) bu grupta
    function blob(mat, r, sx, sy, sz, x, y, z) { var m = new T.Mesh(new T.SphereGeometry(r, 32, 24), mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); handBody.add(m); return m; }
    function seg(mat, r0, r1, a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      var m = new T.Mesh(new T.CylinderGeometry(r1, r0, len, 24), mat);
      m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      var dir = new T.Vector3(dx, dy, dz).normalize();
      m.lookAt(m.position.clone().add(dir)); m.rotateX(Math.PI / 2);
      handBody.add(m);
      var j = new T.Mesh(new T.SphereGeometry(r1, 24, 16), mat); j.position.set(b[0], b[1], b[2]); handBody.add(j);
      return m;
    }
    // elin sırtı ve avuç (sapın üstünde); parmaklar sapın önünden aşağı, avuca doğru kıvrılır
    blob(skinMat, 1, 3.75, 1.25, 3.9, 0, 2.35, 2.3);
    blob(skinShade, 1, 3.5, 1.15, 3.4, 0, 1.25, 2.4);
    var FING = [   // x, kalınlık, uzunluk çarpanı
      [2.55, 0.62, 0.80], [0.85, 0.72, 0.97], [-0.85, 0.74, 1.0], [-2.5, 0.72, 0.92]
    ];
    FING.forEach(function (F) {
      var x = F[0], r = F[1], s = F[2];
      var kn = [x, 2.45, -0.9];
      var p1 = [x, 2.45 - 1.15 * s, -0.9 - 1.75 * s];
      var p2 = [x, p1[1] - 1.55 * s, p1[2] - 0.35 * s];
      var p3 = [x, p2[1] - 0.95 * s, p2[2] + 0.75 * s];
      var k0 = new T.Mesh(new T.SphereGeometry(r * 1.08, 24, 16), skinMat); k0.position.set(kn[0], kn[1], kn[2]); handBody.add(k0);
      seg(skinMat, r * 1.02, r * 0.95, kn, p1); seg(skinMat, r * 0.95, r * 0.88, p1, p2); seg(skinMat, r * 0.88, r * 0.8, p2, p3);
      // tırnak: son boğumun dış yüzünde ince, açık pembe
      var nail = new T.Mesh(new T.SphereGeometry(1, 20, 12), nailMat);
      nail.scale.set(r * 0.62, r * 0.55, r * 0.18);
      nail.position.set(x, (p2[1] + p3[1]) / 2 - 0.05, (p2[2] + p3[2]) / 2 - r * 0.78);
      nail.rotation.x = -0.6; handBody.add(nail);
    });
    // başparmak: avucun iç yanından sapı sarar
    seg(skinMat, 1.05, 0.95, [-3.1, 1.3, 2.6], [-4.0, 0.5, 0.9]);
    seg(skinMat, 0.95, 0.82, [-4.0, 0.5, 0.9], [-3.4, -0.2, -0.7]);
    var tn = new T.Mesh(new T.SphereGeometry(1, 20, 12), nailMat); tn.scale.set(0.5, 0.45, 0.16); tn.position.set(-3.95, -0.05, -0.55); tn.rotation.set(-0.4, 0.5, 0); handBody.add(tn);
    // bilek ve ön kol (ten), dirsek tarafında kıvrılmış gömlek kolu
    seg(skinMat, 2.45, 2.25, [0, 1.85, 4.6], [0, 1.95, 7.5]);
    seg(skinMat, 2.25, 2.75, [0, 1.95, 7.5], [0, 2.1, 22]);
    var sleeve = new T.Mesh(new T.CylinderGeometry(3.6, 3.4, 60, 32), sleeveMat); sleeve.rotation.x = Math.PI / 2; sleeve.position.set(0, 2.1, 52); handBody.add(sleeve);
    var roll1 = new T.Mesh(new T.CylinderGeometry(3.55, 3.55, 2.4, 32), cuffMat); roll1.rotation.x = Math.PI / 2; roll1.position.set(0, 2.1, 22.6); handBody.add(roll1);
    var roll2 = new T.Mesh(new T.SphereGeometry(1, 32, 12), cuffMat); roll2.scale.set(3.7, 3.7, 0.9); roll2.position.set(0, 2.1, 21.4); handBody.add(roll2);
    handBody.traverse(function (o) { if (o.isMesh) o.renderOrder = 1; });

    // Araçlar: hazırlanmış görsellerden düzlemler (sap = el merkezi). grip/tip: görseldeki oranlar (sol-üst 0,0).
    var TOOLS = {
      can: { side: 1, key: 'tool_can', size: 32, grip: [0.60, 0.14], tip: [0.09, 0.36], z: -0.6 },
      bag: { side: -1, key: 'tool_bag', size: 27, grip: [0.80, 0.60], tip: [0.22, 0.27], z: -0.8 },   // torba yanından tutulur, ağzı elden uzakta
      seed: { side: 1, key: 'tool_seed', size: 3.6, grip: [0.5, 0.5], tip: [0.5, 0.5], z: 0.6, at: [-0.4, -2.0, 0] },
      ruler: { side: -1, ruler: true, size: RULER_H, z: -0.4 }
    };
    var toolMesh = {};
    var toolRoot = new T.Group(); handScene.add(toolRoot);   // araç görselleri her zaman kameraya bakar
    Object.keys(TOOLS).forEach(function (k) {
      var d = TOOLS[k], m;
      if (d.ruler) {
        m = new T.Mesh(new T.BoxGeometry(2.2, RULER_H, 0.35), rulerMat);
        m.position.set(0, RULER_H * 0.05, d.z);            // cetvel ortasından tutulur
        d.tipLocal = new T.Vector3(0, -RULER_H * 0.45, d.z);
      } else {
        var mat = new T.MeshStandardMaterial({ map: tex(d.key), transparent: true, alphaTest: 0.06, side: T.DoubleSide, roughness: 0.8 });
        m = new T.Mesh(new T.PlaneGeometry(d.size, d.size), mat);
        var at = d.at || [0, 0, 0];
        m.position.set(at[0] - (d.grip[0] - 0.5) * d.size, at[1] + (d.grip[1] - 0.5) * d.size, d.z);
        d.tipLocal = new T.Vector3(m.position.x + (d.tip[0] - 0.5) * d.size, m.position.y - (d.tip[1] - 0.5) * d.size, d.z);
      }
      m.visible = false; m.renderOrder = 0; toolRoot.add(m); toolMesh[k] = m;
    });

    var hand = { arrive: null, side: 1, tool: null, pin: 'grip', target: null, roll: 0, rollTarget: 0, leaving: null, speed: 9, active: false };
    var _v = new T.Vector3(), _f = new T.Vector3(), _r = new T.Vector3(), _u = new T.Vector3();
    function camBasis() {
      camera.getWorldDirection(_f);
      _r.crossVectors(_f, camera.up).normalize();
      _u.crossVectors(_r, _f).normalize();
    }
    function offscreenPoint() {
      camBasis();
      return camera.position.clone().addScaledVector(_f, 95).addScaledVector(_r, 70 * hand.side).addScaledVector(_u, -60);
    }
    /** Kolun yönü: kameraya göre sağ-aşağı ve biraz öne (ekranın sağ alt köşesinden uzanır). */
    function armPoint() {
      camBasis();
      return handRoot.position.clone().addScaledVector(_r, 40 * hand.side).addScaledVector(_u, -44).addScaledVector(_f, -22);
    }
    var GRIP = new T.Vector3(0, -0.2, -1.6);
    function orientHand() {
      handRoot.scale.x = hand.side;              // sol el: sağ elin aynadaki görüntüsü
      handRoot.lookAt(armPoint());
      handBody.rotation.z = hand.roll * 0.35;
      handRoot.updateMatrixWorld(true);
      toolRoot.position.copy(handBody.localToWorld(GRIP.clone()));
      toolRoot.quaternion.copy(camera.quaternion);
      toolRoot.scale.x = hand.side;
      toolRoot.rotateZ(hand.roll * hand.side);
      toolRoot.updateMatrixWorld(true);
    }
    function handPinWorld() {
      orientHand();
      if (hand.pin === 'tip' && hand.tool) return toolRoot.localToWorld(TOOLS[hand.tool].tipLocal.clone());
      if (hand.pin === 'center' && hand.tool) return toolRoot.localToWorld(toolMesh[hand.tool].position.clone());
      return toolRoot.position.clone();
    }
    function handTake(tool) {
      Object.keys(toolMesh).forEach(function (k) { toolMesh[k].visible = k === tool; });
      var side = TOOLS[tool].side || 1;
      if (handRoot.visible && side !== hand.side) handRoot.visible = false;   // öteki el gelir
      hand.side = side;
      hand.tool = tool; hand.leaving = null; hand.arrive = null; hand.pin = 'grip'; hand.roll = hand.rollTarget = 0;
      if (!handRoot.visible) { handRoot.position.copy(offscreenPoint()); handRoot.visible = toolRoot.visible = true; }
      hand.active = true; dirty = true; kick();
    }
    /** Ekran noktasının (sahne pikselleri) masanın üstündeki yatay düzlemle kesiştiği nokta. */
    function screenToPlane(x, y, h) {
      ray.setFromCamera(new T.Vector2(x / STAGE_W * 2 - 1, -(y / STAGE_H) * 2 + 1), camera);
      var o = ray.ray.origin, d = ray.ray.direction;
      if (Math.abs(d.y) < 1e-4) return null;
      var t = (h - o.y) / d.y; if (t < 0) return null;
      return o.clone().addScaledVector(d, t);
    }
    function handFollow(x, y) {
      var p = screenToPlane(x, y, POT_H + 9); if (!p) return;
      hand.pin = 'grip'; hand.target = p; hand.rollTarget = 0; hand.speed = 14; hand.active = true; kick();
    }
    /** Aracın ucunu (torbanın ağzı, kabın süzgeci, cetvelin alt ucu) bir dünya noktasına getirir. */
    function handTipTo(p, roll, speed) {
      hand.pin = 'tip'; hand.target = p.clone ? p.clone() : new T.Vector3(p[0], p[1], p[2]);
      hand.rollTarget = roll || 0; hand.speed = speed || 7; hand.active = true; kick();
    }
    function handOverPot(i, kind) {
      var x = POT_X[i];
      if (kind === 'can') handTipTo(new T.Vector3(x - 1, POT_H + 7, 1), 0.62, 8);
      else if (kind === 'bag') handTipTo(new T.Vector3(x - 1, POT_H + 4, 0), 1.75, 8);
      else if (kind === 'seed') handTipTo(new T.Vector3(x, SOIL_Y + 9, 0), 0, 8);
      else if (kind === 'ruler') handTipTo(new T.Vector3(x + 6.8, SOIL_Y + 5, -3.6), 0, 8);
      else if (kind === 'rulerDown') handTipTo(new T.Vector3(x + 6.8, SOIL_Y - 1.2, -3.6), 0, 6);
    }
    /** Aracı masadaki yerine (ekran noktası) bırakır: el oraya gider, araç masada belirir (cb), sonra el çekilir. */
    function handPutBack(x, y, cb, done) {
      var p = screenToPlane(x, y, 7);
      if (!p || !hand.tool) { handLeave(function () { if (cb) cb(); if (done) done(); }); return; }
      hand.pin = 'center'; hand.target = p; hand.rollTarget = 0; hand.speed = 7; hand.leaving = null;
      hand.arrive = function () { handDropTool(); if (cb) cb(); handLeave(done); };
      hand.active = true; kick();
    }
    function handLeave(cb) {
      hand.arrive = null;
      hand.pin = 'grip'; hand.target = offscreenPoint(); hand.rollTarget = 0; hand.speed = 6;
      hand.leaving = cb || function () {}; hand.active = true; kick();
    }
    function handHide() {
      hand.active = false; hand.leaving = null; hand.arrive = null; hand.tool = null; hand.target = null;
      handRoot.visible = toolRoot.visible = false;
      Object.keys(toolMesh).forEach(function (k) { toolMesh[k].visible = false; });
      dirty = true; kick();
    }
    function handDropTool() { if (hand.tool) toolMesh[hand.tool].visible = false; dirty = true; kick(); }
    function handTip() { orientHand(); var w = toolRoot.localToWorld((hand.tool ? TOOLS[hand.tool].tipLocal : new T.Vector3()).clone()); return project(w.x, w.y, w.z); }
    function handAt() { return hand.target ? handPinWorld().distanceTo(hand.target) < 0.8 && Math.abs(hand.roll - hand.rollTarget) < 0.03 : true; }
    var lastHandT = 0;
    function handStep(t) {
      if (!hand.active || !handRoot.visible) return false;
      var dt = Math.min(0.05, Math.max(0.001, (t - (lastHandT || t)) / 1000)); lastHandT = t;
      var a = 1 - Math.exp(-hand.speed * dt);
      hand.roll += (hand.rollTarget - hand.roll) * a;
      // kol omuza doğru uzanır; dönme (eğme) kolun ekseni etrafında
      if (hand.target) {
        var cur = handPinWorld();
        handRoot.position.addScaledVector(_v.subVectors(hand.target, cur), a);
      }
      if (hand.arrive && handPinWorld().distanceTo(hand.target) < 1.2) { var ar = hand.arrive; hand.arrive = null; ar(); }
      if (hand.leaving && handPinWorld().distanceTo(hand.target) < 3) {
        var cb = hand.leaving; hand.leaving = null; hand.active = false; handRoot.visible = toolRoot.visible = false; hand.tool = null; hand.target = null;
        Object.keys(toolMesh).forEach(function (k) { toolMesh[k].visible = false; });
        setTimeout(cb, 0);
      }
      return true;
    }

    /* ---------- İzdüşüm (sahne pikselleri, 1920 x 1080) ---------- */
    var v3 = new T.Vector3();
    function project(x, y, z) {
      v3.set(x, y, z).project(camera);
      return { x: (v3.x + 1) / 2 * STAGE_W, y: (1 - v3.y) / 2 * STAGE_H, behind: v3.z > 1 };
    }
    function potBox(i) {
      var x0 = POT_X[i], minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      [-RIM_R, RIM_R].forEach(function (dx) { [0, POT_H].forEach(function (y) { [-RIM_R, RIM_R].forEach(function (dz) {
        var q = project(x0 + dx, y, dz);
        minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
      }); }); });
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    function soilPoint(i) { return project(POT_X[i], SOIL_Y, 0); }
    function plantTop(i) { return project(POT_X[i], SOIL_Y + Math.max(pots[i].height, 0) + 2.5, 0); }
    function potFront(i) { return project(POT_X[i], 5.5, RIM_R); }
    /** Saksı ağzının ekrandaki elipsi (iç kenar). */
    function rimEllipse(i) {
      var c = project(POT_X[i], 14.4, 0), l = project(POT_X[i] - INNER_RIM_R, 14.4, 0), r = project(POT_X[i] + INNER_RIM_R, 14.4, 0);
      var f = project(POT_X[i], 14.4, INNER_RIM_R), b = project(POT_X[i], 14.4, -INNER_RIM_R);
      return { cx: c.x, cy: (f.y + b.y) / 2, rx: (r.x - l.x) / 2, ry: Math.abs(f.y - b.y) / 2 };
    }

    /* ---------- Çizim döngüsü ---------- */
    function now() { return (root.performance && performance.now) ? performance.now() : Date.now(); }
    var rafId = 0;
    function kick() { if (!rafId) rafId = requestAnimationFrame(loop); }
    function loop() {
      rafId = 0;
      var t = now();
      if (tweens.length) {
        var keep = [];
        tweens.forEach(function (tw) {
          var k = Math.min(1, (t - tw.t0) / tw.ms);
          tw.step(k);
          if (k < 1) keep.push(tw); else if (tw.done) tw.doneCall = true;
        });
        var finished = tweens.filter(function (tw) { return tw.doneCall; });
        tweens = keep;
        finished.forEach(function (tw) { try { tw.done(); } catch (e) { /* */ } });
        dirty = true;
      }
      var glowing = visible && glowStep(t);
      if (glowing) dirty = true;
      var moving = visible && handStep(t);
      if (moving) dirty = true; else lastHandT = 0;
      if (dirty && visible) render();
      if (tweens.length || dirty || glowing || moving) kick();
    }
    function render() {
      dirty = false;
      pots.forEach(function (p) {
        // Bitki panosu yalnızca dikey eksende kameraya döner (gövde dik kalır).
        var wx = POT_X[p.i];
        p.plantGroup.rotation.y = Math.atan2(camera.position.x - wx, camera.position.z);
      });
      renderer.clear();
      renderer.render(scene, camera);
      if (handRoot.visible) { renderer.clearDepth(); renderer.render(handScene, camera); }
      listeners.forEach(function (fn) { try { fn(); } catch (e) { /* */ } });
    }

    var lastScale = 0;
    function resize(stageScale) {
      var dpr = root.devicePixelRatio || 1;
      var pr = clamp(stageScale * Math.min(dpr, 2), 0.35, 2);
      if (STAGE_W * pr > 2880) pr = 2880 / STAGE_W;
      if (Math.abs(pr - lastScale) < 0.01) return;
      lastScale = pr;
      renderer.setPixelRatio(pr);
      renderer.setSize(STAGE_W, STAGE_H, false);
      dirty = true; kick();
    }

    applyCam();
    resize(1);
    kick();

    // Ön görünümdeki yerleşim: 2B canlandırmalar (toprak, tohum, sulama) bu açıya göre çizilir.
    function frontLayout() {
      var saved = { az: cam.az, el: cam.el, r: cam.r, tx: cam.tx, ty: cam.ty, tz: cam.tz };
      var p = PRESETS.front;
      Object.keys(p).forEach(function (k) { cam[k] = p[k]; }); applyCam();
      var L = POT_X.map(function (x, i) {
        var b = potBox(i), s = soilPoint(i), bottom = project(x, 0, RIM_R);
        return { cx: b.x + b.w / 2, box: b, soil: { x: s.x, y: s.y }, bottom: bottom.y, rim: rimEllipse(i) };
      });
      Object.keys(saved).forEach(function (k) { cam[k] = saved[k]; }); applyCam();
      return L;
    }

    return {
      canvas: canvas,
      PRESETS: PRESETS,
      setVisible: function (on) { visible = !!on; canvas.style.visibility = on ? 'visible' : 'hidden'; if (on) { dirty = true; kick(); } },
      setInteractive: function (on) { enabled = !!on; canvas.classList.toggle('grab', enabled); },
      onTap: function (fn) { tapCb = fn; },
      onRender: function (fn) { listeners.push(fn); },
      setPreset: setPreset, atPreset: atPreset, preset: function () { return presetName; }, zoom: zoom, focusPot: focusPot,
      camState: function () { return { az: cam.az, el: cam.el, r: cam.r }; },
      setSoil: setSoil, setSeed: setSeed, setGlow: setGlow, setMoisture: setMoisture, setPlant: setPlant, showRulers: showRulers, showRuler: showRuler,
      hand: { take: handTake, follow: handFollow, overPot: handOverPot, tipTo: handTipTo, leave: handLeave, putBack: handPutBack, dropTool: handDropTool, hide: handHide, tool: function () { return handRoot.visible ? hand.tool : null; }, tip: handTip, at: handAt, busy: function () { return handRoot.visible; } }, sway: sway, setDay: setDay, reset: reset,
      potBox: potBox, soilPoint: soilPoint, plantTop: plantTop, potFront: potFront, rimEllipse: rimEllipse, project: project,
      frontLayout: frontLayout, resize: resize,
      invalidate: function () { dirty = true; kick(); },
      isBusy: function () { return tweens.some(function (t) { return t.kind === 'cam'; }); },
      ready: function () { return pending === 0; },
      info: function () { var gl = renderer.getContext(); return { webgl2: renderer.capabilities.isWebGL2, pr: lastScale, calls: renderer.info.render.calls, w: gl.drawingBufferWidth }; }
    };
  }

  root.STBView3D = { create: create, supported: webglOK };
})(window);
