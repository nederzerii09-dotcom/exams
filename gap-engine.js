/*!
 * GapEngine v1.0 — محرك الفجوات بين التقويم المستمر والاختبار النهائي
 * بلا أي اعتماد خارجي (Vanilla JS) · يعمل داخل المتصفح (PWA) أو Node.js
 *
 * الاستخدام في التطبيق:
 *   <script src="gap-engine.js"></script>
 *   const res = GapEngine.analyze(students, settings);   // settings اختيارية
 *
 * شكل الطالب:
 *   { id:'1', name:'...', scores:{ q1:4, q2:5, t1:8, t2:9, report:10 }, final:34 }
 *   (القيمة الناقصة = null أو غير موجودة، ولا تُعامل كصفر)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GapEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ───────────── الإعدادات الافتراضية (كلها يعدّلها المعلم من إعدادات التطبيق) ───────────── */
  var DEFAULTS = {
    components: [
      { key: 'q1',     label: 'قصير 1',  max: 5 },
      { key: 'q2',     label: 'قصير 2',  max: 5 },
      { key: 't1',     label: 'اختبار 1', max: 10 },
      { key: 't2',     label: 'اختبار 2', max: 10 },
      { key: 'report', label: 'التقرير', max: 10 }
    ],
    finalMax: 60,
    gapMedium: 10,      // نقاط مئوية: من هنا فجوة متوسطة
    gapHigh: 20,        // نقاط مئوية: من هنا فجوة مرتفعة
    passMark: 50,       // حد النجاح (%) — لحساب من هم دونه
    cut: 65,            // حد الأداء المرتفع/المنخفض لتصنيف الأرباع (%)
    zFlag: 1.0,         // حد الفجوة المعيارية لتمييز الحالات الفردية
    rWeak: 0.5,         // ارتباط أقل منه = ضعف التوافق بين الأداتين
    rStrong: 0.7,
    minN: 5,            // أقل عدد طلاب لحساب الارتباط
    bands: [            // مستويات الأداء (على النسبة النهائية) — قابلة للتعديل
      { key: 'A', min: 90 }, { key: 'B', min: 80 }, { key: 'C', min: 65 },
      { key: 'D', min: 50 }, { key: 'E', min: 0 }
    ]
  };

  function merge(base, over) {
    var o = {}, k;
    for (k in base) o[k] = base[k];
    if (over) for (k in over) if (over[k] !== undefined) o[k] = over[k];
    return o;
  }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function r1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }
  function r2(v) { return v === null || v === undefined ? null : Math.round(v * 100) / 100; }

  /* ───────────── إحصاء أساسي ───────────── */
  function mean(a) { if (!a.length) return null; var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function sd(a) {                       // انحراف معياري للعينة (n-1)
    if (a.length < 2) return null;
    var m = mean(a), s = 0;
    for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m);
    return Math.sqrt(s / (a.length - 1));
  }
  function pearson(x, y) {
    var n = x.length;
    if (n < 3 || n !== y.length) return null;
    var mx = mean(x), my = mean(y), sxy = 0, sxx = 0, syy = 0;
    for (var i = 0; i < n; i++) {
      sxy += (x[i] - mx) * (y[i] - my);
      sxx += (x[i] - mx) * (x[i] - mx);
      syy += (y[i] - my) * (y[i] - my);
    }
    if (sxx === 0 || syy === 0) return null;
    return sxy / Math.sqrt(sxx * syy);
  }
  function ranks(a) {                    // الرتبة 1 = الأعلى، والتساوي = متوسط الرتب
    var idx = a.map(function (v, i) { return { v: v, i: i }; })
               .sort(function (p, q) { return q.v - p.v; });
    var out = new Array(a.length), i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && idx[j + 1].v === idx[i].v) j++;
      var avg = (i + j) / 2 + 1;
      for (var k = i; k <= j; k++) out[idx[k].i] = avg;
      i = j + 1;
    }
    return out;
  }

  /* ───────────── 1) مؤشرات الطالب ───────────── */
  function caOf(student, cfg) {
    var got = 0, max = 0, missing = [];
    cfg.components.forEach(function (c) {
      var v = student.scores ? student.scores[c.key] : null;
      if (isNum(v)) { got += Math.min(v, c.max); max += c.max; } else missing.push(c.key);
    });
    return { got: got, max: max, pct: max ? got / max * 100 : null, partial: missing.length > 0 && max > 0, missing: missing };
  }
  function bandOf(pct, cfg) {
    var b = cfg.bands.slice().sort(function (p, q) { return q.min - p.min; });
    for (var i = 0; i < b.length; i++) if (pct >= b[i].min) return b[i].key;
    return b[b.length - 1].key;
  }
  function severity(gap, cfg) {
    var a = Math.abs(gap), level = a >= cfg.gapHigh ? 'high' : a >= cfg.gapMedium ? 'medium' : 'low';
    var dir = level === 'low' ? 'aligned' : (gap > 0 ? 'inflated' : 'under');
    return { level: level, direction: dir };
  }
  function quadrant(caPct, finPct, cfg) {
    var h1 = caPct >= cfg.cut, h2 = finPct >= cfg.cut;
    return h1 && h2 ? 'HH' : h1 && !h2 ? 'HL' : !h1 && h2 ? 'LH' : 'LL';
  }
  var QUAD_LABEL = {
    HH: 'أداء مرتفع متسق',
    HL: 'مستمر مرتفع / نهائي منخفض',
    LH: 'نهائي أعلى من المستمر',
    LL: 'ضعف متسق'
  };
  var QUAD_PLAN = {
    HH: 'إثراء',
    HL: 'تعزيز ومواءمة الأدوات مع مستوى النهائي',
    LH: 'تنويع أدوات التقويم المستمر وبناء الثقة',
    LL: 'علاج'
  };

  // قائمة من هم دون حد النجاح: العدد والنسبة والأسماء (الأضعف أولًا)
  function listBelow(rows, field, mark, total) {
    var l = rows.filter(function (r) { return r[field] < mark; })
                .sort(function (a, b) { return a[field] - b[field]; });
    var n = total || rows.length;
    return { count: l.length, pct: n ? r1(l.length / n * 100) : null,
             names: l.map(function (r) { return r.name; }) };
  }

  /* ───────────── 2) التحليل الكامل للصف ───────────── */
  function analyze(students, settings) {
    var cfg = merge(DEFAULTS, settings);
    var rows = [], excluded = [];

    students.forEach(function (s) {
      var ca = caOf(s, cfg);
      if (ca.pct === null || !isNum(s.final)) { excluded.push({ id: s.id, name: s.name, reason: ca.pct === null ? 'no_ca' : 'no_final' }); return; }
      var fin = Math.min(s.final, cfg.finalMax) / cfg.finalMax * 100;
      rows.push({ id: s.id, name: s.name, scores: s.scores, caScore: ca.got, caMax: ca.max, caPct: ca.pct,
                  finalScore: s.final, finalPct: fin, gap: ca.pct - fin, partialCA: ca.partial, missing: ca.missing });
    });

    var caArr = rows.map(function (r) { return r.caPct; });
    var finArr = rows.map(function (r) { return r.finalPct; });
    var mCA = mean(caArr), mF = mean(finArr), sCA = sd(caArr), sF = sd(finArr);
    var rCA = ranks(caArr), rF = ranks(finArr);

    rows.forEach(function (r, i) {
      var zc = sCA ? (r.caPct - mCA) / sCA : 0, zf = sF ? (r.finalPct - mF) / sF : 0;
      var sev = severity(r.gap, cfg);
      r.zCA = r2(zc); r.zFinal = r2(zf); r.zGap = r2(zc - zf);
      r.rankCA = rCA[i]; r.rankFinal = rF[i];
      r.rankShift = rF[i] - rCA[i];                 // موجب = هبط ترتيبه في النهائي
      r.severity = sev.level; r.direction = sev.direction;
      r.quadrant = quadrant(r.caPct, r.finalPct, cfg);
      r.quadrantLabel = QUAD_LABEL[r.quadrant];
      r.suggestedPlan = QUAD_PLAN[r.quadrant];
      r.band = bandOf(r.finalPct, cfg);
      r.flagZ = Math.abs(r.zGap) >= cfg.zFlag;
      r.belowPassFinal = r.finalPct < cfg.passMark;
      r.belowPassCA = r.caPct < cfg.passMark;
    });

    /* مؤشرات الصف */
    var gaps = rows.map(function (r) { return r.gap; });
    var rOverall = rows.length >= cfg.minN ? pearson(caArr, finArr) : null;

    var comps = cfg.components.map(function (c) {
      var pairs = rows.filter(function (r) { return isNum(r.scores && r.scores[c.key]); });
      var pcts = pairs.map(function (r) { return Math.min(r.scores[c.key], c.max) / c.max * 100; });
      var fins = pairs.map(function (r) { return r.finalPct; });
      var m = mean(pcts), mf = mean(fins);
      return { key: c.key, label: c.label, max: c.max, n: pairs.length,
               meanPct: r1(m), gapVsFinal: m === null ? null : r1(m - mf),
               rWithFinal: pairs.length >= cfg.minN ? r2(pearson(pcts, fins)) : null };
    });

    var sevCount = { low: 0, medium: 0, high: 0 }, quadCount = { HH: 0, HL: 0, LH: 0, LL: 0 }, bandCount = {};
    cfg.bands.forEach(function (b) { bandCount[b.key] = 0; });
    rows.forEach(function (r) { sevCount[r.severity]++; quadCount[r.quadrant]++; bandCount[r.band]++; });

    var cls = {
      n: rows.length, excluded: excluded,
      meanCA: r1(mCA), meanFinal: r1(mF), meanGap: r1(mCA === null ? null : mCA - mF),
      sdGap: r1(sd(gaps)), rCAFinal: r2(rOverall), rSquared: rOverall === null ? null : r2(rOverall * rOverall),
      severityCount: sevCount, quadrantCount: quadCount, bandCount: bandCount,
      belowPassFinal: listBelow(rows, 'finalPct', cfg.passMark),
      belowPassCA: listBelow(rows, 'caPct', cfg.passMark),
      belowPassOnlyFinal: listBelow(rows.filter(function (r) { return r.caPct >= cfg.passMark; }), 'finalPct', cfg.passMark, rows.length),
      passRateFinal: rows.length ? r1(rows.filter(function (r) { return r.finalPct >= cfg.passMark; }).length / rows.length * 100) : null
    };
    var out = { config: cfg, students: rows, components: comps, cls: cls };
    out.findings = diagnose(out);
    out.plan = buildPlan(out);
    return out;
  }

  /* ───────────── 3) التشخيص التلقائي (نصوص جاهزة للتقرير) ───────────── */
  function diagnose(res) {
    var cfg = res.config, c = res.cls, f = [];
    if (!c.n) return ['لا توجد بيانات كافية لحساب الفجوات.'];
    var g = c.meanGap;
    if (g >= cfg.gapHigh) f.push('فجوة مرتفعة بين التقويم المستمر (' + c.meanCA + '%) والنهائي (' + c.meanFinal + '%) بفارق ' + g + ' نقطة؛ أدوات المستمر لا تُدرّب الطلبة على مستوى مهارات النهائي.');
    else if (g >= cfg.gapMedium) f.push('فجوة متوسطة بفارق ' + g + ' نقطة تستدعي مواءمة جزئية بين أدوات المستمر ومواصفات النهائي.');
    else if (g <= -cfg.gapMedium) f.push('أداء النهائي أعلى من المستمر بفارق ' + Math.abs(g) + ' نقطة؛ راجع صرامة أدوات المستمر أو تنوعها.');
    else f.push('التقويم المستمر والنهائي متقاربان (فارق ' + g + ' نقطة).');

    if (c.rCAFinal !== null) {
      if (c.rCAFinal < cfg.rWeak) f.push('الارتباط بين الأداتين ضعيف (r = ' + c.rCAFinal + ')؛ المستمر لا يتنبأ بالنهائي، والمشكلة في تصميم الأدوات أكثر منها في الطلبة.');
      else if (c.rCAFinal < cfg.rStrong) f.push('ارتباط متوسط (r = ' + c.rCAFinal + ')؛ يقيس المستمر جزءًا مما يقيسه النهائي.');
      else f.push('ارتباط قوي (r = ' + c.rCAFinal + ')؛ المستمر مؤشر جيد للنهائي.');
    } else f.push('عدد الطلبة أقل من ' + cfg.minN + '، فلا يُحسب الارتباط بثقة.');

    var withGap = res.components.filter(function (x) { return x.gapVsFinal !== null; })
                    .sort(function (a, b) { return b.gapVsFinal - a.gapVsFinal; });
    if (withGap.length && withGap[0].gapVsFinal >= cfg.gapMedium)
      f.push('أكبر المكوّنات تضخمًا مقارنةً بالنهائي: ' + withGap[0].label + ' (' + withGap[0].meanPct + '%، فارق ' + withGap[0].gapVsFinal + ').');
    var weak = res.components.filter(function (x) { return x.rWithFinal !== null; })
                    .sort(function (a, b) { return a.rWithFinal - b.rWithFinal; });
    if (weak.length) f.push('أضعف المكوّنات ارتباطًا بالنهائي: ' + weak[0].label + ' (r = ' + weak[0].rWithFinal + ').');

    var bf = c.belowPassFinal, bo = c.belowPassOnlyFinal;
    f.push('دون ' + cfg.passMark + '% في النهائي: ' + bf.count + ' طالبًا (' + bf.pct + '%)' + (bo.count ? ' منهم ' + bo.count + ' كان مستمرهم ' + cfg.passMark + '% فأكثر، أي نجحوا في المستمر وأخفقوا في النهائي.' : '.'));
    var hl = c.quadrantCount.HL, ll = c.quadrantCount.LL;
    if (hl) f.push(hl + ' طالبًا (' + r1(hl / c.n * 100) + '%) مستمرهم مرتفع ونهائيهم منخفض.');
    if (ll) f.push(ll + ' طالبًا (' + r1(ll / c.n * 100) + '%) ضعفهم متسق في الأداتين.');
    return f;
  }

  /* ───────────── 4) فجوة المهارات (الربط بتحليل المفردات) ───────────── */
  // الإدخال: مصفوفة { skill, bloom, earned, max } مجمّعة على مستوى الصف لكل مفردة
  function aggregate(items, key) {
    var m = {};
    items.forEach(function (it) {
      var k = it[key]; if (!k) return;
      if (!m[k]) m[k] = { key: k, earned: 0, max: 0 };
      m[k].earned += it.earned || 0; m[k].max += it.max || 0;
    });
    return m;
  }
  function skillGap(caItems, finalItems, key, settings) {
    var cfg = merge(DEFAULTS, settings); key = key || 'skill';
    var a = aggregate(caItems, key), b = aggregate(finalItems, key), keys = {}, k;
    for (k in a) keys[k] = 1; for (k in b) keys[k] = 1;
    var rows = Object.keys(keys).map(function (k) {
      var pa = a[k] && a[k].max ? a[k].earned / a[k].max * 100 : null;
      var pb = b[k] && b[k].max ? b[k].earned / b[k].max * 100 : null;
      var gap = pa !== null && pb !== null ? pa - pb : null;
      return { key: k, caPct: r1(pa), finalPct: r1(pb), gap: r1(gap),
               status: gap === null ? (pa === null ? 'لم تُقَس في المستمر' : 'لم تُقَس في النهائي') :
                       Math.abs(gap) >= cfg.gapHigh ? 'فجوة مرتفعة' : Math.abs(gap) >= cfg.gapMedium ? 'فجوة متوسطة' : 'متوافقة' };
    });
    rows.sort(function (p, q) { return (q.gap === null ? -999 : Math.abs(q.gap)) - (p.gap === null ? -999 : Math.abs(p.gap)); });
    return rows;
  }
  // مؤشر التوافق = تقاطع توزيعي النسب (0 = لا توافق، 1 = توافق تام)
  function alignment(caItems, finalItems, key) {
    key = key || 'bloom';
    var a = aggregate(caItems, key), b = aggregate(finalItems, key), keys = {}, k, ta = 0, tb = 0;
    for (k in a) { keys[k] = 1; ta += a[k].max; } for (k in b) { keys[k] = 1; tb += b[k].max; }
    var idx = 0, missing = [];
    var rows = Object.keys(keys).map(function (k) {
      var sa = ta && a[k] ? a[k].max / ta : 0, sb = tb && b[k] ? b[k].max / tb : 0;
      idx += Math.min(sa, sb);
      if (sb > 0 && sa === 0) missing.push(k);
      return { key: k, caShare: r1(sa * 100), finalShare: r1(sb * 100), diff: r1((sa - sb) * 100) };
    });
    return { index: r2(idx), rows: rows, missingInCA: missing };
  }

  /* ───────────── 5) خطة المعالجة (بصيغة جدول التطبيق) ───────────── */
  var PLAN_LIB = {
    remediation: {
      title: 'خطة علاجية', causes: ['ضعف المهارات الأساسية', 'اعتماد على السرد اللفظي دون الوسائل البصرية'],
      strategy: ['التعلم بالنمذجة', 'بطاقات المفاهيم', 'التعلم بالأقران'], tool: 'اختبار تشخيصي قبلي وبعدي + كراسة متابعة أسبوعية',
      weeks: [2, 8], target: 'رفع نسبة الإتقان للمهارات الأساسية'
    },
    reinforcement: {
      title: 'خطة تعزيز', causes: ['اقتصار المستمر على أسئلة مباشرة وحفظ', 'قلة التدريب على صيغة النهائي'],
      strategy: ['اختبارات قصيرة بمواصفات النهائي', 'تحليل وثائق وبيانات في مجموعات'], tool: 'اختباران قصيران بمواصفات النهائي',
      weeks: [2, 10], target: 'انتقال نصف الفئة إلى مستوى أعلى'
    },
    enrichment: {
      title: 'خطة إثرائية', causes: ['محدودية المشاريع والأنشطة العليا'],
      strategy: ['دراسات حالة مصغرة', 'قيادة حلقات النقاش', 'نماذج أسئلة القدرات العليا'], tool: 'ملف المشاريع + تقييم العروض',
      weeks: [3, 11], target: 'المحافظة على المستوى والمشاركة في المسابقات'
    },
    alignment: {
      title: 'مواءمة أدوات التقويم', causes: ['أدوات المستمر أدنى مستوى معرفيًا من النهائي'],
      strategy: ['رفع نسبة مفردات التحليل والاستنتاج في القصيرين والاختبارين', 'اعتماد مواصفات النهائي نفسها'], tool: 'مصفوفة التوافق (بلوم × المهارة)',
      weeks: [1, 6], target: 'رفع مؤشر التوافق وخفض الفجوة تحت حد المعلم'
    }
  };

  function buildPlan(res) {
    var cfg = res.config, S = res.students, plan = [];
    function grp(filter) { return S.filter(filter); }
    var top = grp(function (r) { return r.band === 'A' || r.band === 'B'; });
    var mid = grp(function (r) { return r.band === 'C'; });
    var low = grp(function (r) { return r.band === 'D' || r.band === 'E'; });
    function row(kind, label, list) {
      if (!list.length) return;
      var p = PLAN_LIB[kind], m = mean(list.map(function (r) { return r.finalPct; }));
      var hl = list.filter(function (r) { return r.quadrant === 'HL'; }).length;
      plan.push({ kind: kind, group: label, count: list.length, names: list.map(function (r) { return r.name; }),
                  meanFinal: r1(m), meanGap: r1(mean(list.map(function (r) { return r.gap; }))), highGapCount: list.filter(function (r) { return r.severity === 'high'; }).length,
                  inflatedCount: hl, causes: p.causes, strategy: p.strategy, tool: p.tool, weeks: p.weeks, target: p.target,
                  indicator: 'قياس الأثر بالمكسب المعياري g ≥ 0.3 على المهارة نفسها' });
    }
    row('remediation', 'دون المستوى (د / هـ)', low);
    row('reinforcement', 'المتوسطون (ج)', mid);
    row('enrichment', 'المجيدون (أ / ب)', top);
    if (res.cls.meanGap >= cfg.gapMedium || (res.cls.rCAFinal !== null && res.cls.rCAFinal < cfg.rWeak))
      plan.push({ kind: 'alignment', group: 'تصميم أدوات التقويم (للمعلم)', count: null, names: [], causes: PLAN_LIB.alignment.causes,
                  strategy: PLAN_LIB.alignment.strategy, tool: PLAN_LIB.alignment.tool, weeks: PLAN_LIB.alignment.weeks, target: PLAN_LIB.alignment.target,
                  indicator: 'انخفاض الفجوة الصفية إلى أقل من ' + cfg.gapMedium + ' نقاط' });
    return plan;
  }

  /* ───────────── 6) قياس أثر المعالجة (المكسب المعياري لهيك) ───────────── */
  function normalizedGain(pre, post) {
    if (!isNum(pre) || !isNum(post)) return null;
    if (pre >= 100) return null;
    var g = (post - pre) / (100 - pre);
    return { g: r2(g), level: g >= 0.7 ? 'مرتفع' : g >= 0.3 ? 'متوسط' : 'منخفض' };
  }
  function classGain(prePcts, postPcts) {   // g الصفّي من المتوسطات
    return normalizedGain(mean(prePcts), mean(postPcts));
  }
  function gapClosed(preGap, postGap) {      // نسبة الفجوة المغلقة
    if (!isNum(preGap) || !isNum(postGap) || preGap === 0) return null;
    return r1((1 - postGap / preGap) * 100);
  }

  return {
    version: '1.0', DEFAULTS: DEFAULTS, QUAD_LABEL: QUAD_LABEL,
    analyze: analyze, skillGap: skillGap, alignment: alignment,
    normalizedGain: normalizedGain, classGain: classGain, gapClosed: gapClosed,
    _stats: { mean: mean, sd: sd, pearson: pearson, ranks: ranks }
  };
});
