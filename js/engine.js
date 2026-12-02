/*
 * Sanal Tarım Bahçem – simülasyon motoru
 * Arayüzden bağımsız durum yönetimi. DOM'a erişmez; tarayıcıda window.STBEngine,
 * Node.js testlerinde module.exports olarak kullanılır.
 *
 * Model (v2): Sürekli su miktarı girdisinden (günlük mL) bitki boyunu ve yaprak sayısını hesaplayan
 * basit bir büyüme modelidir. Sonuç hesaplanır; hazırlanmış dokuz gelişim görseli hesaplanan değere göre
 * seçilir ve ölçeklenir. Model eğitsel amaçla sadeleştirilmiştir; gerçek tarım verisi değildir.
 */
(function (root) {
  'use strict';

  var POT_IDS = ['A', 'B', 'C'];
  var DAYS = [0, 7, 14, 21];
  var WATER = ['low', 'normal', 'high'];
  var WATER_LABEL = { low: 'Az su', normal: 'Yeterli su', high: 'Fazla su' };
  var WATER_SHORT = { low: 'Az', normal: 'Yeterli', high: 'Fazla' };
  var WATER_DROPS = { low: 1, normal: 2, high: 3 };
  var PLANT = { id: 'bean', label: 'Fasulye', detail: 'Bodur fasulye' };

  /* Karşılaştırma için nitel sıralama: yeterli su bu modelde en sağlıklı gelişimi gösterir.
     Az su ve fazla su ikisi de olumsuz etki olarak modellenir; aralarında sıralama yapılmaz. */
  var HEALTH_RANK = { normal: 2, low: 1, high: 1 };

  /* ---------- Büyüme modeli ----------
     Girdi: her gün verilen su (mL, 0–200). Çıktı: t. gündeki boy (cm) ve yaprak sayısı.
     - Uygun su aralığında (yaklaşık 100 mL) bitki 21 günde yaklaşık 25 cm olur.
     - Su azaldıkça büyüme yavaşlar (kuraklık etkisi, D). 15 mL'nin altında tohum çimlenmez.
     - Su fazlalaştıkça kökler havasız kalır; bu olumsuz etki günler geçtikçe birikir (O).
     Katsayılar, hazırlanmış görsellerdeki bitki boylarıyla uyumlu olacak biçimde seçilmiştir. */
  var ML_MIN = 0, ML_MAX = 200, ML_STEP = 10;
  var H_OPT = 25;          // en uygun koşulda 21. gündeki boy (cm)
  var GERM_MIN = 15;       // çimlenme için en az günlük su (mL)
  var OPT_LOW = 100, OPT_HIGH = 110;
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function category(ml) {
    if (ml == null || isNaN(ml)) return null;
    return ml < 70 ? 'low' : ml <= 130 ? 'normal' : 'high';
  }
  function droughtFactor(ml) {
    if (ml < GERM_MIN) return 0;
    if (ml >= OPT_LOW) return 1;
    return Math.pow((ml - GERM_MIN) / (OPT_LOW - GERM_MIN), 0.35);
  }
  function excessFactor(ml, day) {
    if (ml <= OPT_HIGH) return 1;
    var f = day / 21, h = 0.3 * f + 0.7 * f * f;
    return 1 - 0.465 * (ml - OPT_HIGH) / 90 * h;
  }
  function height(ml, day) {
    if (ml == null || day <= 0) return 0;
    return H_OPT * (day / 21) * droughtFactor(ml) * excessFactor(ml, day);
  }
  function leaves(ml, day) {
    var h = height(ml, day);
    return h < 0.5 ? 0 : Math.round(2 + h * 0.5);
  }
  /** Sağlık göstergesi (0–1): yaprak rengi/solgunluğu için. */
  function health(ml, day) {
    if (ml == null) return 1;
    return Math.min(droughtFactor(ml), excessFactor(ml, Math.max(day, 7)));
  }
  function germinated(ml) { return ml != null && ml >= GERM_MIN; }
  var MODEL = { ML_MIN: ML_MIN, ML_MAX: ML_MAX, ML_STEP: ML_STEP, GERM_MIN: GERM_MIN, category: category,
    height: height, leaves: leaves, health: health, germinated: germinated, droughtFactor: droughtFactor, excessFactor: excessFactor };

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  /** Su koşulu ve güne göre gelişim görseli (0. günde görsel yoktur). */
  function plantImage(water, day) {
    if (!water || WATER.indexOf(water) < 0) return null;
    if (DAYS.indexOf(day) < 0) throw new Error('Geçersiz deney günü: ' + day);
    if (day === 0) return null;
    return 'assets/plants/bean/bean_' + water + '_day' + pad2(day) + '.webp';
  }

  function newPot(id) {
    return {
      id: id,
      soil: false,
      seed: false,
      plant: PLANT.id,
      water: null,
      ml: null,
      day: 0,
      image: null,
      observations: { leaves: '', growth: '' }
    };
  }

  function Experiment(number) {
    this.number = number;
    this.pots = POT_IDS.map(newPot);
    this.day = 0;
    this.maxDay = 0;          // gün göstergesinde ulaşılan en ileri gün
    this.phase = 'planting'; // planting -> watering -> prediction -> growth -> compare -> journal -> done
    this.prediction = null;
    this.observationChoice = null;
    this.observationAttempts = [];
    this.lockedConditions = null;
    this.journal = { q1: '', q2: '' };
    this.journalComplete = false;
  }

  Experiment.prototype.pot = function (id) {
    for (var i = 0; i < this.pots.length; i++) if (this.pots[i].id === id) return this.pots[i];
    throw new Error('Bilinmeyen saksı: ' + id);
  };

  /* ---------- Sahne 2: toprak ve tohum ---------- */
  Experiment.prototype.fillSoil = function (id) {
    if (this.phase !== 'planting') return { ok: false, reason: 'phase' };
    var p = this.pot(id);
    if (p.soil) return { ok: false, reason: 'already-soil' };
    p.soil = true;
    return { ok: true };
  };

  Experiment.prototype.plantSeed = function (id) {
    if (this.phase !== 'planting') return { ok: false, reason: 'phase' };
    var p = this.pot(id);
    if (!p.soil) return { ok: false, reason: 'no-soil' };
    if (p.seed) return { ok: false, reason: 'already-seed' };
    p.seed = true;
    return { ok: true };
  };

  Experiment.prototype.allPlanted = function () {
    return this.pots.every(function (p) { return p.soil && p.seed; });
  };

  Experiment.prototype.finishPlanting = function () {
    if (!this.allPlanted()) return { ok: false, reason: 'incomplete' };
    this.phase = 'watering';
    return { ok: true };
  };

  /* ---------- Sahne 3: sulama ---------- */
  /** Su miktarı mL olarak verilir (0–200). Geriye uyumluluk için 'low'/'normal'/'high' de kabul edilir. */
  var CAT_DEFAULT_ML = { low: 40, normal: 100, high: 170 };
  Experiment.prototype.setWater = function (id, ml) {
    if (this.phase !== 'watering') return { ok: false, reason: 'phase' };
    if (typeof ml === 'string') ml = CAT_DEFAULT_ML[ml];
    if (typeof ml !== 'number' || isNaN(ml)) return { ok: false, reason: 'invalid' };
    ml = clamp(Math.round(ml / ML_STEP) * ML_STEP, ML_MIN, ML_MAX);
    var water = category(ml);
    var p = this.pot(id);
    p.ml = ml;
    p.water = water;
    var duplicate = this.number === 1 && this.pots.some(function (o) { return o.id !== id && o.water === water; });
    return { ok: true, duplicate: duplicate };
  };

  /** Saksının suyunu sıfırlar (öğrenci yeniden sulamak isterse). */
  Experiment.prototype.clearWater = function (id) {
    if (this.phase !== 'watering') return { ok: false, reason: 'phase' };
    var p = this.pot(id); p.ml = null; p.water = null;
    return { ok: true };
  };

  Experiment.prototype.waterValidation = function () {
    var chosen = this.pots.filter(function (p) { return !!p.water; });
    if (chosen.length < 3) return { ok: false, reason: 'missing' };
    if (this.number === 1) {
      var set = {};
      this.pots.forEach(function (p) { set[p.water] = true; });
      if (Object.keys(set).length !== 3) return { ok: false, reason: 'not-different' };
    }
    return { ok: true };
  };

  Experiment.prototype.finishWatering = function () {
    var v = this.waterValidation();
    if (!v.ok) return v;
    this.phase = 'prediction';
    return { ok: true };
  };

  /* ---------- Sahne 4: tahmin ---------- */
  Experiment.prototype.setPrediction = function (id) {
    if (this.phase !== 'prediction') return { ok: false, reason: 'phase' };
    this.pot(id);
    this.prediction = id;
    return { ok: true };
  };

  /* ---------- Sahne 5: gelişim ---------- */
  Experiment.prototype.start = function () {
    if (this.phase !== 'prediction') return { ok: false, reason: 'phase' };
    if (!this.prediction) return { ok: false, reason: 'no-prediction' };
    // Deney başlangıç koşulları kaydedilir ve deney süresince değiştirilemez.
    this.lockedConditions = Object.freeze({
      plant: PLANT.id,
      soil: 'aynı toprak',
      potSize: 'aynı büyüklükte saksı',
      light: 'aynı ışık',
      temperature: 'aynı sıcaklık',
      water: Object.freeze(this.pots.reduce(function (o, p) { o[p.id] = p.water; return o; }, {})),
      ml: Object.freeze(this.pots.reduce(function (o, p) { o[p.id] = p.ml; return o; }, {}))
    });
    this.phase = 'growth';
    this.day = 0;
    this.maxDay = 0;
    this._syncPots();
    return { ok: true };
  };

  Experiment.prototype._syncPots = function () {
    var self = this;
    this.pots.forEach(function (p) {
      p.day = self.day;
      var ml = self.lockedConditions ? self.lockedConditions.ml[p.id] : p.ml;
      p.image = germinated(ml) ? plantImage(self.lockedConditions ? self.lockedConditions.water[p.id] : p.water, self.day) : null;
      p.height = height(ml, self.day);
      p.leafCount = leaves(ml, self.day);
    });
  };

  /** Bir saksının 0, 7, 14 ve 21. gün ölçümleri. */
  Experiment.prototype.measurements = function (id) {
    var ml = this.lockedConditions ? this.lockedConditions.ml[id] : this.pot(id).ml;
    return DAYS.map(function (d) { return { day: d, height: height(ml, d), leaves: leaves(ml, d) }; });
  };

  Experiment.prototype.canAdvance = function () { return this.phase === 'growth' && this.day < 21; };

  Experiment.prototype.advance = function () {
    if (!this.canAdvance()) return { ok: false, reason: this.day >= 21 ? 'max-day' : 'phase' };
    this.day += 7;
    if (this.day > this.maxDay) this.maxDay = this.day;
    this._syncPots();
    return { ok: true, day: this.day, finished: this.day === 21 };
  };

  /**
   * Gün göstergesi: öğrenci göstergeyi ileri ve geri hareket ettirerek 0, 7, 14 ve 21. günleri
   * inceleyebilir. Su koşulları değişmez; yalnızca gösterilen gün değişir.
   */
  Experiment.prototype.setDay = function (d) {
    if (this.phase !== 'growth') return { ok: false, reason: 'phase' };
    if (DAYS.indexOf(d) < 0) return { ok: false, reason: 'day' };
    var firstVisit = d > this.maxDay;
    this.day = d;
    if (firstVisit) this.maxDay = d;
    this._syncPots();
    return { ok: true, day: d, firstVisit: firstVisit, finished: this.maxDay === 21 };
  };

  /* ---------- Sahne 6: karşılaştırma ---------- */
  Experiment.prototype.bestPots = function () {
    var ml = this.lockedConditions ? this.lockedConditions.ml : null;
    if (!ml) return [];
    // Hesaplanan 21. gün boyu en yüksek olan saksı(lar); 0,5 cm'den küçük farklar gözle ayırt edilemez sayılır.
    var h = POT_IDS.map(function (id) { return height(ml[id], 21); });
    var best = Math.max.apply(null, h);
    return POT_IDS.filter(function (id, i) { return best - h[i] < 0.5; });
  };

  Experiment.prototype.allSameCondition = function () {
    var w = this.lockedConditions && this.lockedConditions.ml;
    return !!w && w.A === w.B && w.B === w.C;
  };

  Experiment.prototype.goCompare = function () {
    if (this.phase !== 'growth' || this.maxDay !== 21) return { ok: false, reason: 'phase' };
    this.day = 21;
    this._syncPots();
    this.phase = 'compare';
    return { ok: true };
  };

  Experiment.prototype.chooseObservation = function (id) {
    if (this.phase !== 'compare') return { ok: false, reason: 'phase' };
    this.pot(id);
    var consistent = this.bestPots().indexOf(id) >= 0;
    this.observationAttempts.push({ pot: id, consistent: consistent });
    this.observationChoice = id;
    return { ok: true, consistent: consistent };
  };

  Experiment.prototype.observationConsistent = function () {
    return !!this.observationChoice && this.bestPots().indexOf(this.observationChoice) >= 0;
  };

  Experiment.prototype.goJournal = function () {
    if (this.phase !== 'compare' || !this.observationConsistent()) return { ok: false, reason: 'phase' };
    this.phase = 'journal';
    return { ok: true };
  };

  /* ---------- Sahne 7: bitki güncesi ---------- */
  Experiment.prototype.setObservation = function (id, field, value) {
    if (field !== 'leaves' && field !== 'growth') throw new Error('Geçersiz alan');
    this.pot(id).observations[field] = String(value || '');
  };

  Experiment.prototype.setAnswer = function (q, value) {
    if (q !== 'q1' && q !== 'q2') throw new Error('Geçersiz soru');
    this.journal[q] = String(value || '');
  };

  Experiment.prototype.journalMissing = function () {
    var missing = [];
    this.pots.forEach(function (p) {
      if (!p.observations.leaves) missing.push(p.id + '-leaves');
      if (!p.observations.growth) missing.push(p.id + '-growth');
    });
    if (!this.journal.q1.trim()) missing.push('q1');
    if (!this.journal.q2.trim()) missing.push('q2');
    return missing;
  };

  Experiment.prototype.completeJournal = function () {
    var m = this.journalMissing();
    if (m.length) return { ok: false, missing: m };
    this.journalComplete = true;
    this.phase = 'done';
    return { ok: true };
  };

  /** Bitki güncesi için salt okunur özet (önceki deneylerin kaydı). */
  Experiment.prototype.snapshot = function () {
    var w = this.lockedConditions ? this.lockedConditions.water : {};
    var mlc = this.lockedConditions ? this.lockedConditions.ml : {};
    var self = this;
    return {
      number: this.number,
      plant: PLANT.label,
      prediction: this.prediction,
      observationChoice: this.observationChoice,
      allSame: this.allSameCondition(),
      pots: this.pots.map(function (p) {
        return {
          id: p.id,
          water: w[p.id] || p.water,
          ml: mlc[p.id] != null ? mlc[p.id] : p.ml,
          germinated: germinated(mlc[p.id] != null ? mlc[p.id] : p.ml),
          image: germinated(mlc[p.id] != null ? mlc[p.id] : p.ml) ? plantImage(w[p.id] || p.water, 21) : null,
          measurements: self.measurements(p.id),
          leaves: p.observations.leaves,
          growth: p.observations.growth
        };
      }),
      q1: this.journal.q1,
      q2: this.journal.q2,
      complete: this.journalComplete
    };
  };

  /* ---------- Oturum ---------- */
  function Session() {
    this.history = []; // tamamlanmış deneylerin anlık kayıtları (yalnızca bu oturumda, bellekte)
    this.current = new Experiment(1);
  }

  Session.prototype.newExperiment = function () {
    if (this.current && this.current.journalComplete) {
      var snap = this.current.snapshot();
      var exists = this.history.some(function (h) { return h.number === snap.number; });
      if (!exists) this.history.push(snap);
    }
    this.current = new Experiment(this.current.number + 1);
    return this.current;
  };

  Session.prototype.archiveCurrent = function () {
    if (this.current && this.current.journalComplete) {
      var snap = this.current.snapshot();
      var idx = -1;
      this.history.forEach(function (h, i) { if (h.number === snap.number) idx = i; });
      if (idx >= 0) this.history[idx] = snap; else this.history.push(snap);
    }
    return this.history.slice();
  };

  var api = {
    POT_IDS: POT_IDS, DAYS: DAYS, WATER: WATER, WATER_LABEL: WATER_LABEL, WATER_SHORT: WATER_SHORT,
    WATER_DROPS: WATER_DROPS, PLANT: PLANT, MODEL: MODEL, plantImage: plantImage, Experiment: Experiment, Session: Session
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.STBEngine = api;
})(typeof window !== 'undefined' ? window : this);
