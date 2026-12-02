/*
 * Sanal Tarım Bahçem – arayüz ve sahne akışı
 * Durum: STBEngine (engine.js) · Ses: STBAudio (audio.js) · Altyazı: STBCaptions (captions.js)
 * LMS: STBScorm (scorm.js)
 */
(function () {
  'use strict';

  var E = window.STBEngine, A = window.STBAudio, CAP = window.STBCaptions, SCORM = window.STBScorm;
  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage');

  /* ---------- Yerleşim sabitleri (1920 x 1080 sahne) ---------- */
  var POT_CX = [422, 960, 1498];          // ekran genişliğinin ~%22, %50, %78'i
  var POT_SIZE = 320;                      // pot_empty / pot_soil tuvali (kare)
  var POT_BOTTOM = 860;                    // masa üzerindeki taban çizgisi
  var POT_TOP = Math.round(POT_BOTTOM - 0.918 * POT_SIZE); // görsel tabanı tuvalin %91,8'inde
  // Görsellerdeki bitkinin doğal boyu (cm; 430 px'lik tuval = 29,5 cm). Hesaplanan boy / doğal boy = ölçek.
  var IMG_H = { low_07: 6.8, low_14: 10.9, low_21: 16.3, normal_07: 8.3, normal_14: 16.6, normal_21: 25.0, high_07: 7.4, high_14: 14.4, high_21: 17.3 };
  var PX_PER_CM = PLANT_SIZE_PX() / 29.5;
  function PLANT_SIZE_PX() { return 430; }
  var POT_COLORS = { A: '#2f6fb3', B: '#2f8a3a', C: '#c0621a' };
  var M = E.MODEL;
  // 3. sınıf düzeyi: boy tam sayı santimetre olarak gösterilir (ondalık gösterim kullanılmaz).
  function fmt1(v) { return String(Math.round(v)); }
  var SOIL = { x: 0.499, y: 0.249 };       // pot_soil.png toprak yüzeyi merkezi (ölçülen)
  var PLANT_SIZE = 430;                    // bitki tuvali (kare, şeffaf kenarlar korunur)
  var PLANT_SINK = 4;                      // gövde ucu toprağın hafifçe içine
  // Bitki gövde tabanı (orijinal PNG'lerde alfa > 128 olan en alt satır ve gövde ortası; tuvalin oranı)
  var STEM_BASE = {
    low_07: [0.4967, 0.9250], low_14: [0.4967, 0.9266], low_21: [0.4980, 0.9282],
    normal_07: [0.4927, 0.9266], normal_14: [0.4953, 0.9266], normal_21: [0.4963, 0.9306],
    high_07: [0.4930, 0.9266], high_14: [0.4981, 0.9290], high_21: [0.4972, 0.9282]
  };
  var PLANT_DESC = {
    low_07: 'küçük bir filiz, iki küçük yaprak',
    low_14: 'kısa boylu, yaprakları küçük ve donuk yeşil, hafifçe sarkık',
    low_21: 'kısa boylu, yaprakları solgun ve aşağı doğru sarkık, alt yaprağın kenarı kahverengileşmiş',
    normal_07: 'filiz, iki canlı yeşil yaprak',
    normal_14: 'orta boylu, yaprakları canlı yeşil',
    normal_21: 'en uzun ve gür bitki, çok sayıda canlı yeşil yaprak',
    high_07: 'küçük bir filiz, iki yeşil yaprak',
    high_14: 'orta boylu, yaprakları açık ve sarımsı yeşil',
    high_21: 'orta boylu, alt yaprakları sararmış ve sarkık'
  };

  function anchor(i) {
    if (V) { var q = V.soilPoint(i); return { x: q.x, y: q.y }; }
    return { x: POT_CX[i] - POT_SIZE / 2 + SOIL.x * POT_SIZE, y: POT_TOP + SOIL.y * POT_SIZE };
  }

  /* ---------- El: 3B görünümde araçları kameranın arkasındaki bir el tutar ----------
     Toprak torbası, tohum, sulama kabı ve cetvel ekranda bir elle taşınır; parçacıklar aracın ucundan çıkar. */
  function HAND() { return V && V.hand ? V.hand : null; }
  var HAND_KIND = { soil: 'bag', seed: 'seed', ruler: 'ruler', can: 'can' };
  /** El hedefe varınca (ya da en geç ms sonra) cb çağrılır. */
  function handWait(cb, ms) {
    var H = HAND(), t0 = Date.now(), lim = ms || 1600;
    (function tick() {
      if (!H || H.at() || Date.now() - t0 > lim) { cb(); return; }
      setTimeout(tick, 40);
    })();
  }
  /** Aracın ucunun canlandırma katmanındaki yeri (katman ölçeği hesaba katılır). */
  function handTipIn(lay) {
    var H = HAND(); if (!H) return null;
    var p = H.tip();
    return { x: lay.a.x + (p.x - lay.a.x) / lay.k, y: lay.a.y + (p.y - lay.a.y) / lay.k };
  }
  var TOOL_EL = { soil: 'toolSoil', seed: 'toolSeed', ruler: 'toolRuler', can: 'wateringCan' };
  /** Elde tutulan araç masada görünmez; el onu yerine koyunca yeniden görünür. */
  function toolInHand(tool, on) {
    var b = $(TOOL_EL[tool]); if (!b) return;
    if (tool === 'can') b.style.opacity = on ? '0' : '';
    else b.classList.toggle('in-hand', !!on);
  }
  function toolRestPoint(tool) {
    if (tool === 'can') return { x: CAN_REST.x + CAN_REST_SIZE / 2, y: CAN_REST.y + CAN_REST_SIZE * 0.6 };
    var b = $(TOOL_EL[tool]), im = b && (b.querySelector('img') || b), r = im.getBoundingClientRect();
    return toStage(r.left + r.width / 2, r.top + r.height * 0.6);
  }
  /** Kullanıcı aracı bıraktı: el aracı masadaki yerine koyar, sonra çekilir. */
  function handReturn(tool, done) {
    var H = HAND(); if (!H) { if (done) done(); return; }
    var p = toolRestPoint(tool);
    H.putBack(p.x, p.y, function () { toolInHand(tool, false); }, done);
  }
  /** Araç kullanıldı (tohum ekildi, cetvel dikildi): el boş çekilir, masadaki yedek görünür. */
  function handLeaveEmpty(tool) {
    var H = HAND(); if (!H) return;
    H.leave(function () { toolInHand(tool, false); });
  }
  function handGrab(tool, i) {
    var H = HAND(); if (!H) return null;
    toolInHand(tool, true);
    if (H.tool() !== HAND_KIND[tool]) H.take(HAND_KIND[tool]);
    if (i != null) H.overPot(i, HAND_KIND[tool]);
    return H;
  }

  /* ---------- Üç boyutlu görünüm ----------
     WebGL varsa sera, masa ve saksılar 3B çizilir; kamera döndürülüp yakınlaştırılabilir. Toprak, tohum ve
     sulama canlandırmaları ön görünüme göre çizildiği için bu işlemlerden önce kamera ön görünüme döner.
     WebGL yoksa (ya da adres ?mod=2b ise) uygulama iki boyutlu görünümle aynı akışta çalışır. */
  var V = null, FRONT = null;
  try {
    if (window.STBView3D && !/[?&]mod=2b\b/.test(location.search)) {
      V = window.STBView3D.create(stage, { after: $('bg'), canInteract: function () { return !busy && !drag && !sliderDrag && !pour; } });
    }
  } catch (e) { V = null; }
  if (V) {
    stage.classList.add('mode3d');
    FRONT = V.frontLayout();
    POT_CX = FRONT.map(function (f) { return Math.round(f.cx); });
    POT_BOTTOM = Math.round(FRONT[1].bottom);
    POT_TOP = Math.round(POT_BOTTOM - 0.918 * POT_SIZE);
  }

  /* ---------- Durum ---------- */
  var session = new E.Session();
  var scene = 'start';
  var busy = false;            // animasyon sürerken yeni işlem yok
  var selectedTool = null;
  var captionsOn = false;      // altyazı başlangıçta kapalı; isteyen açar
  var lms = { lms: false };
  var introDone = false;
  var timers = [];

  function exp() { return session.current; }
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }

  /* ---------- Ölçekleme ---------- */
  function fit() {
    var vw = window.innerWidth, vh = window.innerHeight;
    var s = Math.min(vw / 1920, vh / 1080);
    var x = (vw - 1920 * s) / 2, y = (vh - 1080 * s) / 2;
    stage.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
    stage._scale = s; stage._x = x; stage._y = y;
    if (V) V.resize(s);
  }
  window.addEventListener('resize', fit);
  // Odaklanma ya da otomatik kaydırma sahneyi kaydırmasın (taşma gizli olsa da tarayıcı kaydırabilir).
  [stage, document.getElementById('viewport')].forEach(function (n) { n.addEventListener('scroll', function () { if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; } }); });
  window.addEventListener('orientationchange', function () { setTimeout(fit, 250); });
  fit();

  function toStage(clientX, clientY) {
    var r = stage.getBoundingClientRect();
    var s = r.width / 1920;
    return { x: (clientX - r.left) / s, y: (clientY - r.top) / s };
  }

  /* ---------- Yardımcılar ---------- */
  function el(tag, attrs, html) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    if (html != null) n.innerHTML = html;
    return n;
  }
  function svgUse(id, cls) { return '<svg class="' + (cls || 'ico') + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  function dropsHTML(water) {
    var n = E.WATER_DROPS[water] || 0, s = '<span class="drops" aria-hidden="true">';
    for (var i = 0; i < n; i++) s += '<svg viewBox="0 0 24 32"><use href="#i-drop"/></svg>';
    return s + '</span>';
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  var toastTimer = null;
  function toast(text, good) {
    var t = $('toast');
    t.innerHTML = svgUse(good ? 'i-check' : 'i-info') + '<span>' + esc(text) + '</span>';
    t.className = 'toast' + (good ? ' good' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, Math.max(3500, text.length * 85));
  }
  function hideToast() { $('toast').hidden = true; }

  function setGuide(title, instruction) {
    $('guide').hidden = false;
    $('sceneTitle').textContent = title;
    $('instruction').textContent = instruction;
  }
  function setInstruction(text) { $('instruction').textContent = text; }

  function narrate(ids, onEnd) { A.narrate(ids, onEnd); }

  A.on('start', function (id) {
    var c = $('caption');
    var txt = CAP[id] || '';
    c.textContent = txt;
    c.hidden = !captionsOn || !txt || $('guide').hidden;
    // Yönerge metni seslendirmeyle aynıysa yalnızca altyazı gösterilir (tekrar ve kalabalık olmasın)
    $('instruction').classList.toggle('dup', !c.hidden && txt === $('instruction').textContent);
    if (scene === 'start' || scene === 'intro' || scene === 'outro') showFloatingCaption(captionsOn ? txt : '');
    updateNext();
  });
  A.on('end', function () {
    $('caption').hidden = true; $('instruction').classList.remove('dup'); showFloatingCaption('');
    setTimeout(updateNext, 260);   // sıradaki seslendirmeye geçişte düğme yanıp sönmesin
  });
  A.on('blocked', function () { /* metinler ekranda; ek işlem gerekmez */ });

  // Video sahnelerinde altyazı (üst panel gizliyken)
  var floatCap = el('p', { class: 'caption floating-caption', 'aria-live': 'off' });
  floatCap.hidden = true;
  stage.appendChild(floatCap);

  /* ---------- Tek "İleri" düğmesi ----------
     Her sahnede aynı yerde ve aynı adla durur. Etkin olması için: o sahnenin gerekli seçimi
     yapılmış olmalı, anlatıcı konuşmuyor ve animasyon sürmüyor olmalı. Etkin değilken basılırsa
     eksik olan adım için yönlendirme verilir (senaryodaki uyarılar). */
  var nextBtn = $('btnNext'), nextCfg = null;
  // İleri her sahnede aynı yerde (sağ alt köşe) ve aynı boyuttadır.
  function setNext(cfg) { nextCfg = cfg || null; nextBtn.hidden = !nextCfg; updateNext(); }
  function nextReady() { return !!nextCfg && !busy && !A.isNarrating() && !!nextCfg.ready(); }
  function updateNext() { if (nextCfg) setEnabled(nextBtn, nextReady()); }
  nextBtn.addEventListener('click', function () {
    if (!nextCfg || busy) return;
    hideToast();
    if (!nextCfg.ready()) { A.sfx('button_click'); if (nextCfg.blocked) nextCfg.blocked(); return; }
    if (A.isNarrating()) { toast('Anlatıcıyı dinleyelim; sözü bitince devam edebiliriz.'); return; }
    A.sfx('button_click');
    var go = nextCfg.go;
    go();
  });
  setInterval(updateNext, 300);
  // 3B görünümde seçilebilir saksılar parlar (kare çerçeve yok).
  setInterval(function () {
    if (!V) return;
    slots.forEach(function (s) { V.setGlow(s.i, !$('bench').hidden && (s.btn.classList.contains('targetable') || s.btn.classList.contains('droptarget-hover'))); });
  }, 150);
  function showFloatingCaption(t) { floatCap.textContent = t; floatCap.hidden = !t; }

  function actionBar(nodes) {
    var bar = $('actionBar');
    bar.innerHTML = '';
    (nodes || []).forEach(function (n) { bar.appendChild(n); });
  }
  function actionButton(label, onClick, opts) {
    opts = opts || {};
    var b = el('button', { type: 'button', class: 'btn ' + (opts.cls || 'btn-primary') + ' btn-lg', id: opts.id || '' },
      esc(label) + (opts.icon === false ? '' : svgUse('i-arrow')));
    b.addEventListener('click', function () { A.sfx('button_click'); onClick(b); });
    if (opts.disabled) b.setAttribute('aria-disabled', 'true');
    return b;
  }
  function setEnabled(btn, on) { if (btn) btn.setAttribute('aria-disabled', on ? 'false' : 'true'); }
  function isEnabled(btn) { return btn && btn.getAttribute('aria-disabled') !== 'true'; }

  function report(sceneId) {
    if (SCORM.isConnected()) SCORM.progress(sceneId, { v: 2, deney: exp().number, tamamlanan: session.history.length });
  }

  /* ---------- Saksıları oluştur ---------- */
  var slots = [];
  function buildBench() {
    var bench = $('bench');
    bench.innerHTML = '';
    slots = E.POT_IDS.map(function (id, i) {
      var cx = POT_CX[i];
      var slot = el('div', { class: 'slot', 'data-pot': id });
      var btn = el('button', { type: 'button', class: 'pot-btn', 'data-pot': id });
      btn.style.cssText = 'left:' + (cx - POT_SIZE / 2) + 'px;top:' + POT_TOP + 'px;width:' + POT_SIZE + 'px;height:' + POT_SIZE + 'px;';
      btn.innerHTML = '<img class="pot-img empty" src="assets/objects/pot_empty.webp" alt="" draggable="false">' +
        '<img class="pot-img soil" src="assets/objects/pot_soil.webp" alt="" draggable="false">';
      var holder = el('div', { class: 'plant-holder', 'aria-hidden': 'true' });
      holder.style.cssText = 'left:0;top:0;width:1920px;height:1080px;';
      var tag = el('div', { class: 'pot-tag' }, '<span class="letter" style="background:' + POT_COLORS[id] + '">' + id + '</span><span class="water-info"></span><span class="pred-slot"></span>');
      var reset = el('button', { type: 'button', class: 'tag-reset', 'aria-label': id + ' saksısını yeniden sulayalım', title: 'Yeniden sulayalım' }, svgUse('i-replay'));
      reset.hidden = true;
      reset.addEventListener('click', function (e) {
        e.stopPropagation();
        if (scene !== 'watering' || busy || pour) return;
        A.sfx('button_click');
        exp().clearWater(id);
        syncWaterButtons();
      });
      tag.appendChild(reset);
      var chip = el('div', { class: 'measure-chip', 'aria-hidden': 'true' });
      chip.hidden = true;
      var a = anchor(i);
      var mark = el('div', { class: 'seed-mark', 'aria-hidden': 'true' });
      mark.style.left = a.x + 'px'; mark.style.top = (a.y - 2) + 'px';
      tag.style.top = (POT_TOP + 0.60 * POT_SIZE) + 'px';
      tag.style.left = cx + 'px';
      var badge = el('div', { class: 'status-badge' });
      badge.style.cssText = 'left:' + cx + 'px;top:' + (POT_BOTTOM + 8) + 'px;';
      var controls = el('div', { class: 'pot-controls', role: 'group', 'aria-label': id + ' saksısı' });
      controls.style.cssText = 'left:' + (cx - 240) + 'px;top:' + (POT_BOTTOM + 18) + 'px;width:480px;';
      // Sıra: saksı, ekilen tohumun izi, bitki (saksının önünde, gövdesi toprağın içinde), etiketler
      slot.appendChild(btn);
      slot.appendChild(mark);
      slot.appendChild(holder);
      slot.appendChild(tag);
      slot.appendChild(badge);
      slot.appendChild(controls);
      slot.appendChild(chip);
      bench.appendChild(slot);
      btn.addEventListener('click', function () { onPotClick(id); });
      return { id: id, i: i, slot: slot, btn: btn, holder: holder, tag: tag, badge: badge, controls: controls, chip: chip, imgs: [], currentKey: null, height: 0 };
    });
  }

  function slotOf(id) { return slots[E.POT_IDS.indexOf(id)]; }

  function potLabel(p) {
    var s = p.id + ' saksısı';
    if (!p.soil) s += ', boş';
    else if (!p.seed) s += ', toprak dolduruldu, tohum ekilmedi';
    else s += ', toprak ve tohum hazır';
    var water = exp().lockedConditions ? exp().lockedConditions.water[p.id] : p.water;
    if (water) s += ', ' + E.WATER_LABEL[water];
    if (exp().phase === 'growth' || exp().phase === 'compare' || exp().phase === 'journal' || exp().phase === 'done') {
      s += ', ' + exp().day + '. gün';
      var key = water + '_' + (exp().day < 10 ? '0' : '') + exp().day;
      var mlv = exp().lockedConditions ? exp().lockedConditions.ml[p.id] : p.ml;
      if (exp().day === 0) s += ': toprak üzerinde henüz bitki görünmüyor';
      else if (!M.germinated(mlv)) s += ': tohum çimlenmedi, toprak üzerinde bitki yok';
      else if (PLANT_DESC[key]) s += ': ' + PLANT_DESC[key] + '. Boyu ' + fmt1(M.height(mlv, exp().day)) + ' santimetre, ' + M.leaves(mlv, exp().day) + ' yaprak';
    }
    return s;
  }

  function refreshPots() {
    var ex = exp();
    slots.forEach(function (s) {
      var p = ex.pot(s.id);
      s.slot.classList.toggle('has-soil', p.soil);
      s.slot.classList.toggle('has-seed', p.seed);
      s.tag.querySelector('.pred-slot').innerHTML = (scene === 'compare' && ex.prediction === p.id)
        ? '<span class="pred-chip">' + svgUse('i-check') + 'Tahminimiz</span>' : '';
      var water = ex.lockedConditions ? ex.lockedConditions.water[p.id] : p.water;
      var ml = ex.lockedConditions ? ex.lockedConditions.ml[p.id] : p.ml;
      s.tag.querySelector('.water-info').innerHTML = water ? waterInfoHTML(water, ml) : '';
      s.btn.setAttribute('aria-label', potLabel(p));
      if (V) {
        V.setSoil(s.i, p.soil, scene !== 'planting');
        V.setSeed(s.i, p.seed);
        V.setMoisture(s.i, ml, scene !== 'watering');
      }
    });
    syncOverlay();
  }

  /* Saksı etiketleri, dokunma alanları ve ölçüm kartları: 3B görünümde her çizimde saksıların ekrandaki
     konumuna taşınır; 2B görünümde sabit konumdadır. */
  /* Saksı etiketindeki su bilgisi: damla sayısı, "az / yeterli / fazla su" ve sulama sırasında dolan bir gösterge. */
  function waterInfoHTML(water, ml) {
    var pct = Math.max(0, Math.min(100, (ml || 0) / M.ML_MAX * 100));
    return dropsHTML(water) + '<span class="wl">' + E.WATER_LABEL[water] + '</span>' +
      '<span class="wmeter" aria-hidden="true"><i style="width:' + pct.toFixed(0) + '%"></i></span>';
  }
  function syncOverlay() {
    slots.forEach(function (s) {
      var i = s.i;
      if (V) {
        var b = V.potBox(i), f = V.potFront(i);
        var top = b.y - (scene === 'planting' || scene === 'watering' ? 20 : 0);
        s.btn.style.cssText = 'left:' + b.x.toFixed(1) + 'px;top:' + top.toFixed(1) + 'px;width:' + b.w.toFixed(1) + 'px;height:' + (b.h + b.y - top).toFixed(1) + 'px;';
        s.tag.style.left = f.x.toFixed(1) + 'px'; s.tag.style.top = (f.y - 26).toFixed(1) + 'px';
      }
      if (!s.chip.hidden) {
        var pt;
        if (V) pt = V.plantTop(i);
        else { var a = anchor(i); pt = { x: a.x, y: a.y - (s.height + 2.5) * PX_PER_CM }; }
        s.chip.style.left = pt.x.toFixed(1) + 'px'; s.chip.style.top = Math.max(pt.y, 330).toFixed(1) + 'px';   // üst paneller kartı örtmesin
      }
    });
  }
  if (V) V.onRender(syncOverlay);

  function setChip(s, ml, day) {
    if (ml == null) { s.chip.hidden = true; return; }
    var h = M.height(ml, day), n = M.leaves(ml, day);
    s.chip.innerHTML = '<span class="mc-letter" style="background:' + POT_COLORS[s.id] + '">' + s.id + '</span>' +
      (day > 0 && !M.germinated(ml) ? '<span>Çimlenmedi</span>' : '<span><b>' + fmt1(h) + '</b> cm</span><span class="mc-sep"></span><span><b>' + n + '</b> yaprak</span>');
    s.chip.hidden = false;
    syncOverlay();
  }
  function hideChips() { slots.forEach(function (s) { s.chip.hidden = true; }); }

  /* Bitki görselini göster: gövde tabanı toprak yüzeyine sabitlenir, geçişte konum değişmez. */
  function showPlant(s, water, day, instant) {
    var ml = exp().lockedConditions ? exp().lockedConditions.ml[s.id] : exp().pot(s.id).ml;
    var key = day && water && M.germinated(ml) ? water + '_' + (day < 10 ? '0' : '') + day : null;
    var h = key ? M.height(ml, day) : 0;
    s.height = h;
    if (V) {
      V.setPlant(s.i, key, key ? STEM_BASE[key] : null, h, key ? IMG_H[key] : 1, !!instant);
      s.currentKey = key;
      return;
    }
    var sc = key ? Math.max(0.45, Math.min(1.35, h / IMG_H[key])) : 1;
    if (key === s.currentKey) { s.imgs.forEach(function (im) { im.style.scale = String(sc); }); return; }
    s.currentKey = key;
    var old = s.imgs.slice();
    if (key) {
      var base = STEM_BASE[key];
      var a = anchor(s.i);
      var img = el('img', { alt: '', draggable: 'false', src: E.plantImage(water, day), 'data-key': key });
      var left = a.x - base[0] * PLANT_SIZE, top = a.y + PLANT_SINK - base[1] * PLANT_SIZE;
      img.style.cssText = 'left:' + left.toFixed(2) + 'px;top:' + top.toFixed(2) + 'px;width:' + PLANT_SIZE + 'px;height:' + PLANT_SIZE + 'px;' +
        'transform-origin:' + (base[0] * 100).toFixed(2) + '% ' + (base[1] * 100).toFixed(2) + '%;scale:' + sc + ';';
      s.holder.appendChild(img);
      s.imgs.push(img);
      if (instant) { img.classList.add('show'); }
      else {
        img.classList.add('enter');
        var go = function () { requestAnimationFrame(function () { requestAnimationFrame(function () { img.classList.add('show'); img.classList.remove('enter'); }); }); };
        if (img.complete) go(); else { img.onload = go; img.onerror = go; }
      }
    }
    old.forEach(function (o) {
      var rm = function () { if (o.parentNode) o.parentNode.removeChild(o); s.imgs = s.imgs.filter(function (x) { return x !== o; }); };
      if (instant) rm(); else { o.classList.remove('show'); setTimeout(rm, 750); }
    });
  }
  function clearPlants() { slots.forEach(function (s) { showPlant(s, null, 0, true); }); hideChips(); }

  /* ---------- Sahne geçişi ---------- */
  function goScene(name) {
    A.stopNarration();
    clearTimers();
    hideToast();
    showFloatingCaption('');
    scene = name;
    if (HAND()) HAND().hide();
    ['soil', 'seed', 'ruler'].forEach(function (t) { toolInHand(t, false); });
    stage.className = 'scene-' + name + (V ? ' mode3d' : '');
    selectTool(null);
    $('tools').hidden = true;
    if (pour) { clearTimeout(pour.waitT); stopPouring(true); pour = null; }
    $('wateringCan').hidden = true;
    $('canLabel').hidden = true;
    $('wateringCan').style.opacity = $('wateringCan').style.visibility = '';
    $('wateringCan').classList.remove('usable');
    $('dayTrack').hidden = true;
    $('journal').hidden = true;
    $('outroPanel').hidden = true;
    $('startScreen').hidden = true;
    $('videoLayer').hidden = true;
    $('introTitle').hidden = true;
    $('guide').hidden = true;
    setNext(null);
    drag = null; cancelDragVisuals();
    clearTimeout(stepTimer); sliderDrag = null; slider.classList.remove('dragging');
    $('bench').hidden = true;
    $('camPanel').hidden = true;
    $('graphPanel').hidden = true;
    hideChips();
    slots.forEach(function (s) { s.tag.querySelector('.tag-reset').hidden = true; });
    slots.forEach(function (s) { s.controls.innerHTML = ''; s.badge.innerHTML = ''; s.btn.classList.remove('targetable'); s.btn.disabled = false; });
    actionBar([]);
    if (V) {
      var vis = ['planting', 'watering', 'prediction', 'growth', 'compare', 'journal'].indexOf(name) >= 0;
      var wasVisible = V.canvas.style.visibility !== 'hidden';
      V.setVisible(vis);
      V.showRulers(false);
      V.setInteractive(vis && name !== 'journal');
      if (vis && name !== 'journal') {
        $('camPanel').hidden = false;
        // Kamera, öğrenci değiştirmedikçe sahneler arasında aynı açıda kalır.
        if (!wasVisible && !camSet) { V.setPreset('front', true); camSet = true; }
      }
    }
    report(name);
  }

  /* ---------- Kamera düğmeleri ---------- */
  var sideFlip = 1, camSet = false;
  Array.prototype.forEach.call(document.querySelectorAll('#camPanel .cam-btn'), function (b) {
    b.addEventListener('click', function () {
      if (!V || busy) return;
      A.sfx('button_click');
      var c = b.getAttribute('data-cam');
      if (c === 'front') V.setPreset('front');
      else if (c === 'side') { V.PRESETS.side.az = 38 * sideFlip; sideFlip = -sideFlip; V.setPreset('side'); }
      else if (c === 'top') V.setPreset('top');
      else if (c === 'in') V.zoom(0.8);
      else if (c === 'out') V.zoom(1.25);
    });
  });
  if (V) V.onTap(function (i) {
    // Gelişim sahnesinde bitkiye dokununca kamera o bitkiye yaklaşır; diğer sahnelerde saksı seçimi gibi davranır.
    if (scene === 'growth') { growthTap(E.POT_IDS[i]); return; }
    onPotClick(E.POT_IDS[i]);
  });
  /** Toprak, tohum ve sulama canlandırmaları ön görünümde çizilir: kamera başka açıdaysa önce oraya döner. */
  function ensureFront(fn) {
    if (!V || V.atPreset('front')) { fn(); return; }
    busy = true;
    V.setPreset('front', false, function () { busy = false; fn(); });
  }

  /* ================= SAHNE 1: Karşılama ================= */
  function sceneStart() {
    scene = 'start';
    if (V) V.setVisible(false);   // açılışta yalnızca dış sera görseli görünür
    $('bg').className = 'bg exterior';
    $('startScreen').hidden = false;
    $('btnStart').hidden = false;
  }

  function playIntro() {
    A.unlock();
    A.ambience.start();            // arka plan sesi ilk etkileşimle başlar, uygulama boyunca sürer
    A.sfx('button_click');
    scene = 'intro';
    stage.className = 'scene-intro' + (V ? ' mode3d' : '');
    var layer = $('videoLayer'), v = $('video'), last = $('videoLast');
    layer.hidden = false; last.hidden = true; v.hidden = false;
    last.src = 'assets/video_frames/intro_last.webp';
    // Başlık katmanı videonun üzerinde yumuşakça belirir ve video bitse de ekranda kalır.
    var title = $('introTitle');
    title.hidden = false; title.classList.remove('in'); void title.offsetWidth; title.classList.add('in');
    $('btnStart').hidden = true;
    // Girişte de diğer sahnelerdeki gibi İleri düğmesi kullanılır; anlatıcı sözünü bitirince etkinleşir.
    introDone = false;
    setNext({
      ready: function () { return introDone; },
      blocked: function () { toast('Anlatıcıyı dinleyelim; sözü bitince bahçeye girebiliriz.'); },
      go: function () { scenePlanting(); }
    });
    var videoDone = false;
    // Video bitince son karesinde durur (görsel ile değiştirilmez; böylece renk sıçraması olmaz).
    function holdLastFrame() { videoDone = true; try { v.pause(); } catch (e) { /* */ } }
    // Video hiç oynatılamazsa son kare görseli gösterilir.
    function showLast() {
      if (videoDone) return; videoDone = true;
      last.hidden = false; v.hidden = true;
      try { v.pause(); } catch (e) { /* */ }
    }
    v.muted = true; v.loop = false;
    v.onended = holdLastFrame;
    v.onerror = showLast;
    v.src = 'assets/videos/intro.mp4';
    var p; try { p = v.play(); } catch (e) { showLast(); }
    if (p && p.catch) p.catch(showLast);
    // Seslendirme tamamlanınca "Bahçeye Girelim" etkinleşir.
    narrate('intro', function () {
      introDone = true;
      updateNext();
      try { nextBtn.focus({ preventScroll: true }); } catch (e) { /* */ }
    });
  }

  /* ================= SAHNE 2: Tohum ekme ================= */
  function scenePlanting() {
    goScene('planting');
    $('bg').className = 'bg interior';
    $('bench').hidden = false;
    $('tools').hidden = false;
    refreshPots();
    clearPlants();
    setGuide('TOHUMLARIMIZI EKELİM.', 'Toprak torbasını saksıya sürükleyelim ya da önce torbaya, sonra saksıya dokunalım. Ardından her saksıya bir tohum ekelim.');
    var tSoil = $('toolSoil'), tSeed = $('toolSeed');
    tSoil.hidden = tSeed.hidden = false; $('toolRuler').hidden = true;
    tSoil.style.cssText = 'left:16px;top:590px;';
    tSeed.style.cssText = 'left:1654px;top:590px;';
    updatePlantingUI();
    setNext({
      ready: function () { return exp().allPlanted(); },
      blocked: function () { narrate('planting_incomplete'); toast(CAP.planting_incomplete); },
      go: function () { var r = exp().finishPlanting(); if (r.ok) sceneWatering(); }
    });
    narrate('planting_intro');
  }

  function updatePlantingUI() {
    var ex = exp();
    var allSoil = ex.pots.every(function (p) { return p.soil; });
    var allSeed = ex.pots.every(function (p) { return p.seed; });
    $('toolSoil').classList.toggle('used-up', allSoil);
    $('toolSeed').classList.toggle('used-up', allSeed);
    $('toolSoil').setAttribute('aria-label', 'Toprak torbası' + (allSoil ? ' (bütün saksılar dolduruldu)' : ''));
    $('toolSeed').setAttribute('aria-label', 'Fasulye tohumu' + (allSeed ? ' (bütün tohumlar ekildi)' : ''));
    slots.forEach(function (s) {
      var p = ex.pot(s.id);
      s.badge.innerHTML =
        '<span class="' + (p.soil ? '' : 'todo') + '">' + (p.soil ? svgUse('i-check') : '') + 'Toprak</span>' +
        '<span class="' + (p.seed ? '' : 'todo') + '">' + (p.seed ? svgUse('i-check') : '') + 'Tohum</span>';
      var target = selectedTool === 'soil' ? !p.soil : selectedTool === 'seed' ? (p.soil && !p.seed) : false;
      s.btn.classList.toggle('targetable', !!target);
    });
    refreshPots();
    updateNext();
  }

  function selectTool(t) {
    selectedTool = t;
    ['toolSoil', 'toolSeed', 'toolRuler'].forEach(function (id) {
      var b = $(id);
      b.setAttribute('aria-pressed', b.getAttribute('data-tool') === t ? 'true' : 'false');
    });
    if (scene === 'planting') updatePlantingUI();
    if (scene === 'growth') updateRulerUI();
  }

  function applyTool(tool, potId) {
    hideToast();
    if (busy) return;
    if (tool === 'ruler') { measurePot(potId); return; }
    var ex = exp(), s = slotOf(potId), p = ex.pot(potId);
    if (tool === 'soil') {
      if (p.soil) { toast(potId + ' saksısında toprak var. Başka bir saksı seçelim.'); return; }
      busy = true;
      animateSoil(s, function () {
        ex.fillSoil(potId);
        busy = false;
        afterPlantingStep();
        if (ex.pots.every(function (x) { return x.soil; })) selectTool(null);
      });
    } else if (tool === 'seed') {
      if (!p.soil) { toast('Tohum ekmeden önce ' + potId + ' saksısına toprak dolduralım.'); return; }
      if (p.seed) { toast(potId + ' saksısına tohum ekildi. Her saksıya bir tohum ekiyoruz.'); return; }
      busy = true;
      animateSeed(s, function () {
        ex.plantSeed(potId);
        busy = false;
        afterPlantingStep();
        if (ex.pots.every(function (x) { return x.seed; })) selectTool(null);
      });
    }
  }

  function afterPlantingStep() {
    updatePlantingUI();
    if (exp().allPlanted()) {
      selectTool(null);
      setInstruction('Bütün saksılar hazır. Şimdi sulama koşullarını belirleyelim.');
      narrate('planting_conditions');
    }
  }

  /* Saksının ağzı (iç kenar) elipsi: bu çizginin altına düşen parçacıklar ön kenarın arkasında kalır,
     böylece toprak ve su saksının içine dökülüyormuş gibi görünür (ön dışına değil). */
  var RIM = { cy: 0.236, rx: 0.36, ry: 0.07 };
  /* Canlandırma katmanı: canlandırmalar ön görünüm ölçüsünde tasarlanmıştır. Kamera hangi açıda olursa olsun
     katman saksının toprak noktasına taşınır ve saksının ekrandaki büyüklüğüne göre ölçeklenir. */
  function fxLayer(s) {
    var a = anchor(s.i), k = 1;
    if (V && FRONT) k = Math.max(0.3, Math.min(3, V.rimEllipse(s.i).rx / FRONT[s.i].rim.rx));
    var w = el('div', { class: 'fx-layer' });
    w.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:' + a.x.toFixed(1) + 'px ' + a.y.toFixed(1) + 'px;transform:scale(' + k.toFixed(4) + ');';
    $('fx').appendChild(w);
    return { el: w, a: a, k: k, i: s.i };
  }
  function rimClip(s, lay) {
    var cx = POT_CX[s.i], cy = POT_TOP + RIM.cy * POT_SIZE, rx = RIM.rx * POT_SIZE, ry = RIM.ry * POT_SIZE;
    if (V) { var re = V.rimEllipse(s.i); cx = re.cx; cy = re.cy; rx = re.rx; ry = re.ry; }
    if (lay && lay.k !== 1) {   // katmanın ölçeğine göre ters dönüşüm
      cx = lay.a.x + (cx - lay.a.x) / lay.k; cy = lay.a.y + (cy - lay.a.y) / lay.k; rx /= lay.k; ry /= lay.k;
    }
    var pts = ['0px 0px', '1920px 0px', '1920px ' + cy + 'px'];
    for (var k = 0; k <= 24; k++) {
      var t = k / 24 * Math.PI;
      pts.push((cx + rx * Math.cos(t)).toFixed(1) + 'px ' + (cy + ry * Math.sin(t)).toFixed(1) + 'px');
    }
    pts.push('0px ' + cy + 'px');
    var c = el('div', { class: 'fx-clip' });
    c.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px;clip-path:polygon(' + pts.join(',') + ');-webkit-clip-path:polygon(' + pts.join(',') + ');';
    (lay ? lay.el : $('fx')).appendChild(c);
    return c;
  }
  function removeLater(n, ms) { setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, ms); }

  function animateSoil(s, done) {
    if (HAND()) { animateSoilHand(s, done); return; }
    var lay = fxLayer(s), fx = lay.el, a = lay.a, cx = V ? a.x : POT_CX[s.i];
    var bag = el('img', { class: 'bag-pour', src: 'assets/objects/soil_bag.webp', alt: '' });
    bag.style.left = (cx + 6) + 'px'; bag.style.top = (a.y - 300) + 'px';
    fx.appendChild(bag);
    // Toprak parçacıkları torbanın önünde çizilir (katman torbadan sonra eklenir), böylece torbanın ağzından çıkar.
    var clip = rimClip(s, lay);
    // Torba -58° eğikken ağzının alt kenarı (dökme dudağı): görselde (31, 47) px, dönme merkezi (110, 176) px.
    var LIP = { x: cx - 35, y: a.y - 125 };
    A.sfx('soil_pour');
    requestAnimationFrame(function () { bag.style.transform = 'rotate(-58deg)'; });
    var soilImg = s.btn.querySelector('.pot-img.soil'), emptyImg = s.btn.querySelector('.pot-img.empty');
    soilImg.style.transition = emptyImg.style.transition = 'opacity .9s ease';
    var n = 0;
    var iv = setInterval(function () {
      if (n++ < 2) return;   // torba eğilirken kısa bekleme
      for (var k = 0; k < 4; k++) {
        var d = el('div', { class: 'particle soil-bit' });
        var sx = LIP.x - 8 + Math.random() * 22, sy = LIP.y - 6 + Math.random() * 10;
        var tx = cx - 70 + Math.random() * 110, ty = a.y + 40 + Math.random() * 20;
        d.style.left = sx + 'px'; d.style.top = sy + 'px';
        d.style.setProperty('--dx', (tx - sx) + 'px');
        d.style.setProperty('--dy', (ty - sy) + 'px');
        clip.appendChild(d);
        removeLater(d, 760);
      }
      if (n === 6) { s.slot.classList.add('has-soil'); if (V) V.setSoil(s.i, true, false); }
    }, 70);
    setTimeout(function () {
      clearInterval(iv);
      A.sfxStop('soil_pour', 220);
      bag.style.transform = 'rotate(0deg)';
      setTimeout(function () {
        removeLater(bag, 0); removeLater(clip, 800); removeLater(fx, 820);
        soilImg.style.transition = emptyImg.style.transition = '';
        done();
      }, 320);
    }, 1250);
  }

  /** 3B: el torbayı saksının üstüne getirir, eğer; toprak torbanın ağzından dökülür. */
  function animateSoilHand(s, done) {
    var H = handGrab('soil', s.i);
    handWait(function () {
      var lay = fxLayer(s), a = lay.a, clip = rimClip(s, lay);
      A.sfx('soil_pour');
      var n = 0;
      var iv = setInterval(function () {
        var lip = handTipIn(lay) || { x: a.x - 35, y: a.y - 125 };
        for (var k = 0; k < 4; k++) {
          var d = el('div', { class: 'particle soil-bit' });
          var sx = lip.x - 10 + Math.random() * 18, sy = lip.y - 4 + Math.random() * 8;
          var tx = a.x - 60 + Math.random() * 110, ty = a.y + 40 + Math.random() * 20;
          d.style.left = sx + 'px'; d.style.top = sy + 'px';
          d.style.setProperty('--dx', (tx - sx) + 'px');
          d.style.setProperty('--dy', (ty - sy) + 'px');
          clip.appendChild(d);
          removeLater(d, 760);
        }
        if (++n === 5) { s.slot.classList.add('has-soil'); V.setSoil(s.i, true, false); }
      }, 70);
      setTimeout(function () {
        clearInterval(iv);
        A.sfxStop('soil_pour', 220);
        handReturn('soil');
        removeLater(clip, 800); removeLater(lay.el, 820);
        setTimeout(done, 250);
      }, 1150);
    }, 1400);
  }

  function animateSeed(s, done) {
    var H = HAND(), from = null;
    if (H) {
      handGrab('seed', s.i);
      handWait(function () {
        var lay0 = fxLayer(s), tip = handTipIn(lay0);
        removeLater(lay0.el, 0);
        H.dropTool();
        handLeaveEmpty('seed');
        seedFall(s, done, { x: tip.x, y: tip.y, size: Math.max(24, 3.6 / 8.05 * (FRONT ? FRONT[s.i].rim.rx : 130)) });
      }, 1400);
      return;
    }
    seedFall(s, done, from);
  }
  function seedFall(s, done, from) {
    var lay = fxLayer(s), fx = lay.el, a = lay.a;
    var seed = el('img', { class: 'seed-fly', src: 'assets/objects/bean_seed.webp', alt: '' });
    var size = from ? from.size : 70, half = size / 2;
    var sx = from ? from.x - half : a.x - 35, sy = from ? from.y - half : a.y - 230;   // görselin merkezi toprağın ortasına iner
    var sc = from ? 1 : 0.6;
    seed.style.width = seed.style.height = size + 'px';
    seed.style.left = sx + 'px'; seed.style.top = sy + 'px';
    if (from) seed.style.transition = 'transform .45s cubic-bezier(.5,0,.9,.6), opacity .3s .4s';
    fx.appendChild(seed);
    A.sfx('seed_plant');
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      seed.style.transform = 'translate(' + (a.x - (sx + half)) + 'px,' + (a.y - 6 - (sy + half)) + 'px) scale(' + sc + ') rotate(70deg)';
    }); });
    setTimeout(function () {
      // Tohum toprağa gömülür: küçülerek kaybolur, çevresine toprak sıçrar, yerinde küçük bir tümsek kalır
      seed.style.transition = 'transform .35s ease-in, opacity .35s ease-in';
      seed.style.transform = 'translate(' + (a.x - (sx + half)) + 'px,' + (a.y - 4 - (sy + half)) + 'px) scale(' + (sc * 0.25) + ') rotate(90deg)';
      seed.style.opacity = '0';
      s.slot.classList.add('has-seed');
      if (V) V.setSeed(s.i, true);
      for (var k = 0; k < 10; k++) {
        var d = el('div', { class: 'particle soil-bit' });
        d.style.left = (a.x - 8) + 'px'; d.style.top = (a.y - 10) + 'px';
        d.style.width = d.style.height = '10px';
        d.style.setProperty('--dx', (-46 + Math.random() * 92) + 'px');
        d.style.setProperty('--dy', (-10 + Math.random() * 16) + 'px');
        fx.appendChild(d);
        removeLater(d, 750);
      }
    }, from ? 470 : 720);
    setTimeout(function () { removeLater(seed, 0); removeLater(fx, 400); done(); }, from ? 900 : 1150);
  }

  /* Sürükle-bırak ve dokun-seç */
  var drag = null, suppressClick = false;
  function potAt(pt) {
    if (V) {
      for (var j = 0; j < slots.length; j++) {
        var b = V.potBox(j);
        if (pt.x >= b.x - 20 && pt.x <= b.x + b.w + 20 && pt.y >= b.y - 120 && pt.y <= b.y + b.h + 20) return slots[j];
      }
      return null;
    }
    for (var i = 0; i < slots.length; i++) {
      var cx = POT_CX[i];
      if (pt.x >= cx - POT_SIZE / 2 - 20 && pt.x <= cx + POT_SIZE / 2 + 20 && pt.y >= POT_TOP - 120 && pt.y <= POT_BOTTOM + 20) return slots[i];
    }
    return null;
  }
  ['toolSoil', 'toolSeed', 'toolRuler'].forEach(function (id) {
    var b = $(id);
    b.addEventListener('pointerdown', function (e) {
      if (busy || scene !== (id === 'toolRuler' ? 'growth' : 'planting')) return;
      if (e.button != null && e.button !== 0) return;
      drag = { tool: b.getAttribute('data-tool'), id: e.pointerId, start: toStage(e.clientX, e.clientY), moved: false, el: b };
      try { b.setPointerCapture(e.pointerId); } catch (err) { /* */ }
    });
  });
  // Sürükleme olayları belge düzeyinde dinlenir: işaretçi yakalaması kaybolsa da sürükleme
  // her durumda biter ve sürüklenen görsel ekranda asılı kalmaz.
  (function () {
    function move(e) {
      if (!drag || drag.id !== e.pointerId) return;
      var b = drag.el;
      var pt = toStage(e.clientX, e.clientY);
      if (!drag.moved && Math.abs(pt.x - drag.start.x) + Math.abs(pt.y - drag.start.y) > 14) {
        drag.moved = true;
        var g = $('dragGhost');
        g.innerHTML = '<img src="' + b.querySelector('img').getAttribute('src') + '" alt="">';
        g.hidden = false;
        if (drag.tool === 'seed') { g.style.width = g.style.height = '100px'; } else { g.style.width = g.style.height = '170px'; }
        g.classList.toggle('ruler', drag.tool === 'ruler');
        b.classList.add('dragging');
        selectTool(drag.tool);
        if (HAND()) handGrab(drag.tool);
      }
      if (drag.moved) {
        var g2 = $('dragGhost');
        var over = potAt(pt);
        if (HAND()) { if (over) HAND().overPot(over.i, HAND_KIND[drag.tool]); else HAND().follow(pt.x, pt.y); }
        // Bir saksının üzerine gelince sürüklenen nesne o saksının ağzının üstüne yerleşir
        // (saksının önünde ikinci bir görüntü oluşmaz; nereye bırakılacağı açıkça görünür).
        if (over) {
          var oa = anchor(over.i);
          g2.style.left = (drag.tool === 'seed' ? oa.x : oa.x + (drag.tool === 'ruler' ? 95 : 70)) + 'px';
          g2.style.top = (drag.tool === 'seed' ? oa.y - 110 : oa.y - (drag.tool === 'ruler' ? 120 : 150)) + 'px';
        } else { g2.style.left = pt.x + 'px'; g2.style.top = pt.y + 'px'; }
        g2.classList.toggle('snap', !!over);
        g2.classList.toggle('seed', drag.tool === 'seed');
        slots.forEach(function (s) { s.btn.classList.toggle('droptarget-hover', s === over); });
      }
    }
    function end(e) {
      if (!drag || (e.pointerId != null && drag.id !== e.pointerId)) return;
      var d = drag; drag = null;
      cancelDragVisuals();
      if (d.moved) {
        suppressClick = true; setTimeout(function () { suppressClick = false; }, 350);
        if (d.tool === 'ruler') selectTool(null);   // sürükleyerek ölçünce cetvel seçili kalmaz
        var over = e.type === 'pointerup' ? potAt(toStage(e.clientX, e.clientY)) : null;
        if (over) applyTool(d.tool, over.id);
        if (HAND() && !busy) handReturn(d.tool);   // bırakılan yer saksı değilse (ya da işlem yapılamadıysa) el aracı yerine koyar
      }
    }
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
    window.addEventListener('blur', function () { if (drag) end({ type: 'blur', pointerId: drag.id }); });
  })();
  function cancelDragVisuals() {
    $('dragGhost').hidden = true;
    $('dragGhost').classList.remove('snap');
    ['toolSoil', 'toolSeed', 'toolRuler'].forEach(function (id) { $(id).classList.remove('dragging'); });
    slots.forEach(function (s) { s.btn.classList.remove('droptarget-hover'); });
  }
  ['toolSoil', 'toolSeed'].forEach(function (id) {
    var b = $(id);
    b.addEventListener('click', function () {
      if (suppressClick || scene !== 'planting') return;
      var t = b.getAttribute('data-tool');
      A.sfx('button_click');
      if (selectedTool === t) { selectTool(null); return; }
      if (t === 'soil' && exp().pots.every(function (p) { return p.soil; })) { toast('Bütün saksılara toprak doldurduk.'); return; }
      if (t === 'seed' && exp().pots.every(function (p) { return p.seed; })) { toast('Bütün saksılara tohum ektik.'); return; }
      selectTool(t);
      setInstruction(t === 'soil' ? 'Toprak torbası seçildi. Şimdi toprak dolduracağımız saksıya dokunalım.' : 'Fasulye tohumu seçildi. Şimdi topraklı bir saksıya dokunalım.');
    });
  });

  /* ---------- Cetvel: öğrenci cetveli bir bitkinin yanına götürüp boyunu ölçer ---------- */
  var measured = {};
  $('toolRuler').addEventListener('click', function () {
    if (suppressClick || scene !== 'growth' || busy) return;
    A.sfx('button_click');
    if (selectedTool === 'ruler') { selectTool(null); return; }
    selectTool('ruler');
    setInstruction('Cetvel seçildi. Şimdi boyunu ölçeceğimiz bitkinin saksısına dokunalım.');
  });
  function updateRulerUI() {
    slots.forEach(function (s) { s.btn.classList.toggle('targetable', scene === 'growth' && selectedTool === 'ruler' && !measured[s.id]); });
  }
  function measurePot(id) {
    var s = slotOf(id), ex = exp();
    if (measured[id]) { toast(id + ' saksısındaki bitkiyi ölçtük. Gün değiştikçe cetvel yeni boyu gösterir.'); return; }
    measured[id] = true;
    A.sfx('button_click');
    var H = HAND();
    if (H) {
      // El cetveli saksının yanına getirir, toprağa dikip bırakır
      busy = true;
      handGrab('ruler', s.i);
      handWait(function () {
        H.overPot(s.i, 'rulerDown');
        handWait(function () {
          H.dropTool(); V.showRuler(s.i, true, true); handLeaveEmpty('ruler');
          busy = false;
          afterMeasure(s, id);
        }, 900);
      }, 1400);
      return;
    }
    if (V) V.showRuler(s.i, true);
    afterMeasure(s, id);
  }
  function afterMeasure(s, id) {
    var ex = exp();
    setChip(s, ex.lockedConditions.ml[id], ex.day);
    if (E.POT_IDS.every(function (k) { return measured[k]; })) { selectTool(null); $('toolRuler').classList.add('used-up'); }
    else updateRulerUI();
  }
  /** Gelişim sahnesinde saksıya ya da bitkiye dokunmak: cetvel seçiliyse ölçer, değilse yapraklar hafifçe sallanır. */
  function growthTap(id) {
    if (selectedTool === 'ruler') { measurePot(id); return; }
    var s = slotOf(id);
    if (V) V.sway(s.i);
    else s.imgs.forEach(function (im) { im.classList.remove('sway'); void im.offsetWidth; im.classList.add('sway'); });
  }

  /* ================= SAHNE 3: Sulama ================= */
  function sceneWatering() {
    goScene('watering');
    $('bg').className = 'bg interior';
    $('bench').hidden = false;
    var can = $('wateringCan');
    can.hidden = false;
    $('canLabel').hidden = false;
    canRest();
    can.classList.add('usable');
    refreshPots();
    var first = exp().number === 1;
    setGuide('HER SAKSIYA NE KADAR SU VERELİM?',
      'Yeşil sulama kabını tutup bir saksının üzerine götürelim. Kabı orada tuttukça su akar; ne kadar uzun tutarsak o kadar çok su veririz.' + (first ? ' İlk deneyimizde saksılara az, yeterli ve fazla su verelim.' : ''));
    syncWaterButtons();
    setNext({
      ready: function () { return exp().waterValidation().ok; },
      blocked: function () {
        var v = exp().waterValidation();
        if (v.reason === 'missing') toast('Her saksı için su miktarını seçelim.');
        else { narrate('water_different'); toast(CAP.water_different); }
      },
      go: function () { exp().finishWatering(); scenePrediction(); }
    });
    narrate(['water_intro', 'water_conditions']);
  }

  /* Su miktarı sürgüsü (0–200 mL, 10 mL adım). Sürgü bırakılınca o saksı sulanır.
     Bölgeler: az su (0–60), yeterli su (70–130), fazla su (140–200). */
  var waterDrag = null;
  function mlToPct(ml) { return (ml - M.ML_MIN) / (M.ML_MAX - M.ML_MIN) * 100; }
  function paintWaterSlider(ctl, ml) {
    var has = ml != null;
    ctl.classList.toggle('unset', !has);
    var cat = has ? M.category(ml) : null;
    ctl.querySelector('.wc-val').innerHTML = has ? '<b>' + ml + ' mL</b> · ' + E.WATER_LABEL[cat] : 'Sürgüyü kaydıralım';
    ctl.querySelector('.wc-drops').innerHTML = has ? dropsHTML(cat) : '';
    ctl.querySelector('.wc-knob').style.left = (has ? mlToPct(ml) : 0) + '%';
    ctl.querySelector('.wc-fill').style.width = (has ? mlToPct(ml) : 0) + '%';
    Array.prototype.forEach.call(ctl.querySelectorAll('.zone'), function (z) { z.classList.toggle('on', z.getAttribute('data-cat') === cat); });
    ctl.setAttribute('aria-valuenow', has ? String(ml) : '0');
    ctl.setAttribute('aria-valuetext', has ? ml + ' mililitre, ' + E.WATER_LABEL[cat] : 'seçilmedi');
  }
  function buildWaterSlider(s) {
    var ctl = el('div', { class: 'water-ctl', role: 'slider', tabindex: '0', 'data-pot': s.id,
      'aria-label': s.id + ' saksısı: günlük su miktarı', 'aria-valuemin': String(M.ML_MIN), 'aria-valuemax': String(M.ML_MAX) },
      '<div class="wc-head"><span class="wc-letter" style="background:' + POT_COLORS[s.id] + '">' + s.id + '</span><span class="wc-val"></span><span class="wc-drops"></span></div>' +
      '<div class="wc-track"><div class="wc-rail"><div class="wc-fill"></div></div>' +
      '<span class="zone" data-cat="low" style="left:0;width:32.5%">Az</span>' +
      '<span class="zone" data-cat="normal" style="left:32.5%;width:35%">Yeterli</span>' +
      '<span class="zone" data-cat="high" style="left:67.5%;width:32.5%">Fazla</span>' +
      '<div class="wc-knob">' + '<svg viewBox="0 0 24 32" aria-hidden="true"><use href="#i-drop"/></svg></div></div>');
    paintWaterSlider(ctl, exp().pot(s.id).ml);
    var track = ctl.querySelector('.wc-track');
    function valAt(e) {
      var r = track.getBoundingClientRect();
      var k = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      return Math.round((M.ML_MIN + k * (M.ML_MAX - M.ML_MIN)) / M.ML_STEP) * M.ML_STEP;
    }
    ctl.addEventListener('pointerdown', function (e) {
      if (busy || scene !== 'watering' || (e.button != null && e.button !== 0)) return;
      e.preventDefault(); e.stopPropagation();
      waterDrag = { id: e.pointerId, ctl: ctl, pot: s.id, ml: valAt(e) };
      try { ctl.setPointerCapture(e.pointerId); } catch (er) { /* */ }
      try { ctl.focus({ preventScroll: true }); } catch (er) { /* */ }
      ctl.classList.add('dragging');
      paintWaterSlider(ctl, waterDrag.ml);
    });
    ctl.addEventListener('pointermove', function (e) {
      if (!waterDrag || waterDrag.ctl !== ctl || waterDrag.id !== e.pointerId) return;
      var v = valAt(e);
      if (v !== waterDrag.ml) { waterDrag.ml = v; paintWaterSlider(ctl, v); }
    });
    function end(e) {
      if (!waterDrag || waterDrag.ctl !== ctl || (e.pointerId != null && waterDrag.id !== e.pointerId)) return;
      var d = waterDrag; waterDrag = null;
      ctl.classList.remove('dragging');
      if (e.type === 'pointerup' || e.type === 'lostpointercapture') chooseWater(d.pot, d.ml);
      else paintWaterSlider(ctl, exp().pot(d.pot).ml);
    }
    ctl.addEventListener('pointerup', end);
    ctl.addEventListener('pointercancel', end);
    ctl.addEventListener('lostpointercapture', end);
    var keyTimer = null, keyVal = null;
    ctl.addEventListener('keydown', function (e) {
      if (scene !== 'watering' || busy) return;
      var cur = keyVal != null ? keyVal : exp().pot(s.id).ml, v = null;
      if (cur == null) cur = 100;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') v = cur + M.ML_STEP;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') v = cur - M.ML_STEP;
      else if (e.key === 'PageUp') v = cur + 50;
      else if (e.key === 'PageDown') v = cur - 50;
      else if (e.key === 'Home') v = M.ML_MIN;
      else if (e.key === 'End') v = M.ML_MAX;
      if (v == null) return;
      e.preventDefault();
      keyVal = Math.max(M.ML_MIN, Math.min(M.ML_MAX, v));
      paintWaterSlider(ctl, keyVal);
      clearTimeout(keyTimer);
      keyTimer = setTimeout(function () { var k = keyVal; keyVal = null; chooseWater(s.id, k); }, 700);
    });
    return ctl;
  }

  function syncWaterButtons() {
    var ex = exp();
    slots.forEach(function (s) {
      s.tag.querySelector('.tag-reset').hidden = scene !== 'watering' || ex.pot(s.id).ml == null;
    });
    refreshPots();
    updateNext();
  }

  /* ---------- Sulama kabı: tut, saksının üzerine götür, tuttukça su aksın ----------
     Su miktarı, kabın saksının üzerinde tutulduğu süreye göre artar (içeride 0–200 birim; ekranda
     yalnızca damla sayısı ve "az / yeterli / fazla su" gösterilir; 3. sınıf düzeyinde mililitre kullanılmaz). */
  var CAN_REST = { x: 1664, y: 572 }, CAN_REST_SIZE = 230, CAN_SIZE = 300, POUR_RATE = 45;   // birim/saniye
  var pour = null;
  function canRest() {
    var can = $('wateringCan');
    can.classList.remove('dragging', 'pouring');
    can.style.width = can.style.height = CAN_REST_SIZE + 'px';   // tohum ve toprak torbası gibi masanın sağ önünde sabit durur
    can.style.left = CAN_REST.x + 'px'; can.style.top = CAN_REST.y + 'px'; can.style.transform = 'none';
  }
  function canOver(s) {   // kabı saksının üstüne, ağzı toprağa bakacak biçimde yerleştir
    var can = $('wateringCan'), a = anchor(s.i), k = 1;
    if (V && FRONT) k = Math.max(0.3, Math.min(3, V.rimEllipse(s.i).rx / FRONT[s.i].rim.rx));
    can.style.width = can.style.height = (CAN_SIZE * k).toFixed(1) + 'px';
    can.style.left = (a.x - 10 * k).toFixed(1) + 'px'; can.style.top = (a.y - 300 * k).toFixed(1) + 'px';
    can.style.transform = 'rotate(-32deg)';
  }
  function startPouring(s) {
    stopPouring(true);
    var lay = fxLayer(s);
    pour.slot = s; pour.lay = lay; pour.clip = rimClip(s, lay);
    pour.acc = exp().pot(s.id).ml || 0;
    pour.last = performance.now();
    $('wateringCan').classList.add('pouring');
    A.sfx('watering');
    pour.iv = setInterval(function () { pourTick(); }, 70);
  }
  function stopPouring(silent) {
    if (!pour || !pour.iv) return;
    clearInterval(pour.iv); pour.iv = null;
    A.sfxStop('watering', 250);
    $('wateringCan').classList.remove('pouring');
    removeLater(pour.lay.el, 700);
    var s = pour.slot; pour.slot = null;
    if (!silent) afterPour(s);
  }
  function pourTick() {
    var now = performance.now(), dt = Math.min(0.3, (now - pour.last) / 1000); pour.last = now;
    var s = pour.slot, ex = exp(), a = pour.lay.a;
    if (pour.acc >= M.ML_MAX) {
      if (!pour.fullSaid) { pour.fullSaid = true; toast(s.id + ' saksısı çok fazla su aldı; daha fazla su almıyor.'); }
      return;
    }
    pour.acc = Math.min(M.ML_MAX, pour.acc + POUR_RATE * dt);
    var v = Math.max(10, Math.round(pour.acc / M.ML_STEP) * M.ML_STEP);
    if (v !== ex.pot(s.id).ml) {
      var r = ex.setWater(s.id, v);
      if (r.duplicate) pour.dup = true; else if (r.ok) pour.dup = false;
      paintWaterTag(s);
    }
    waterDrops(pour.lay, pour.clip, 2);
    if (Math.random() < .5) {
      var sp = el('div', { class: 'particle splash' });
      sp.style.left = (a.x - 20 + Math.random() * 30) + 'px'; sp.style.top = (a.y - 8) + 'px';
      pour.lay.el.appendChild(sp);
      removeLater(sp, 520);
    }
  }
  /** Su damlaları: 3B'de elin tuttuğu kabın süzgecinden, 2B'de kabın görselinden çıkar. */
  function waterDrops(lay, clip, n) {
    var a = lay.a, tip = HAND() && HAND().tool() === 'can' ? handTipIn(lay) : null;
    for (var k = 0; k < n; k++) {
      var d = el('div', { class: 'particle water-drop' });
      var sx = tip ? tip.x - 8 + Math.random() * 14 : a.x - 30 + Math.random() * 26;
      var sy = tip ? tip.y - 2 + Math.random() * 8 : a.y - 150 + Math.random() * 12;
      d.style.left = sx + 'px'; d.style.top = sy + 'px';
      d.style.setProperty('--dx', (tip ? (a.x - 10 + Math.random() * 30 - sx) : (-10 + Math.random() * 40)) + 'px');
      d.style.setProperty('--dy', (a.y + 36 + Math.random() * 20 - sy) + 'px');
      clip.appendChild(d);
      removeLater(d, 600);
    }
  }
  function paintWaterTag(s) {
    var p = exp().pot(s.id);
    s.tag.querySelector('.water-info').innerHTML = p.water ? waterInfoHTML(p.water, p.ml) : '';
    if (V) V.setMoisture(s.i, p.ml, true);
    s.tag.querySelector('.tag-reset').hidden = p.ml == null;
    updateNext();
  }
  function afterPour(s) {
    syncWaterButtons();
    var ex = exp();
    if (pour && pour.dup && ex.number === 1) { pour.dup = false; narrate('water_different'); toast(CAP.water_different); }
    else if (ex.waterValidation().ok) setInstruction('Su miktarlarını belirledik. İleri düğmesiyle devam edebiliriz.');
  }
  (function () {
    var can = $('wateringCan');
    can.addEventListener('pointerdown', function (e) {
      if (scene !== 'watering' || busy || (e.button != null && e.button !== 0)) return;
      e.preventDefault();
      hideToast();
      pour = { id: e.pointerId, moved: false, start: toStage(e.clientX, e.clientY) };
      try { can.setPointerCapture(e.pointerId); } catch (er) { /* */ }
      can.classList.add('dragging');
      if (HAND()) { HAND().take('can'); HAND().follow(pour.start.x, pour.start.y); toolInHand('can', true); }
    });
    can.addEventListener('pointermove', function (e) {
      if (!pour || pour.id !== e.pointerId) return;
      var pt = toStage(e.clientX, e.clientY);
      if (!pour.moved && Math.abs(pt.x - pour.start.x) + Math.abs(pt.y - pour.start.y) < 10) return;
      pour.moved = true;
      var over = potAt(pt);
      if (over && exp().pot(over.id).soil) {
        // Saksının üzerinden geçerken yanlışlıkla sulanmasın: kap kısa bir süre orada tutulunca su akmaya başlar.
        var moving = pour.wait === over && pour.waitPt && Math.abs(pt.x - pour.waitPt.x) + Math.abs(pt.y - pour.waitPt.y) > 40;
        if ((pour.slot !== over && pour.wait !== over) || moving) {
          if (pour.slot) stopPouring(false);
          clearTimeout(pour.waitT);
          if (!moving) { if (HAND()) HAND().overPot(over.i, 'can'); else canOver(over); }
          pour.wait = over; pour.waitPt = pt;
          pour.waitT = setTimeout(function () { if (pour && pour.wait === over) { pour.wait = null; startPouring(over); } }, 450);
        }
      } else {
        clearTimeout(pour.waitT); pour.wait = null;
        if (pour.slot) stopPouring(false);
        can.style.width = can.style.height = CAN_SIZE + 'px';
        can.style.transform = 'none';
        can.style.left = (pt.x - CAN_SIZE * 0.55) + 'px'; can.style.top = (pt.y - CAN_SIZE * 0.45) + 'px';
        if (HAND()) HAND().follow(pt.x, pt.y);
      }
      slots.forEach(function (s) { s.btn.classList.toggle('droptarget-hover', s === over); });
    });
    function end(e) {
      if (!pour || (e.pointerId != null && pour.id !== e.pointerId)) return;
      var moved = pour.moved;
      clearTimeout(pour.waitT);
      if (pour.slot) stopPouring(false);
      pour = null;
      slots.forEach(function (s) { s.btn.classList.remove('droptarget-hover'); });
      canRest();
      if (HAND()) handReturn('can');   // kap elden bırakılınca el onu masadaki yerine koyar
      if (!moved) toast('Sulama kabını tutup bir saksının üzerine götürelim.');
    }
    can.addEventListener('pointerup', end);
    can.addEventListener('pointercancel', end);
    can.addEventListener('lostpointercapture', end);
  })();
  /** Klavye ve dokunma kolaylığı: sulama sahnesinde saksıya dokunmak kısa bir sulama yapar. */
  function quickWater(id) {
    if (busy || pour) return;
    var s = slotOf(id), ex = exp();
    var cur = ex.pot(id).ml || 0;
    if (cur >= M.ML_MAX) { toast(id + ' saksısı çok fazla su aldı; daha fazla su almıyor.'); return; }
    var r = ex.setWater(id, Math.min(M.ML_MAX, cur + 30));
    if (!r.ok) return;
    busy = true;
    animateWatering(s, 30, function () {
      busy = false;
      paintWaterTag(s);
      pour = { dup: r.duplicate };
      afterPour(s);
      pour = null;
    });
  }

  function chooseWater(id, ml) {
    hideToast();
    if (busy) { syncWaterButtons(); return; }
    if (ml === exp().pot(id).ml) return;
    if (V && !V.atPreset('front')) { ensureFront(function () { chooseWater(id, ml); }); return; }
    var r = exp().setWater(id, ml);
    if (!r.ok) return;
    A.sfx('button_click');
    syncWaterButtons();
    busy = true;
    animateWatering(slotOf(id), exp().pot(id).ml, function () {
      busy = false;
      if (r.duplicate) {
        narrate('water_different');
        toast(CAP.water_different);
      } else if (exp().waterValidation().ok) {
        setInstruction('Su miktarlarını belirledik. İleri düğmesiyle devam edebiliriz.');
      }
    });
  }

  function animateWatering(s, ml, done) {
    var can = $('wateringCan'), a = anchor(s.i);
    if (!ml) { done(); return; }   // 0 mL: sulama yapılmaz
    var lay = fxLayer(s), fx = rimClip(s, lay);
    a = lay.a;
    // Su miktarı arttıkça sulama süresi ve damla sayısı artar.
    var dur = Math.round(500 + ml * 10);
    var perTick = 1 + Math.round(ml / 75);
    var H = HAND();
    if (H) { handGrab('can', s.i); } else { canOver(s); can.style.transform = 'none'; }
    setTimeout(function () {
      can.style.transform = 'rotate(-32deg)';
      A.sfx('watering');
      var iv = setInterval(function () {
        waterDrops(lay, fx, perTick);
        if (Math.random() < .5) {
          var sp = el('div', { class: 'particle splash' });
          sp.style.left = (a.x - 20 + Math.random() * 30) + 'px'; sp.style.top = (a.y - 8) + 'px';
          lay.el.appendChild(sp);
          setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 520);
        }
      }, 70);
      setTimeout(function () {
        clearInterval(iv);
        A.sfxStop('watering', 250);   // su akışı bitince su sesi de biter
        can.style.transform = 'none';
        if (H) handReturn('can');
        setTimeout(function () {
          canRest();
          removeLater(lay.el, 700);
          done();
        }, 350);
      }, dur);
    }, 600);
  }

  /* ================= SAHNE 4: Tahmin ================= */
  function scenePrediction() {
    goScene('prediction');
    $('bg').className = 'bg interior';
    $('bench').hidden = false;
    refreshPots();
    setGuide('SİZCE HANGİ SAKSIDAKİ BİTKİ DAHA İYİ GELİŞECEK?', 'Tahminimizi seçelim, sonra İleri düğmesiyle deneyimizi başlatalım.');
    slots.forEach(function (s) {
      var b = el('button', { type: 'button', class: 'choice wide', role: 'radio', 'aria-checked': 'false', 'data-pot': s.id },
        '<span>' + s.id + ' saksısı</span><span class="sel-mark">' + svgUse('i-check') + 'Tahminimiz</span>');
      b.addEventListener('click', function () { choosePrediction(s.id); });
      s.controls.setAttribute('role', 'radiogroup');
      s.controls.appendChild(b);
      s.btn.classList.add('targetable');
    });
    setNext({
      ready: function () { return !!exp().prediction; },
      blocked: function () { toast('Önce tahminimizi seçelim.'); },
      go: function () { var r = exp().start(); if (r.ok) sceneGrowth(); }
    });
    narrate('prediction');
  }

  function choosePrediction(id) {
    hideToast();
    var r = exp().setPrediction(id);
    if (!r.ok) return;
    A.sfx('button_click');
    slots.forEach(function (s) {
      var b = s.controls.querySelector('.choice');
      if (b) b.setAttribute('aria-checked', s.id === id ? 'true' : 'false');
      s.btn.classList.remove('targetable');
    });
    setInstruction(CAP.prediction_saved);
    narrate('prediction_saved');
    updateNext();
  }

  /* ================= SAHNE 5: Gelişim ================= */
  // Gün göstergesi: öğrenci düğmeyi sürükleyerek (ya da ok tuşlarıyla) 0, 7, 14 ve 21. günler
  // arasında ileri-geri gider; bitkiler o günün görseline geçer. İlk kez ulaşılan günde gözlem
  // seslendirmesi, 21. güne ilk ulaşıldığında "Deney tamamlandı" seslendirmesi çalar.
  var slider = $('daySlider'), sliderDrag = null, stepTimer = null, pendingNew = false, growthDoneSaid = false;
  function railBox() { var r = slider.querySelector('.rail'); return { left: r.offsetLeft, width: r.offsetWidth }; }
  function dayX(d) { var r = railBox(); return r.left + r.width * d / 21; }
  function layoutSlider(posX) {
    var d = exp().day, r = railBox(), x = posX == null ? dayX(d) : posX;
    Array.prototype.forEach.call(slider.querySelectorAll('.stop'), function (st) {
      var v = +st.getAttribute('data-day');
      st.style.left = dayX(v) + 'px';
      st.classList.toggle('reached', v <= exp().maxDay);
      st.classList.toggle('current', v === d);
    });
    slider.querySelector('.knob').style.left = x + 'px';
    slider.querySelector('.rail-fill').style.width = Math.max(0, x - r.left) + 'px';
    slider.setAttribute('aria-valuenow', String(d));
    slider.setAttribute('aria-valuetext', d + '. gün');
  }
  function changeDay(d) {
    var ex = exp();
    if (d === ex.day) return;
    var r = ex.setDay(d);
    if (!r.ok) return;
    if (r.firstVisit) pendingNew = true;
    A.sfx('time_advance');
    var fxl = $('timeFx');
    fxl.classList.remove('run'); void fxl.offsetWidth; fxl.classList.add('run');
    refreshPots();
    slots.forEach(function (s) { showPlant(s, ex.lockedConditions.water[s.id], ex.day, false); if (measured[s.id]) setChip(s, ex.lockedConditions.ml[s.id], ex.day); });
    if (V) V.setDay(ex.day);
    if (!sliderDrag) layoutSlider(); else layoutSlider(sliderDrag.x);
    updateNext();
  }
  // Bir günden ötekine atlarken aradaki günler de kısa aralıklarla gösterilir.
  function goToDay(target, settle) {
    clearTimeout(stepTimer);
    (function step() {
      var cur = exp().day;
      if (cur === target) { if (settle) settleDay(); return; }
      changeDay(cur + (target > cur ? 7 : -7));
      stepTimer = setTimeout(step, 380);
    })();
  }
  function settleDay() {
    if (!pendingNew || scene !== 'growth') return;
    pendingNew = false;
    var ex = exp();
    if (ex.maxDay === 21 && !growthDoneSaid) {
      growthDoneSaid = true;
      setInstruction(CAP.growth_complete);
      narrate('growth_complete');
    } else {
      setInstruction(CAP.observe);
      narrate('observe');
    }
    updateNext();
  }
  function sliderX(e) {
    var r = slider.getBoundingClientRect(), sc = r.width / slider.offsetWidth;
    var rb = railBox();
    var x = (e.clientX - r.left) / sc - 4;
    return Math.max(rb.left, Math.min(rb.left + rb.width, x));
  }
  function nearestDay(x) { var rb = railBox(); return Math.round((x - rb.left) / rb.width * 3) * 7; }
  slider.addEventListener('pointerdown', function (e) {
    if (scene !== 'growth' || (e.button != null && e.button !== 0)) return;
    e.preventDefault();
    slider.classList.remove('hint');
    sliderDrag = { id: e.pointerId, x: sliderX(e) };
    slider.classList.add('dragging');
    try { slider.setPointerCapture(e.pointerId); } catch (er) { /* */ }
    try { slider.focus({ preventScroll: true }); } catch (er) { /* */ }
    layoutSlider(sliderDrag.x);
    goToDay(nearestDay(sliderDrag.x), false);
  });
  slider.addEventListener('pointermove', function (e) {
    if (!sliderDrag || sliderDrag.id !== e.pointerId) return;
    sliderDrag.x = sliderX(e);
    layoutSlider(sliderDrag.x);
    var d = nearestDay(sliderDrag.x);
    if (d !== exp().day) goToDay(d, false);
  });
  function sliderEnd(e) {
    if (!sliderDrag || (e.pointerId != null && sliderDrag.id !== e.pointerId)) return;
    var d = nearestDay(sliderDrag.x);
    sliderDrag = null;
    slider.classList.remove('dragging');
    goToDay(d, true);
    layoutSlider();
  }
  slider.addEventListener('pointerup', sliderEnd);
  slider.addEventListener('pointercancel', sliderEnd);
  slider.addEventListener('lostpointercapture', sliderEnd);
  slider.addEventListener('keydown', function (e) {
    if (scene !== 'growth') return;
    var d = exp().day, t = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'PageUp') t = Math.min(21, d + 7);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'PageDown') t = Math.max(0, d - 7);
    else if (e.key === 'Home') t = 0;
    else if (e.key === 'End') t = 21;
    if (t == null) return;
    e.preventDefault();
    slider.classList.remove('hint');
    goToDay(t, true);
  });

  function sceneGrowth() {
    goScene('growth');
    $('bg').className = 'bg interior';
    $('bench').hidden = false;
    $('dayTrack').hidden = false;
    pendingNew = false; growthDoneSaid = false;
    refreshPots();
    clearPlants();
    if (V) { V.showRulers(false); V.setDay(0, true); }
    measured = {};
    $('tools').hidden = false;
    $('toolSoil').hidden = $('toolSeed').hidden = true;
    var tr = $('toolRuler'); tr.hidden = false; tr.classList.remove('used-up'); tr.style.cssText = 'left:16px;top:590px;';
    updateRulerUI();
    layoutSlider();
    slider.classList.remove('hint'); void slider.offsetWidth; slider.classList.add('hint');
    setGuide('BİTKİLERİMİZ NASIL GELİŞİYOR?', 'Gün göstergesindeki düğmeyi sağa kaydıralım ve bitkilerimizi 7, 14 ve 21. günlerde gözlemleyelim. Cetveli bir saksının yanına götürüp bitkinin boyunu ölçelim. Bitkiye dokununca yaprakları sallanır.');
    setNext({
      ready: function () { return exp().maxDay === 21; },
      blocked: function () { toast('Gün göstergesini 21. güne kadar kaydıralım.'); },
      go: function () { if (exp().goCompare().ok) sceneCompare(); }
    });
    narrate('growth_intro');
  }

  /* ---------- Ölçüm grafiği (SVG; haricî kütüphane yok) ----------
     Yatay eksen: gün (0, 7, 14, 21). Dikey eksen: bitki boyu (cm). Her saksı ayrı renk ve çizgi
     biçimiyle (A düz, B kesikli, C noktalı) gösterilir; renk tek başına bilgi taşımaz. */
  var DASH = { A: '', B: '14 9', C: '3 8' };
  function graphSVG(series, maxDay, curDay, w, h) {
    var L = 56, Rm = 56, Tm = 34, Bm = 52, W = w - L - Rm, H = h - Tm - Bm, top = 30, labels = [];
    function X(d) { return L + W * d / 21; }
    function Y(v) { return Tm + H * (1 - v / top); }
    var g = '<svg class="graph" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Bitki boyu grafiği">';
    for (var v = 0; v <= top; v += 5) {
      g += '<line x1="' + L + '" x2="' + (L + W) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="g-grid' + (v % 10 ? ' minor' : '') + '"/>';
      if (v % 10 === 0) g += '<text x="' + (L - 12) + '" y="' + (Y(v) + 8) + '" class="g-tick" text-anchor="end">' + v + '</text>';
    }
    E.DAYS.forEach(function (d) {
      g += '<line x1="' + X(d) + '" x2="' + X(d) + '" y1="' + Tm + '" y2="' + (Tm + H) + '" class="g-grid minor"/>';
      g += '<text x="' + X(d) + '" y="' + (Tm + H + 30) + '" class="g-tick' + (d === curDay ? ' cur' : '') + '" text-anchor="middle">' + d + '</text>';
    });
    if (curDay != null) g += '<rect x="' + (X(curDay) - 16) + '" y="' + Tm + '" width="32" height="' + H + '" class="g-cur"/>';
    g += '<text x="' + (L + W) + '" y="' + (h - 4) + '" class="g-axis" text-anchor="end">gün</text>';
    g += '<text x="' + (L - 12) + '" y="' + (Tm - 14) + '" class="g-axis" text-anchor="start">boy (cm)</text>';
    series.forEach(function (sr) {
      var pts = sr.points.filter(function (p) { return p.day <= maxDay; });
      if (!pts.length) return;
      var d = pts.map(function (p, k) { return (k ? 'L' : 'M') + X(p.day).toFixed(1) + ' ' + Y(p.height).toFixed(1); }).join(' ');
      g += '<path d="' + d + '" fill="none" stroke="' + POT_COLORS[sr.id] + '" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"' + (DASH[sr.id] ? ' stroke-dasharray="' + DASH[sr.id] + '"' : '') + '/>';
      pts.forEach(function (p) { g += '<circle cx="' + X(p.day).toFixed(1) + '" cy="' + Y(p.height).toFixed(1) + '" r="8" fill="#fff" stroke="' + POT_COLORS[sr.id] + '" stroke-width="5"/>'; });
      var last = pts[pts.length - 1];
      labels.push({ id: sr.id, x: X(last.day) + 30, y: Y(last.height) });
    });
    // Harf etiketleri son noktanın sağında; birbirine çok yakınsa üst üste binmesin diye aralanır.
    labels.sort(function (a, b) { return a.y - b.y; });
    for (var k = 1; k < labels.length; k++) if (labels[k].x === labels[k - 1].x && labels[k].y - labels[k - 1].y < 36) labels[k].y = labels[k - 1].y + 36;
    labels.forEach(function (lb) {
      g += '<g class="g-lab"><circle cx="' + lb.x.toFixed(1) + '" cy="' + lb.y.toFixed(1) + '" r="17" fill="' + POT_COLORS[lb.id] + '"/>' +
        '<text x="' + lb.x.toFixed(1) + '" y="' + (lb.y + 7).toFixed(1) + '" text-anchor="middle">' + lb.id + '</text></g>';
    });
    return g + '</svg>';
  }
  function seriesOf(ex) {
    return E.POT_IDS.map(function (id) { return { id: id, ml: ex.lockedConditions.ml[id], points: ex.measurements(id) }; });
  }
  function drawGrowthGraph() {
    var ex = exp(); if (!ex.lockedConditions) return;
    var sr = seriesOf(ex);
    var rows = sr.map(function (s) {
      var m = s.points[E.DAYS.indexOf(ex.day)];
      return '<tr><th scope="row"><span class="mc-letter" style="background:' + POT_COLORS[s.id] + '">' + s.id + '</span></th><td>' + s.ml + ' mL</td><td>' +
        (ex.day > 0 && !M.germinated(s.ml) ? 'Çimlenmedi' : fmt1(m.height) + ' cm') + '</td><td>' + m.leaves + '</td></tr>';
    }).join('');
    $('graphPanel').innerHTML = '<h2>ÖLÇÜMLERİMİZ · ' + ex.day + '. GÜN</h2>' + graphSVG(sr, ex.maxDay, ex.day, 520, 300) +
      '<table class="mtable"><thead><tr><th>Saksı</th><th>Günlük su</th><th>Boy</th><th>Yaprak</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  /* ================= SAHNE 6: Karşılaştırma ================= */
  function sceneCompare() {
    goScene('compare');
    $('bg').className = 'bg interior';
    $('bench').hidden = false;
    var ex = exp();
    refreshPots();
    slots.forEach(function (s) { showPlant(s, ex.lockedConditions.water[s.id], 21, true); setChip(s, ex.lockedConditions.ml[s.id], 21); });
    // Cetvel yalnızca öğrencinin gelişim sahnesinde ölçtüğü saksılarda görünür; boy ve yaprak sayısı hepsinde yazar.
    if (V) { slots.forEach(function (s) { V.showRuler(s.i, !!measured[s.id], true); }); V.setDay(21, true); }
    var extra = ex.allSameCondition()
      ? ' Bütün bitkiler aynı koşullarda yetiştiği için benzer gelişim gösterdi; herhangi bir saksıyı seçebiliriz.'
      : (ex.bestPots().length > 1 ? ' Benzer miktarda su alan bitkiler benzer gelişti; bunlardan birini seçebiliriz.' : '');
    setGuide('BİTKİLERİ KARŞILAŞTIR. HANGİ BİTKİ DAHA SAĞLIKLI GELİŞTİ?', 'Daha sağlıklı geliştiğini gözlemlediğimiz saksıyı seçelim. Tahminimiz saksının etiketinde yazıyor.' + extra);
    slots.forEach(function (s) {
      var b = el('button', { type: 'button', class: 'choice wide', role: 'radio', 'aria-checked': 'false', 'data-pot': s.id },
        '<span>' + s.id + ' saksısı</span><span class="sel-mark">' + svgUse('i-check') + 'Seçimimiz</span>');
      b.addEventListener('click', function () { chooseObservation(s.id); });
      s.controls.setAttribute('role', 'radiogroup');
      s.controls.appendChild(b);
      s.btn.classList.add('targetable');
    });
    refreshPots();   // tahmin etiketi
    setNext({
      ready: function () { return exp().observationConsistent(); },
      blocked: function () {
        if (exp().observationChoice) { setInstruction(CAP.compare_retry); narrate('compare_retry'); }
        toast('Daha sağlıklı geliştiğini gözlemlediğimiz saksıyı seçelim.');
      },
      go: function () { if (exp().goJournal().ok) sceneJournal(); }
    });
    // Bütün saksılar aynı su koşulundaysa "farklı miktarlarda su verdik" diyen compare_intro atlanır;
    // bunun yerine ekranda yazılı açıklama gösterilir (seslendirme metni değiştirilmez).
    narrate(ex.allSameCondition() ? ['compare_prediction'] : ['compare_intro', 'compare_prediction']);
  }

  function chooseObservation(id) {
    hideToast();
    if (busy) return;
    var ex = exp();
    var r = ex.chooseObservation(id);
    if (!r.ok) return;
    A.sfx('button_click');
    slots.forEach(function (s) {
      var b = s.controls.querySelector('.choice');
      if (b) b.setAttribute('aria-checked', s.id === id ? 'true' : 'false');
    });
    if (r.consistent) {
      slots.forEach(function (s) { s.btn.classList.remove('targetable'); });
      setInstruction(CAP.compare_correct);
      narrate('compare_correct');
    } else {
      setInstruction(CAP.compare_retry);
      narrate('compare_retry');
    }
    updateNext();
  }

  /* ================= SAHNE 7: Bitki güncesi ================= */
  var LEAF_OPTIONS = ['Yeşil ve canlı', 'Açık yeşil ve küçük', 'Sararmış', 'Solgun ve sarkık'];
  var GROWTH_OPTIONS = ['İyi gelişti', 'Orta düzeyde gelişti', 'Az gelişti'];

  function sceneJournal() {
    goScene('journal');
    $('bg').className = 'bg interior';
    $('journal').hidden = false;
    renderJournalEdit();
    setNext({
      ready: function () { return exp().journalMissing().length === 0; },
      blocked: function () { showJournalMissing(); },
      go: function () { completeJournal(); }
    });
    narrate(['journal_intro', 'journal_explain']);
  }

  function selectHTML(id, field, options, value) {
    var label = field === 'leaves' ? 'Yaprakların görünümü' : 'Bitkinin gelişim durumu';
    var s = '<select data-pot="' + id + '" data-field="' + field + '" aria-label="' + id + ' saksısı: ' + label + '">' +
      '<option value="">Seçelim…</option>';
    options.forEach(function (o) { s += '<option' + (o === value ? ' selected' : '') + '>' + esc(o) + '</option>'; });
    return s + '</select><span class="miss-note">Boş</span>';
  }

  function journalGrid(snap, editable) {
    var h = '<div class="jgrid" role="table" aria-label="Gözlem tablosu">';
    h += '<div class="rh ch" role="columnheader" style="background:var(--wood-700)">Gözlem</div>';
    snap.pots.forEach(function (p) { h += '<div class="ch" role="columnheader">Saksı ' + p.id + '</div>'; });
    h += '<div class="rh" role="rowheader">21. gün</div>';
    snap.pots.forEach(function (p) {
      var key = p.water + '_21';
      if (!p.image) { h += '<div class="imgcell" role="cell"><figure><div class="no-plant">Tohum çimlenmedi</div><figcaption>Toprak üzerinde bitki görünmüyor.</figcaption></figure></div>'; return; }
      h += '<div class="imgcell" role="cell"><figure><img src="' + p.image + '" alt="' + p.id + ' saksısı, 21. gün: ' + esc(PLANT_DESC[key] || '') + '"><figcaption>' + esc(PLANT_DESC[key] || '') + '</figcaption></figure></div>';
    });
    h += '<div class="rh" role="rowheader">Bitki türü</div>';
    snap.pots.forEach(function () { h += '<div role="cell">' + E.PLANT.label + ' (bodur)</div>'; });
    h += '<div class="rh" role="rowheader">Su miktarı</div>';
    snap.pots.forEach(function (p) { h += '<div role="cell">' + dropsHTML(p.water) + '&nbsp;' + E.WATER_LABEL[p.water] + '</div>'; });
    h += '<div class="rh" role="rowheader">Boy (21. gün)</div>';
    snap.pots.forEach(function (p) { var m = p.measurements[3]; h += '<div role="cell" class="num">' + (p.germinated ? fmt1(m.height) + ' cm' : 'Çimlenmedi') + '</div>'; });
    h += '<div class="rh" role="rowheader">Yaprak sayısı (21. gün)</div>';
    snap.pots.forEach(function (p) { h += '<div role="cell" class="num">' + p.measurements[3].leaves + '</div>'; });
    h += '<div class="rh" role="rowheader">Yaprakların görünümü</div>';
    snap.pots.forEach(function (p) { h += '<div role="cell">' + (editable ? selectHTML(p.id, 'leaves', LEAF_OPTIONS, p.leaves) : esc(p.leaves)) + '</div>'; });
    h += '<div class="rh" role="rowheader">Gelişim durumu</div>';
    snap.pots.forEach(function (p) { h += '<div role="cell">' + (editable ? selectHTML(p.id, 'growth', GROWTH_OPTIONS, p.growth) : esc(p.growth)) + '</div>'; });
    return h + '</div>';
  }

  function journalGraph(snap) {
    var sr = snap.pots.map(function (p) { return { id: p.id, ml: p.ml, points: p.measurements }; });
    return '<div class="jgraph"><h3>Bitki boyu grafiğimiz</h3>' + graphSVG(sr, 21, null, 900, 340) +
      '<p class="jnote">Grafikteki değerler simülasyonun büyüme modeliyle hesaplanmıştır.</p></div>';
  }
  function metaHTML(snap) {
    var w = {}; snap.pots.forEach(function (p) { w[p.id] = p.water; });
    return '<div class="jmeta">' +
      '<div class="summary-card"><strong>Deney öncesi tahminimiz</strong><span class="val">' + snap.prediction + ' saksısı</span> · ' + E.WATER_LABEL[w[snap.prediction]] + '</div>' +
      '<div class="summary-card"><strong>Deney sonundaki gözlemimiz</strong><span class="val">' + snap.observationChoice + ' saksısı</span> · ' + E.WATER_LABEL[w[snap.observationChoice]] + '</div>' +
      '</div>';
  }

  var Q1 = 'Su miktarı bitkilerin gelişimini nasıl etkiledi?';
  var Q2 = 'Bir bitki yetiştirirken sulama konusunda nelere dikkat etmeliyiz?';

  function renderJournalEdit() {
    var ex = exp(), snap = ex.snapshot();
    var page = $('journalPage');
    page.innerHTML =
      '<h2 id="journalTitle">BİTKİ GÜNCEM</h2><p class="jsub">GÖZLEMLERİNİ KAYDET. · Deney ' + ex.number + '</p>' +
      metaHTML(snap) + journalGrid(snap, true) +
      '<div class="jq"><label for="q1">' + Q1 + '</label><textarea id="q1" data-q="q1" placeholder="Kendi cümlelerimizle yazalım.">' + esc(ex.journal.q1) + '</textarea><span class="miss-note">Boş</span></div>' +
      '<div class="jq"><label for="q2">' + Q2 + '</label><textarea id="q2" data-q="q2" placeholder="Kendi cümlelerimizle yazalım.">' + esc(ex.journal.q2) + '</textarea><span class="miss-note">Boş</span></div>' +
      (ex.allSameCondition() ? '<p class="jnote">Bu deneyde bütün bitkiler aynı koşullarda yetiştirildiği için benzer gelişim gösterdi.</p>' : '') +
      '<p class="jnote">Açık uçlu cevaplar puanlanmaz; öğretmenimiz değerlendirebilir. Simülasyondaki 21 günlük süre temsilîdir.</p>' +
      '<div class="jactions"></div>';
    Array.prototype.forEach.call(page.querySelectorAll('select'), function (s) {
      s.addEventListener('change', function () {
        ex.setObservation(s.getAttribute('data-pot'), s.getAttribute('data-field'), s.value);
        s.classList.toggle('missing', false);
        updateNext();
      });
    });
    Array.prototype.forEach.call(page.querySelectorAll('textarea'), function (t) {
      t.addEventListener('input', function () { ex.setAnswer(t.getAttribute('data-q'), t.value); if (t.value.trim()) t.classList.remove('missing'); updateNext(); });
      t.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    });
    var acts = page.querySelector('.jactions');
    var saveBtn = actionButton('Kaydet', function () { saveJournalPdf([ex.snapshot()], saveBtn); }, { cls: 'btn-light btn-save', icon: false });
    saveBtn.insertAdjacentHTML('afterbegin', svgUse('i-save'));
    acts.appendChild(saveBtn);
    try { page.scrollTop = 0; page.focus({ preventScroll: true }); } catch (e) { /* */ }
  }

  function showJournalMissing() {
    var ex = exp(), page = $('journalPage');
    ex.journalMissing().forEach(function (m) {
      var n = m === 'q1' || m === 'q2' ? page.querySelector('textarea[data-q="' + m + '"]')
        : page.querySelector('select[data-pot="' + m.split('-')[0] + '"][data-field="' + m.split('-')[1] + '"]');
      if (n) n.classList.add('missing');
    });
    narrate('journal_incomplete');
    toast(CAP.journal_incomplete);
    var firstMissing = page.querySelector('.missing');
    if (firstMissing) try { firstMissing.focus({ preventScroll: false }); } catch (e) { /* */ }
  }

  function completeJournal() {
    var r = exp().completeJournal();
    if (!r.ok) { showJournalMissing(); return; }
    session.archiveCurrent();
    // Deney ve bitki güncesi tamamlandı: LMS'ye tamamlandı bilgisi (yalnızca bağlantı varsa).
    if (SCORM.isConnected()) SCORM.complete();
    sceneOutro();
  }

  function renderJournalReview() {
    var list = session.archiveCurrent();
    $('journal').hidden = false;
    $('outroPanel').hidden = true;
    var page = $('journalPage');
    var idx = list.length - 1;
    function draw() {
      var snap = list[idx];
      var tabs = '<div class="jtabs" role="tablist" aria-label="Deneyler">' + list.map(function (s, i) {
        return '<button type="button" role="tab" data-i="' + i + '" aria-selected="' + (i === idx) + '">Deney ' + s.number + '</button>';
      }).join('') + '</div>';
      page.innerHTML = '<h2 id="journalTitle">BİTKİ GÜNCEM</h2><p class="jsub">Tamamlanan deneylerimiz</p>' + tabs +
        metaHTML(snap) + journalGrid(snap, false) +
        '<div class="jq"><label>' + Q1 + '</label><div class="readonly-answer">' + esc(snap.q1) + '</div></div>' +
        '<div class="jq"><label>' + Q2 + '</label><div class="readonly-answer">' + esc(snap.q2) + '</div></div>' +
        '<div class="jactions"></div>';
      Array.prototype.forEach.call(page.querySelectorAll('.jtabs button'), function (b) {
        b.addEventListener('click', function () { idx = +b.getAttribute('data-i'); draw(); });
      });
      var acts = page.querySelector('.jactions');
      var saveBtn = actionButton('Kaydet', function () { saveJournalPdf(list, saveBtn); }, { cls: 'btn-light btn-save', icon: false });
      saveBtn.insertAdjacentHTML('afterbegin', svgUse('i-save'));
      var back = actionButton('Geri Dönelim', function () { $('journal').hidden = true; $('outroPanel').hidden = false; }, { cls: 'btn-wood' });
      acts.appendChild(saveBtn); acts.appendChild(back);
      page.scrollTop = 0;
    }
    draw();
  }

  /* ---- Kaydet: bitki güncesini PDF dosyası olarak indirir (harici kütüphane yok) ----
     Her deney A4 yatay bir sayfaya çizilir (canvas), JPEG olarak PDF'e gömülür. */
  var PDF_W = 1754, PDF_H = 1240;   // A4 yatay, 150 dpi
  function loadImg(src) {
    return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = src; });
  }
  function wrapLines(ctx, text, maxW, maxLines) {
    var words = String(text || '-').replace(/\s+/g, ' ').trim().split(' '), lines = [], line = '';
    words.forEach(function (w) {
      var t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    });
    if (line) lines.push(line);
    if (maxLines && lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] += ' …'; }
    return lines;
  }
  function drawJournalPage(snap, imgs) {
    var cv = document.createElement('canvas'); cv.width = PDF_W; cv.height = PDF_H;
    var c = cv.getContext('2d'), F = getComputedStyle(document.body).fontFamily || 'sans-serif';
    var w = {}; snap.pots.forEach(function (p) { w[p.id] = p.water; });
    function font(sz, bold) { c.font = (bold ? '700 ' : '400 ') + sz + 'px ' + F; }
    c.fillStyle = '#fffdf6'; c.fillRect(0, 0, PDF_W, PDF_H);
    c.fillStyle = '#2f6b35'; c.fillRect(0, 0, PDF_W, 16);
    c.textBaseline = 'alphabetic';
    c.fillStyle = '#245a2a'; font(50, true); c.fillText('Bitki Güncem · Deney ' + snap.number, 70, 92);
    c.fillStyle = '#5b4026'; font(26); c.fillText('Sanal Tarım Bahçem · Su Miktarının Bitki Gelişimine Etkisi', 70, 134);
    font(27, true); c.fillStyle = '#3a2a18';
    var pred = snap.prediction ? snap.prediction + ' saksısı (' + E.WATER_LABEL[w[snap.prediction]] + ')' : '-';
    var obs = snap.observationChoice ? snap.observationChoice + ' saksısı (' + E.WATER_LABEL[w[snap.observationChoice]] + ')' : '-';
    c.fillText('Deney öncesi tahminimiz: ' + pred + '      Deney sonundaki gözlemimiz: ' + obs, 70, 184);
    // Tablo
    var x0 = 70, y = 214, labW = 330, colW = (PDF_W - 140 - labW) / 3;
    var rows = [['', null, 56], ['21. gün', 'img', 230], ['Bitki türü', function () { return 'Fasulye (bodur)'; }, 50],
      ['Su miktarı', function (p) { return E.WATER_LABEL[p.water] + ' (' + E.WATER_DROPS[p.water] + ' damla)'; }, 50],
      ['Boy (21. gün)', function (p) { return p.germinated ? fmt1(p.measurements[3].height) + ' cm' : 'Çimlenmedi'; }, 50],
      ['Yaprak sayısı', function (p) { return String(p.measurements[3].leaves); }, 50],
      ['Yaprakların görünümü', function (p) { return p.leaves || '-'; }, 50], ['Gelişim durumu', function (p) { return p.growth || '-'; }, 50]];
    c.strokeStyle = '#8a6a4a'; c.lineWidth = 2;
    rows.forEach(function (r, ri) {
      var h = r[2];
      if (ri === 0) { c.fillStyle = '#e7f1dc'; c.fillRect(x0, y, PDF_W - 140, h); }
      c.strokeRect(x0, y, labW, h);
      c.fillStyle = '#3a2a18'; font(25, true); c.fillText(r[0], x0 + 16, y + h / 2 + 9);
      snap.pots.forEach(function (p, i) {
        var cx = x0 + labW + i * colW;
        c.strokeRect(cx, y, colW, h);
        if (ri === 0) { c.fillStyle = '#245a2a'; font(27, true); c.fillText('Saksı ' + p.id, cx + 16, y + h / 2 + 10); return; }
        if (r[1] === 'img') {
          var im = imgs && imgs[i];
          if (im) { var s = Math.min((colW - 20) / im.width, (h - 16) / im.height); c.drawImage(im, cx + (colW - im.width * s) / 2, y + (h - im.height * s) / 2, im.width * s, im.height * s); }
          else { c.fillStyle = '#5b4026'; font(22); var key = p.water + '_21'; wrapLines(c, p.germinated ? (PLANT_DESC[key] || '') : 'Tohum çimlenmedi.', colW - 32, 5).forEach(function (l, k) { c.fillText(l, cx + 16, y + 50 + k * 32); }); }
          return;
        }
        c.fillStyle = '#3a2a18'; font(24); c.fillText(wrapLines(c, r[1](p), colW - 32, 1)[0], cx + 16, y + h / 2 + 9);
      });
      y += h;
    });
    // Açık uçlu cevaplar
    y += 46;
    [[Q1, snap.q1], [Q2, snap.q2]].forEach(function (q) {
      c.fillStyle = '#245a2a'; font(27, true); c.fillText(q[0], x0, y); y += 40;
      c.fillStyle = '#3a2a18'; font(25);
      wrapLines(c, q[1], PDF_W - 140, 3).forEach(function (l) { c.fillText(l, x0, y); y += 34; });
      y += 22;
    });
    c.fillStyle = '#6b5a48'; font(20); c.fillText('Simülasyondaki 21 günlük süre temsilîdir. Açık uçlu cevaplar puanlanmaz.', x0, PDF_H - 40);
    return cv;
  }
  function b64ToBytes(b64) { var bin = atob(b64), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function buildPdf(jpegs) {   // jpegs: [{bytes, w, h}]
    var enc = function (str) { var u = new Uint8Array(str.length); for (var i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 255; return u; };
    var parts = [], offs = [], len = 0, n = 0;
    function push(u) { parts.push(u); len += u.length; }
    function obj(body, stream) {
      n++; offs[n] = len;
      push(enc(n + ' 0 obj\n' + body + (stream ? '\nstream\n' : '\nendobj\n')));
      if (stream) { push(stream); push(enc('\nendstream\nendobj\n')); }
      return n;
    }
    push(enc('%PDF-1.4\n%âãÏÓ\n'));
    var pageW = 842, pageH = 595;
    var kids = jpegs.map(function (_, i) { return 3 + i * 3; });
    obj('<< /Type /Catalog /Pages 2 0 R >>');
    obj('<< /Type /Pages /Kids [' + kids.map(function (k) { return k + ' 0 R'; }).join(' ') + '] /Count ' + jpegs.length + ' >>');
    jpegs.forEach(function (j, i) {
      var pid = 3 + i * 3;
      obj('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] /Resources << /XObject << /Im' + i + ' ' + (pid + 2) + ' 0 R >> >> /Contents ' + (pid + 1) + ' 0 R >>');
      var cs = enc('q ' + pageW + ' 0 0 ' + pageH + ' 0 0 cm /Im' + i + ' Do Q');
      obj('<< /Length ' + cs.length + ' >>', cs);
      obj('<< /Type /XObject /Subtype /Image /Width ' + j.w + ' /Height ' + j.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + j.bytes.length + ' >>', j.bytes);
    });
    var xref = len, x = 'xref\n0 ' + (n + 1) + '\n0000000000 65535 f \n';
    for (var k = 1; k <= n; k++) x += ('0000000000' + offs[k]).slice(-10) + ' 00000 n \n';
    push(enc(x + 'trailer\n<< /Size ' + (n + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'));
    return new Blob(parts, { type: 'application/pdf' });
  }
  var savingPdf = false;
  function saveJournalPdf(list, btn) {
    if (savingPdf) return;
    savingPdf = true; if (btn) setEnabled(btn, false);
    var done = function () { savingPdf = false; if (btn) setEnabled(btn, true); };
    Promise.all(list.map(function (snap) { return Promise.all(snap.pots.map(function (p) { return p.image ? loadImg(p.image) : Promise.resolve(null); })); })).then(function (allImgs) {
      var jpegs = list.map(function (snap, i) {
        var cv = drawJournalPage(snap, allImgs[i]), url;
        // file:// ile açıldığında tarayıcı görselli tuvalin dışa aktarılmasını engelleyebilir: o zaman görseller yerine açıklamaları yazılır.
        try { url = cv.toDataURL('image/jpeg', 0.9); } catch (e) { cv = drawJournalPage(snap, null); url = cv.toDataURL('image/jpeg', 0.9); }
        return { bytes: b64ToBytes(url.split(',')[1]), w: cv.width, h: cv.height };
      });
      var blob = buildPdf(jpegs);
      var name = list.length === 1 ? 'bitki-guncem-deney-' + list[0].number + '.pdf' : 'bitki-guncem.pdf';
      window.__lastPdf = { name: name, size: blob.size, pages: jpegs.length };
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.rel = 'noopener'; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) { /* */ } }, 4000);
      toast('Bitki güncemiz PDF dosyası olarak indiriliyor: ' + name);
      done();
    }).catch(function () { toast('Kaydetme bu ortamda yapılamadı.'); done(); });
  }

  /* ================= SAHNE 8: Tamamlama ================= */
  function sceneOutro() {
    goScene('outro');
    var layer = $('videoLayer'), v = $('video'), last = $('videoLast');
    layer.hidden = false; v.hidden = false; last.hidden = true;
    last.src = 'assets/video_frames/outro_last.webp';
    var shown = false;
    // Video bitince son karesinde kalır; yalnızca oynatılamazsa son kare görseli gösterilir.
    function showPanel(e) {
      if (shown) return; shown = true;
      if (e && e.type === 'ended') { try { v.pause(); } catch (er) { /* */ } }
      else { last.hidden = false; v.hidden = true; try { v.pause(); } catch (er) { /* */ } }
      $('outroPanel').hidden = false;
      $('finalMessage').hidden = true;
      $('outroActions').hidden = false;
      var lis = $('outroSteps').querySelectorAll('li');
      Array.prototype.forEach.call(lis, function (li, i) { li.classList.remove('on'); later(function () { li.classList.add('on'); }, 250 + i * 450); });
    }
    v.muted = true; v.loop = false;
    v.onended = showPanel; v.onerror = showPanel;
    v.src = 'assets/videos/outro.mp4';
    var p; try { p = v.play(); } catch (e) { showPanel(); }
    if (p && p.catch) p.catch(showPanel);
    narrate(['outro_congratulations', 'outro_result', 'retry']);
  }

  $('btnReviewJournal').addEventListener('click', function () { A.sfx('button_click'); A.stopNarration(); renderJournalReview(); });
  $('btnRetry').addEventListener('click', function () {
    A.sfx('button_click');
    session.archiveCurrent();
    session.newExperiment();
    slots.forEach(function (s) { s.slot.classList.remove('has-soil'); s.slot.classList.remove('has-seed'); });
    clearPlants();
    if (V) V.reset();
    scenePlanting();
  });
  $('btnComplete').addEventListener('click', function () {
    A.stopNarration();
    A.sfx('experiment_complete');
    if (SCORM.isConnected()) { SCORM.complete(); }
    $('finalMessage').textContent = CAP.complete;
    $('finalMessage').hidden = false;
    later(function () { narrate('complete'); }, 700);
  });

  /* ---------- Saksıya tıklama ---------- */
  function onPotClick(id) {
    if (busy) return;
    if (scene === 'planting') {
      if (selectedTool) applyTool(selectedTool, id);
      else toast('Önce toprak torbasını ya da fasulye tohumunu seçelim.');
    } else if (scene === 'prediction') choosePrediction(id);
    else if (scene === 'compare') chooseObservation(id);
    else if (scene === 'growth') growthTap(id);
    else if (scene === 'watering') {
      if (!exp().pot(id).soil) return;
      quickWater(id);
    }
  }

  /* ---------- Üst kontroller ---------- */
  $('btnReplay').addEventListener('click', function () { A.sfx('button_click'); A.replay(); });
  $('btnCaptions').addEventListener('click', function () {
    captionsOn = !captionsOn;
    this.setAttribute('aria-pressed', captionsOn ? 'true' : 'false');
    var id = A.currentId();
    $('caption').hidden = !captionsOn || !id || $('guide').hidden;
    $('instruction').classList.toggle('dup', !$('caption').hidden && CAP[id] === $('instruction').textContent);
    showFloatingCaption(captionsOn && id && (scene === 'outro' || scene === 'start' || scene === 'intro') ? CAP[id] : '');
  });
  $('btnMute').addEventListener('click', function () {
    var m = !A.isMuted();
    A.setMuted(m);
    this.setAttribute('aria-pressed', m ? 'true' : 'false');
    this.setAttribute('aria-label', m ? 'Sesi aç' : 'Sesi kapat');
    this.querySelector('use').setAttribute('href', m ? '#i-mute' : '#i-sound');
  });

  $('btnMusic').addEventListener('click', function () {
    A.sfx('button_click');
    var on = !A.ambience.isEnabled();
    A.ambience.setEnabled(on);
    this.setAttribute('aria-pressed', on ? 'true' : 'false');
    this.setAttribute('aria-label', on ? 'Arka plan sesini kapat' : 'Arka plan sesini aç');
    this.querySelector('use').setAttribute('href', on ? '#i-music' : '#i-music-off');
  });

  // Tam ekran: iframe izin vermiyorsa veya desteklenmiyorsa buton gizlenir; hata verilmez.
  var docEl = document.documentElement;
  var fsEnabled = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  function isFs() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  if (!fsEnabled) $('btnFull').hidden = true;
  $('btnFull').addEventListener('click', function () {
    A.sfx('button_click');
    try {
      if (isFs()) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        var req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
        var pr = req && req.call(docEl);
        if (pr && pr.catch) pr.catch(function () { toast('Tam ekran bu ortamda kullanılamıyor.'); });
      }
    } catch (e) { toast('Tam ekran bu ortamda kullanılamıyor.'); }
  });
  function fsChange() {
    var on = isFs();
    $('btnFull').querySelector('use').setAttribute('href', on ? '#i-unfull' : '#i-full');
    $('btnFull').setAttribute('aria-label', on ? 'Tam ekrandan çık' : 'Tam ekran');
    setTimeout(fit, 60);
  }
  document.addEventListener('fullscreenchange', fsChange);
  document.addEventListener('webkitfullscreenchange', fsChange);

  // Bilgi penceresi
  var lastFocus = null;
  // Bilgi ekranı: her düğme, üst çubuktaki düğmenin o anki durumunu gösterir; dokununca ne yapacağını kısaca seslendirir.
  // HELP_AUDIO: kısa seslendirme dosyaları (assets/audio/help/*.mp3) pakete eklenince true yapılır.
  var HELP_AUDIO = true;
  // Bilgi ekranı: her durum ayrı bir düğmedir ve yazısı, üst çubukta o simgeye basınca ne olacağını söyler
  // (ör. yeşil müzik simgesi = "Müziği kapat", kırmızı sessiz simgesi = "Sesi aç"). Düğmeler yalnızca tanıtımdır;
  // dokununca kısa açıklama seslendirilir, uygulamanın gerçek ayarları değişmez.
  var HELP_ID = { replay: 'tekrar_dinle', captions_on: 'altyaziyi_ac', captions_off: 'altyaziyi_kapat', sound_off: 'sesi_kapat', sound_on: 'sesi_ac',
    music_off: 'muzigi_kapat', music_on: 'muzigi_ac', fs_on: 'tam_ekrana_gec', fs_off: 'tam_ekrandan_cik', info: 'bilgi_ekrani', next: 'ileri', save: 'kaydet' };
  var helpTimer = null;
  function refreshHelp() {
    Array.prototype.forEach.call(document.querySelectorAll('.help-btn[data-help^="fs_"]'), function (b) { b.parentNode.hidden = !fsEnabled; });
  }
  function clearSpeaking() { Array.prototype.forEach.call(document.querySelectorAll('.help-btn.speaking'), function (x) { x.classList.remove('speaking'); }); }
  Array.prototype.forEach.call(document.querySelectorAll('.help-btn'), function (b) {
    b.addEventListener('click', function () {
      clearSpeaking(); clearTimeout(helpTimer);
      b.classList.add('speaking');
      if (HELP_AUDIO) A.help(HELP_ID[b.getAttribute('data-help')], function () { b.classList.remove('speaking'); });
      else helpTimer = setTimeout(function () { b.classList.remove('speaking'); }, 1400);
    });
  });
  $('btnInfo').addEventListener('click', function () {
    A.sfx('button_click');
    lastFocus = document.activeElement;
    refreshHelp();
    $('infoDialog').hidden = false;
    $('btnInfoClose').focus();
  });
  function closeInfo() {
    A.stopHelp(); clearSpeaking(); clearTimeout(helpTimer);
    $('infoDialog').hidden = true; if (lastFocus) try { lastFocus.focus(); } catch (e) { /* */ }
  }
  $('btnInfoClose').addEventListener('click', closeInfo);
  $('infoDialog').addEventListener('click', function (e) { if (e.target === this) closeInfo(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (!$('infoDialog').hidden) closeInfo();
      else if (selectedTool) selectTool(null);
    }
  });

  /* ---------- Başlatma ---------- */
  $('btnStart').addEventListener('click', playIntro);

  // Sayfa içi kaydırma/yakınlaştırma hareketlerini engelle (günce ve bilgi penceresi hariç)
  stage.addEventListener('touchmove', function (e) {
    if (e.target.closest && e.target.closest('.notebook-page, .dialog-card')) return;
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  // Kapanışta LMS oturumunu güvenle bitir
  var finished = false;
  function finish() { if (finished) return; finished = true; try { SCORM.finish(); } catch (e) { /* */ } }
  window.addEventListener('pagehide', finish);
  window.addEventListener('beforeunload', finish);

  buildBench();
  lms = SCORM.init();
  sceneStart();
  report('start');

  // Test ve hata ayıklama için salt okunur erişim (kişisel veri içermez)
  window.STBApp = {
    get scene() { return scene; },
    get session() { return session; },
    get busy() { return busy; },
    lms: function () { return lms; },
    next: function () { return { visible: !nextBtn.hidden, enabled: isEnabled(nextBtn) }; },
    layout: { POT_CX: POT_CX, POT_SIZE: POT_SIZE, POT_TOP: POT_TOP, PLANT_SIZE: PLANT_SIZE, anchor: anchor, STEM_BASE: STEM_BASE },
    view3d: V,
    mode: V ? '3d' : '2d'
  };
})();
