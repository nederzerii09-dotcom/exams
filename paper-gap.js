/*!
 * PaperGap v1.0 — تحليل الورقة الاختبارية وفجوة المهارات بين التقويم المستمر والنهائي
 * بلا اعتماد خارجي · متصفح / PWA / Node.js
 *
 * شكل الاختبار (exam):
 * {
 *   id:'q1', title:'القصير 1', type:'ca' | 'final',
 *   students:['id1','id2',...],              // اختياري: لمطابقة الطلبة بين الاختبارات
 *   items:[
 *     { id:'س1', skill:'قراءة الخرائط', bloom:'تطبيق', max:2,
 *       scores:[2,1,0,2,...] },              // درجة كل طالب (null = غائب/بلا إجابة)
 *     { id:'س2', skill:'تحليل الجداول', bloom:'تحليل', max:3, pct:41.5 }   // أو نسبة صفية جاهزة
 *   ]
 * }
 *
 * الاستخدام:
 *   const a = PaperGap.analyzeExam(exam);                 // مؤشرات المفردات والاختبار
 *   const g = PaperGap.compare([q1,q2,t1,t2], finalExam); // فجوة المهارات والتوافق
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PaperGap = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = {
    gapMedium: 10, gapHigh: 20,          // نقاط مئوية (قابلة للتعديل)
    easy: 80, hard: 50, veryHard: 30,    // حدود الصعوبة (% إجابة صحيحة)
    discLow: 0.20, discGood: 0.30,       // حدود التمييز (ارتباط المفردة بالمجموع)
    minN: 10,                            // أقل عدد طلبة لمؤشرات التمييز والثبات
    minItemsPerSkill: 3,                 // أقل عدد مفردات لثقة فجوة المهارة
    alphaLow: 0.6, alphaGood: 0.7,
    cdiGap: 0.5                          // فرق مؤشر المستوى المعرفي المعتبر
  };

  function merge(b, o) { var r = {}, k; for (k in b) r[k] = b[k]; if (o) for (k in o) if (o[k] !== undefined) r[k] = o[k]; return r; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function r1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }
  function r2(v) { return v === null || v === undefined ? null : Math.round(v * 100) / 100; }
  function mean(a) { if (!a.length) return null; var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function variance(a) { if (a.length < 2) return null; var m = mean(a), s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return s / (a.length - 1); }
  function sd(a) { var v = variance(a); return v === null ? null : Math.sqrt(v); }
  function pearson(x, y) {
    var n = x.length; if (n < 3) return null;
    var mx = mean(x), my = mean(y), sxy = 0, sxx = 0, syy = 0;
    for (var i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); syy += (y[i] - my) * (y[i] - my); }
    if (!sxx || !syy) return null; return sxy / Math.sqrt(sxx * syy);
  }

  /* ───────── مستويات بلوم (تُوحَّد الكتابة العربية والإنجليزية) ───────── */
  function norm(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[\u064B-\u0652]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim().toLowerCase();
  }
  var BLOOM = {
    1: ['تذكر', 'معرفه', 'حفظ', 'استرجاع', 'remember', 'knowledge'],
    2: ['فهم', 'استيعاب', 'understand', 'comprehension'],
    3: ['تطبيق', 'apply', 'application'],
    4: ['تحليل', 'analyze', 'analyse', 'analysis'],
    5: ['تقييم', 'تقويم', 'evaluate', 'evaluation'],
    6: ['ابداع', 'تركيب', 'ابتكار', 'انشاء', 'create', 'synthesis']
  };
  var BLOOM_LABEL = { 1: 'تذكر', 2: 'فهم', 3: 'تطبيق', 4: 'تحليل', 5: 'تقييم', 6: 'إبداع' };
  function bloomLevel(b) {
    if (isNum(b) && b >= 1 && b <= 6) return b;
    var n = norm(b), k, i;
    if (/^[1-6]$/.test(n)) return +n;
    for (k in BLOOM) for (i = 0; i < BLOOM[k].length; i++) if (n === BLOOM[k][i] || n.indexOf(BLOOM[k][i]) === 0) return +k;
    return null;
  }

  /* ───────── 1) تحليل اختبار واحد ───────── */
  function analyzeExam(exam, settings) {
    var cfg = merge(DEFAULTS, settings), items = exam.items || [];
    var hasMatrix = items.length && items.every(function (it) { return it.scores && it.scores.length; });
    var nStud = hasMatrix ? Math.max.apply(null, items.map(function (it) { return it.scores.length; })) : 0;

    var totals = [], totalMax = 0;
    items.forEach(function (it) { totalMax += it.max || 0; });
    if (hasMatrix) {
      for (var s = 0; s < nStud; s++) {
        var t = 0, ok = false;
        items.forEach(function (it) { var v = it.scores[s]; if (isNum(v)) { t += Math.min(v, it.max); ok = true; } });
        totals.push(ok ? t : null);
      }
    }

    var rows = items.map(function (it, idx) {
      var pct = null, n = 0, ds = null, corr = null;
      if (hasMatrix) {
        var vals = [], tt = [], pairsAll = [];
        it.scores.forEach(function (v, s) { if (isNum(v) && totals[s] !== null) { vals.push(Math.min(v, it.max)); tt.push(totals[s]); pairsAll.push({ v: Math.min(v, it.max), t: totals[s] }); } });
        n = vals.length;
        pct = n ? mean(vals) / it.max * 100 : null;
        if (n >= cfg.minN && items.length > 1) {
          corr = pearson(vals, tt.map(function (x, i) { return x - vals[i]; }));       // ارتباط المفردة بالمجموع بعد استبعادها
          var srt = pairsAll.slice().sort(function (a, b) { return b.t - a.t; }), k = Math.max(1, Math.ceil(n * 0.27));
          var up = mean(srt.slice(0, k).map(function (p) { return p.v / it.max; })), lo = mean(srt.slice(-k).map(function (p) { return p.v / it.max; }));
          ds = up - lo;                                                                // فهرس التمييز (27٪ أعلى − 27٪ أدنى)
        }
      } else if (isNum(it.pct)) { pct = it.pct; }

      var diff = pct === null ? null : pct >= cfg.easy ? 'سهلة' : pct >= cfg.hard ? 'متوسطة' : pct >= cfg.veryHard ? 'صعبة' : 'صعبة جدًا';
      var disc = ds === null && corr === null ? null : (corr !== null ? corr : ds);
      var discLabel = disc === null ? null : disc >= cfg.discGood ? 'جيد' : disc >= cfg.discLow ? 'مقبول' : disc < 0 ? 'سالب (مراجعة)' : 'ضعيف';
      var flags = [];
      if (disc !== null && disc < 0) flags.push('تمييز سالب: الأقوياء يخفقون فيها أكثر من الضعفاء، راجع صياغتها أو مفتاح إجابتها');
      else if (disc !== null && disc < cfg.discLow) flags.push('تمييز ضعيف');
      if (pct !== null && pct < cfg.veryHard) flags.push('صعوبة شديدة');
      if (pct !== null && pct > 95) flags.push('سهلة جدًا لا تميّز');
      return { id: it.id || ('م' + (idx + 1)), skill: it.skill || null, bloom: it.bloom || null, bloomLevel: bloomLevel(it.bloom),
               max: it.max, n: n, pct: r1(pct), difficulty: diff, discrimination: r2(disc), discLabel: discLabel, flags: flags };
    });

    var exStats = null;
    if (hasMatrix && nStud >= cfg.minN) {
      var comp = [], sIdx = [];
      for (var q = 0; q < nStud; q++) if (items.every(function (it) { return isNum(it.scores[q]); })) sIdx.push(q);
      var tv = sIdx.map(function (q) { var t = 0; items.forEach(function (it) { t += Math.min(it.scores[q], it.max); }); return t; });
      var alpha = null;
      if (items.length >= 2 && sIdx.length >= cfg.minN && variance(tv)) {
        var sumVar = 0;
        items.forEach(function (it) { sumVar += variance(sIdx.map(function (q) { return Math.min(it.scores[q], it.max); })) || 0; });
        alpha = items.length / (items.length - 1) * (1 - sumVar / variance(tv));
      }
      var sdT = sd(tv), sem = alpha !== null && sdT !== null ? sdT * Math.sqrt(Math.max(0, 1 - alpha)) : null;
      exStats = { n: sIdx.length, meanPct: r1(mean(tv) / totalMax * 100), sdPct: r1(sdT / totalMax * 100),
                  alpha: r2(alpha), alphaLabel: alpha === null ? null : alpha >= cfg.alphaGood ? 'ثبات جيد' : alpha >= cfg.alphaLow ? 'ثبات مقبول' : 'ثبات ضعيف',
                  sem: r2(sem), semPct: sem === null ? null : r1(sem / totalMax * 100) };
    }

    var out = { id: exam.id, title: exam.title, type: exam.type, totalMax: totalMax, items: rows, exam: exStats,
                bySkill: groupBy(rows, 'skill'), byBloom: groupBy(rows, 'bloomLevel', true), cdi: cdi(rows) };
    out.findings = examFindings(out, cfg);
    return out;
  }

  // تجميع مرجَّح بالدرجة العظمى
  function groupBy(rows, key, isBloom) {
    var m = {}, order = [];
    rows.forEach(function (r) {
      var k = r[key]; if (k === null || k === undefined || k === '') return;
      if (!m[k]) { m[k] = { key: isBloom ? BLOOM_LABEL[k] : k, level: isBloom ? k : undefined, items: 0, max: 0, w: 0, wmax: 0 }; order.push(k); }
      m[k].items++; m[k].max += r.max;
      if (r.pct !== null) { m[k].w += r.pct * r.max; m[k].wmax += r.max; }
    });
    return order.map(function (k) { var g = m[k]; return { key: g.key, level: g.level, items: g.items, max: g.max, pct: g.wmax ? r1(g.w / g.wmax) : null }; });
  }
  // مؤشر الطلب المعرفي: متوسط مستوى بلوم مرجَّحًا بالدرجات (1 إلى 6)
  function cdi(rows) {
    var s = 0, m = 0;
    rows.forEach(function (r) { if (r.bloomLevel) { s += r.bloomLevel * r.max; m += r.max; } });
    return m ? r2(s / m) : null;
  }

  function examFindings(a, cfg) {
    var f = [];
    if (a.exam) {
      f.push('متوسط الاختبار ' + a.exam.meanPct + '% بانحراف معياري ' + a.exam.sdPct + '.');
      if (a.exam.alpha !== null) f.push('معامل ثبات ألفا = ' + a.exam.alpha + ' (' + a.exam.alphaLabel + ')' + (a.exam.alpha < cfg.alphaLow ? '؛ تُقرأ الفروق الفردية بحذر.' : '.'));
    }
    var bad = a.items.filter(function (r) { return r.flags.length; });
    if (bad.length) f.push(bad.length + ' مفردة تحتاج مراجعة: ' + bad.slice(0, 6).map(function (r) { return r.id; }).join('، ') + (bad.length > 6 ? ' …' : '') + '.');
    var weakSk = a.bySkill.filter(function (g) { return g.pct !== null; }).sort(function (x, y) { return x.pct - y.pct; });
    if (weakSk.length) f.push('أضعف المهارات في هذا الاختبار: ' + weakSk[0].key + ' (' + weakSk[0].pct + '%).');
    return f;
  }

  /* ───────── 2) المقارنة: المستمر مقابل النهائي ───────── */
  function compare(caExams, finalExam, settings) {
    var cfg = merge(DEFAULTS, settings);
    var caA = caExams.map(function (e) { return analyzeExam(e, cfg); });
    var fA = analyzeExam(finalExam, cfg);
    var caItems = [].concat.apply([], caA.map(function (a) { return a.items; }));
    var fItems = fA.items;

    var skills = skillGap(caItems, fItems, cfg);
    var bloom = alignment(caItems, fItems, 'bloomLevel');
    var skillAlign = alignment(caItems, fItems, 'skill');
    var cdiCA = cdi(caItems), cdiF = fA.cdi;

    var res = { config: cfg, ca: caA, final: fA, skills: skills, bloom: bloom, skillAlignment: skillAlign,
                cdi: { ca: cdiCA, final: cdiF, diff: cdiCA !== null && cdiF !== null ? r2(cdiF - cdiCA) : null } };
    res.studentSkillGaps = studentSkillGaps(caExams, finalExam, cfg);
    res.findings = compareFindings(res);
    res.plan = skillPlan(res);
    return res;
  }

  function skillGap(caItems, fItems, cfg) {
    var a = indexBy(groupBy(caItems, 'skill')), b = indexBy(groupBy(fItems, 'skill')), keys = {}, k;
    for (k in a) keys[k] = 1; for (k in b) keys[k] = 1;
    var caLv = levelsBySkill(caItems), fLv = levelsBySkill(fItems);
    var rows = Object.keys(keys).map(function (k) {
      var pa = a[k] ? a[k].pct : null, pb = b[k] ? b[k].pct : null, gap = pa !== null && pb !== null ? pa - pb : null;
      var nCA = a[k] ? a[k].items : 0, nF = b[k] ? b[k].items : 0, weak = nCA < cfg.minItemsPerSkill || nF < cfg.minItemsPerSkill;
      var status = pa === null ? 'غائبة عن المستمر' : pb === null ? 'غائبة عن النهائي' :
                   Math.abs(gap) >= cfg.gapHigh ? 'فجوة مرتفعة' : Math.abs(gap) >= cfg.gapMedium ? 'فجوة متوسطة' : 'متوافقة';
      var cause = null;
      if (pa === null) cause = 'لم يُدرَّب الطلبة عليها في المستمر';
      else if (gap !== null && gap >= cfg.gapMedium) {
        cause = (caLv[k] != null && fLv[k] != null && fLv[k] - caLv[k] >= 1)
          ? 'مفردات المستمر أدنى معرفيًا (متوسط بلوم ' + caLv[k] + ' مقابل ' + fLv[k] + ' في النهائي)'
          : 'مستوى المفردات متقارب، فالأرجح ضعف إتقان أو قلة تدريب كافٍ';
      } else if (gap !== null && gap <= -cfg.gapMedium) cause = 'النهائي أسهل من المستمر في هذه المهارة، راجع صعوبة مفردات المستمر';
      return { skill: k, caPct: pa, finalPct: pb, gap: r1(gap), caItems: nCA, finalItems: nF, status: status, cause: cause,
               caBloom: caLv[k] == null ? null : caLv[k], finalBloom: fLv[k] == null ? null : fLv[k], lowConfidence: weak };
    });
    rows.sort(function (x, y) { return (y.gap === null ? -999 : Math.abs(y.gap)) - (x.gap === null ? -999 : Math.abs(x.gap)); });
    return rows;
  }
  function indexBy(arr) { var m = {}; arr.forEach(function (g) { m[g.key] = g; }); return m; }
  function levelsBySkill(rows) {
    var m = {};
    rows.forEach(function (r) { if (!r.skill || !r.bloomLevel) return; (m[r.skill] = m[r.skill] || { s: 0, w: 0 }); m[r.skill].s += r.bloomLevel * r.max; m[r.skill].w += r.max; });
    var o = {}; Object.keys(m).forEach(function (k) { o[k] = r2(m[k].s / m[k].w); });
    return o;
  }

  // مؤشر التوافق: تقاطع توزيعي حصص الدرجات
  function alignment(caItems, fItems, key) {
    var A = {}, B = {}, ta = 0, tb = 0, keys = {};
    function add(M, r) { var k = r[key]; if (k === null || k === undefined || k === '') return 0; M[k] = (M[k] || 0) + r.max; keys[k] = 1; return r.max; }
    caItems.forEach(function (r) { ta += add(A, r); });
    fItems.forEach(function (r) { tb += add(B, r); });
    var idx = 0, missing = [];
    var rows = Object.keys(keys).map(function (k) {
      var sa = ta && A[k] ? A[k] / ta : 0, sb = tb && B[k] ? B[k] / tb : 0; idx += Math.min(sa, sb);
      if (sb > 0 && sa === 0) missing.push(key === 'bloomLevel' ? BLOOM_LABEL[k] : k);
      return { key: key === 'bloomLevel' ? BLOOM_LABEL[k] : k, level: key === 'bloomLevel' ? +k : undefined, caShare: r1(sa * 100), finalShare: r1(sb * 100), diff: r1((sa - sb) * 100) };
    });
    if (key === 'bloomLevel') rows.sort(function (x, y) { return x.level - y.level; });
    return { index: r2(idx), rows: rows, missingInCA: missing };
  }

  // فجوة المهارة لكل طالب (تتطلب مصفوفة درجات ومعرّفات طلبة متطابقة)
  function studentSkillGaps(caExams, finalExam, cfg) {
    function bySt(exams) {
      var M = {};
      exams.forEach(function (e) {
        var ids = e.students; if (!ids) return;
        (e.items || []).forEach(function (it) {
          if (!it.scores || !it.skill) return;
          ids.forEach(function (id, s) {
            var v = it.scores[s]; if (!isNum(v)) return;
            var m = ((M[id] = M[id] || {})[it.skill] = M[id][it.skill] || { e: 0, m: 0 });
            m.e += Math.min(v, it.max); m.m += it.max;
          });
        });
      });
      return M;
    }
    var C = bySt(caExams), F = bySt([finalExam]), out = [];
    Object.keys(F).forEach(function (id) {
      if (!C[id]) return;
      var gaps = [];
      Object.keys(F[id]).forEach(function (sk) {
        if (!C[id][sk] || !C[id][sk].m || !F[id][sk].m) return;
        var pc = C[id][sk].e / C[id][sk].m * 100, pf = F[id][sk].e / F[id][sk].m * 100;
        gaps.push({ skill: sk, caPct: r1(pc), finalPct: r1(pf), gap: r1(pc - pf) });
      });
      gaps.sort(function (a, b) { return b.gap - a.gap; });
      if (gaps.length) out.push({ id: id, worstSkill: gaps[0], skills: gaps });
    });
    return out;
  }

  function compareFindings(r) {
    var cfg = r.config, f = [], hi = r.skills.filter(function (s) { return s.status === 'فجوة مرتفعة' && !s.lowConfidence; });
    if (hi.length) f.push('مهارات بفجوة مرتفعة: ' + hi.slice(0, 4).map(function (s) { return s.skill + ' (' + s.gap + ' نقطة)'; }).join('، ') + '.');
    var absent = r.skills.filter(function (s) { return s.status === 'غائبة عن المستمر'; });
    if (absent.length) f.push('مهارات تُقاس في النهائي ولم تُقَس في المستمر: ' + absent.map(function (s) { return s.skill; }).join('، ') + '.');
    f.push('مؤشر التوافق المعرفي (بلوم) = ' + r.bloom.index + (r.bloom.index < 0.7 ? '؛ توزيع مستويات المستمر بعيد عن النهائي.' : '؛ توزيع مقبول.'));
    if (r.bloom.missingInCA.length) f.push('مستويات بلوم الحاضرة في النهائي والغائبة عن المستمر: ' + r.bloom.missingInCA.join('، ') + '.');
    if (r.cdi.diff !== null && r.cdi.diff >= cfg.cdiGap) f.push('مؤشر الطلب المعرفي: المستمر ' + r.cdi.ca + ' مقابل ' + r.cdi.final + ' في النهائي؛ النهائي أعلى مستوى معرفيًا بفارق ' + r.cdi.diff + '.');
    var lc = r.skills.filter(function (s) { return s.lowConfidence && s.gap !== null; });
    if (lc.length) f.push('تنبيه: عدد المهارات التي فيها أقل من ' + cfg.minItemsPerSkill + ' مفردات في أحد الجانبين = ' + lc.length + '، فتُقرأ فجواتها كمؤشر أولي.');
    return f;
  }

  // صفوف خطة جاهزة بأعمدة جدول التحسين (المهارة والأسباب والاستراتيجية…)
  function skillPlan(r) {
    var cfg = r.config, rows = [];
    r.skills.forEach(function (s) {
      if (!(s.status === 'فجوة مرتفعة' || s.status === 'فجوة متوسطة' || s.status === 'غائبة عن المستمر')) return;
      if (s.gap !== null && s.gap < 0) return;
      var absent = s.status === 'غائبة عن المستمر', lowLevel = s.cause && s.cause.indexOf('أدنى معرفيًا') >= 0;
      rows.push({
        skill: s.skill, gap: s.gap, priority: s.status === 'فجوة مرتفعة' || absent ? 'عالية' : 'متوسطة', lowConfidence: s.lowConfidence,
        rootCause: s.cause || '—',
        strategy: absent ? ['إدراج مفردات على المهارة في الاختبار القصير القادم', 'نمذجة المهارة ثم تدريب موجَّه']
                 : lowLevel ? ['رفع مستوى مفردات المستمر إلى مستوى النهائي', 'أسئلة تحليل وبيانات في مجموعات']
                 : ['تدريب مكثف مع تغذية راجعة فورية', 'بطاقات مفاهيم وتعلم بالأقران'],
        tool: 'اختبار قصير على المهارة بمواصفات النهائي',
        indicator: 'رفع إتقان المهارة في المستمر إلى ' + (s.finalPct === null ? cfg.gapMedium : Math.min(100, Math.round(s.finalPct + cfg.gapMedium))) + '% فأكثر وتقليص الفجوة تحت ' + cfg.gapMedium + ' نقاط'
      });
    });
    return rows;
  }

  return { version: '1.0', DEFAULTS: DEFAULTS, BLOOM_LABEL: BLOOM_LABEL, bloomLevel: bloomLevel,
           analyzeExam: analyzeExam, compare: compare, skillGap: function (a, b, s) { return skillGap(a, b, merge(DEFAULTS, s)); },
           alignment: alignment };
});
