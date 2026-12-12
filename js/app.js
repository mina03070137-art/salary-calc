/* Take-Home Pay & Income Tax Calculator — 100% client-side, no build step.
 * Japanese mode (JPY): income tax, resident tax, social insurance (estimate).
 * English mode (USD): 2026 federal income tax, FICA, optional 401(k) and state tax (estimate). */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const floorTo = (v, unit) => Math.floor(v / unit) * unit;

  // =====================================================================
  //  Japan: parameters (employee share). Keep these in one place to update yearly.
  // =====================================================================
  const JP = {
    health: 0.0991 / 2,        // 協会けんぽ 東京支部
    care: 0.0159 / 2,          // 介護保険 (40–64)
    kosodate: 0.0023 / 2,      // 子ども・子育て支援金 (FY2026〜, approx.)
    pension: 0.183 / 2,        // 厚生年金
    employment: 0.0055,        // 雇用保険 (一般の事業)
    pensionCapMonthly: 650000,
    pensionBonusCapEach: 1500000,
    healthCapMonthly: 1390000,
    healthBonusCapAnnual: 5730000,
    depIT: 380000,             // 一般扶養控除 (所得税)
    depRT: 330000,             // 一般扶養控除 (住民税)
    kintowari: 5000            // 均等割 (森林環境税込み)
  };

  function kyuyoKojo(g) {               // 給与所得控除 (令和7年改正後)
    if (g <= 1900000) return Math.min(g, 650000);
    if (g <= 3600000) return g * 0.3 + 80000;
    if (g <= 6600000) return g * 0.2 + 440000;
    if (g <= 8500000) return g * 0.1 + 1100000;
    return 1950000;
  }
  function basicIT(inc) {               // 所得税の基礎控除 (令和7・8年分)
    if (inc <= 1320000) return 950000;
    if (inc <= 3360000) return 880000;
    if (inc <= 4890000) return 680000;
    if (inc <= 6550000) return 630000;
    if (inc <= 23500000) return 580000;
    if (inc <= 24000000) return 480000;
    if (inc <= 24500000) return 320000;
    if (inc <= 25000000) return 160000;
    return 0;
  }
  function basicRT(inc) {               // 住民税の基礎控除
    if (inc <= 24000000) return 430000;
    if (inc <= 24500000) return 290000;
    if (inc <= 25000000) return 150000;
    return 0;
  }
  const IT_BRACKETS = [
    [1950000, 0.05, 0], [3300000, 0.10, 97500], [6950000, 0.20, 427500], [9000000, 0.23, 636000],
    [18000000, 0.33, 1536000], [40000000, 0.40, 2796000], [Infinity, 0.45, 4796000]
  ];

  function calcJP(annual, bonusPct, over40, deps) {
    annual = Math.max(0, annual || 0);
    const bonusTotal = annual * clamp(bonusPct, 0, 100) / 100;
    const monthly = (annual - bonusTotal) / 12;
    const bonusEach = floorTo(bonusTotal / 2, 1000);

    // Social insurance
    const penM = Math.min(monthly, JP.pensionCapMonthly);
    const healthM = Math.min(monthly, JP.healthCapMonthly);
    const penBase = penM * 12 + 2 * Math.min(bonusEach, JP.pensionBonusCapEach);
    const healthBase = healthM * 12 + Math.min(2 * bonusEach, JP.healthBonusCapAnnual);
    const health = Math.round(healthBase * JP.health);
    const care = over40 ? Math.round(healthBase * JP.care) : 0;
    const kosodate = Math.round(healthBase * JP.kosodate);
    const pension = Math.round(penBase * JP.pension);
    const employment = Math.round(annual * JP.employment);
    const social = health + care + kosodate + pension + employment;

    // Income tax
    const income = Math.max(0, Math.floor(annual - kyuyoKojo(annual)));       // 給与所得 (合計所得)
    const taxableIT = floorTo(Math.max(0, income - social - basicIT(income) - JP.depIT * deps), 1000);
    let itBase = 0;
    for (const [lim, rate, ded] of IT_BRACKETS) { if (taxableIT <= lim) { itBase = taxableIT * rate - ded; break; } }
    const incomeTax = floorTo(Math.max(0, itBase) * 1.021, 100);
    const marginalIT = taxableIT > 0 ? IT_BRACKETS.find((b) => taxableIT <= b[0])[1] : 0;

    // Resident tax (assumes the same income in the previous year)
    let residentTax = 0;
    const exemptLimit = deps > 0 ? 350000 * (deps + 1) + 100000 + 210000 : 450000;
    if (income > exemptLimit) {
      const taxableRT = floorTo(Math.max(0, income - social - basicRT(income) - JP.depRT * deps), 1000);
      const diff = 50000 + 50000 * deps;      // 人的控除額の差 (簡易)
      let chosei = 0;
      if (taxableRT > 0) {
        chosei = taxableRT <= 2000000 ? 0.05 * Math.min(diff, taxableRT) : Math.max(0.05 * (diff - (taxableRT - 2000000)), 2500);
      }
      const shotokuwari = floorTo(Math.max(0, taxableRT * 0.1 - chosei), 100);
      residentTax = shotokuwari + JP.kintowari;
    }

    const tax = incomeTax + residentTax;
    const total = social + tax;
    const net = annual - total;

    // Per-paycheck estimates: monthly salary & each bonus
    let monthlyNet = net / 12, bonusNetEach = 0;
    if (bonusTotal > 0 && annual > 0) {
      const mSocial = penM * JP.pension + healthM * (JP.health + (over40 ? JP.care : 0) + JP.kosodate) + monthly * JP.employment;
      const bSocialEach = (social - mSocial * 12) / 2;
      const preTaxM = monthly - mSocial, preTaxB = bonusEach - bSocialEach;
      const share = (preTaxM * 12 + preTaxB * 2) > 0 ? (preTaxM * 12) / (preTaxM * 12 + preTaxB * 2) : 1;
      monthlyNet = monthly - mSocial - incomeTax * share / 12 - residentTax / 12;
      bonusNetEach = bonusEach - bSocialEach - incomeTax * (1 - share) / 2;
    }

    return {
      gross: annual, monthly, bonusTotal, bonusEach, health, care, kosodate, pension, employment, social,
      incomeTax, residentTax, tax, total, net, netRate: annual > 0 ? net / annual : 0,
      monthlyNet, bonusNetEach, marginalIT, taxableIT
    };
  }

  // =====================================================================
  //  United States: 2026 parameters
  // =====================================================================
  const US = {
    std: { single: 16100, married: 32200 },
    brackets: {
      single: [[12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24], [256225, 0.32], [640600, 0.35], [Infinity, 0.37]],
      married: [[24800, 0.10], [100800, 0.12], [211400, 0.22], [403550, 0.24], [512450, 0.32], [768700, 0.35], [Infinity, 0.37]]
    },
    ssRate: 0.062, ssWageBase: 184500,
    medRate: 0.0145, addMedRate: 0.009, addMedThreshold: { single: 200000, married: 250000 },
    k401Limit: 24500
  };
  const PERIODS = { monthly: 12, biweekly: 26, weekly: 52 };

  function calcUS(gross, fs, k401Pct, statePct) {
    gross = Math.max(0, gross || 0);
    fs = fs === 'married' ? 'married' : 'single';
    const k401 = Math.min(gross * clamp(k401Pct || 0, 0, 100) / 100, US.k401Limit);
    const taxable = Math.max(0, gross - k401 - US.std[fs]);
    let fed = 0, prev = 0, marginal = 0;
    for (const [lim, rate] of US.brackets[fs]) {
      if (taxable > prev) { fed += (Math.min(taxable, lim) - prev) * rate; marginal = rate; }
      prev = lim;
      if (taxable <= lim) break;
    }
    if (taxable === 0) marginal = 0;
    const ss = Math.min(gross, US.ssWageBase) * US.ssRate;
    const medicare = gross * US.medRate + Math.max(0, gross - US.addMedThreshold[fs]) * US.addMedRate;
    const state = Math.max(0, gross - k401) * clamp(statePct || 0, 0, 30) / 100;
    const fica = ss + medicare;
    const totalTax = fed + fica + state;
    const net = gross - totalTax - k401;
    return {
      gross, k401, taxable, fed, ss, medicare, fica, state, totalTax, net, marginal,
      effective: gross > 0 ? totalTax / gross : 0, netRate: gross > 0 ? net / gross : 0
    };
  }

  // =====================================================================
  //  Formatting
  // =====================================================================
  const nfJP = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });
  const nfUS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const yen = (v) => nfJP.format(Math.round(v)) + '円';
  const man = (v) => {
    const m = v / 10000;
    return (Math.abs(m) >= 1000 ? nfJP.format(Math.round(m)) : (Math.round(m * 10) / 10).toLocaleString('ja-JP')) + '万円';
  };
  const usd = (v) => (v < 0 ? '-$' : '$') + nfUS.format(Math.abs(Math.round(v)));
  const pct = (v, d = 1) => (v * 100).toFixed(d) + '%';

  // =====================================================================
  //  State
  // =====================================================================
  const DEFAULTS = {
    jp: { income: 5000000, bonus: 20, age: 0, dep: 0, unit: 'man' },
    us: { gross: 75000, freq: 'biweekly', fs: 'single', k401: 0, state: 0 }
  };
  const state = {
    lang: document.documentElement.lang === 'ja' ? 'ja' : 'en',
    jp: { ...DEFAULTS.jp },
    us: { ...DEFAULTS.us }
  };
  let donut = null, bar = null, lastResult = null;
  let chartFmt = (v) => String(v), chartTotal = 0, chartGross = 0, chartTick = (v) => v;

  const COLORS = { net: '#10b981', tax: '#1f4775', social: '#f59e0b', retire: '#8b5cf6' };

  // =====================================================================
  //  Inputs <-> state
  // =====================================================================
  function setPressed(selector, attr, value) {
    document.querySelectorAll(selector).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === String(value))));
  }

  function fillInputs() {
    const j = state.jp, u = state.us;
    $('jpIncome').value = j.unit === 'man' ? +(j.income / 10000).toFixed(4) : Math.round(j.income);
    $('jpUnitLabel').textContent = j.unit === 'man' ? '万円' : '円';
    $('jpIncome').step = j.unit === 'man' ? '1' : '10000';
    $('jpIncomeRange').value = clamp(Math.round(j.income / 10000), 100, 2000);
    $('jpBonus').value = j.bonus;
    $('jpDep').value = j.dep;
    setPressed('[data-unit]', 'unit', j.unit);
    setPressed('[data-age]', 'age', j.age);
    $('usGross').value = u.gross;
    $('usGrossRange').value = clamp(u.gross, 10000, 400000);
    $('us401k').value = u.k401 || '';
    $('usState').value = u.state || '';
    setPressed('[data-freq]', 'freq', u.freq);
    setPressed('[data-fs]', 'fs', u.fs);
    if (u.k401 || u.state) $('usAdvanced').open = true;
  }

  function readNum(el, fallback) {
    const v = parseFloat(el.value);
    return Number.isFinite(v) ? v : fallback;
  }

  // =====================================================================
  //  Rendering
  // =====================================================================
  function tile(label, value, sub, accent) {
    return `<div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
      <p class="text-xs font-semibold text-slate-500">${label}</p>
      <p class="mt-1 text-lg sm:text-xl font-extrabold tabular-nums ${accent ? 'text-emerald-600' : 'text-navy-800'}">${value}</p>
      ${sub ? `<p class="text-[11px] text-slate-500 mt-0.5 leading-snug">${sub}</p>` : ''}
    </div>`;
  }

  function breakdownRows(rows, headers) {
    $('breakdownHead').innerHTML = headers.map((h, i) => `<th class="p-3 font-semibold ${i ? 'text-right' : 'text-left'}">${h}</th>`).join('');
    $('breakdownBody').innerHTML = rows.map((r) => {
      const cls = r.strong ? 'font-bold text-navy-800 bg-slate-50' : r.sub ? 'text-slate-500' : 'text-slate-700';
      const dot = r.color ? `<span class="inline-block w-2.5 h-2.5 rounded-sm mr-2 align-middle" style="background:${r.color}"></span>` : (r.sub ? '<span class="inline-block w-2.5 mr-2"></span>' : '');
      return `<tr class="${cls}"><td class="p-3 ${r.sub ? 'pl-6' : ''}">${dot}${r.label}</td>${r.cells.map((c) => `<td class="p-3 text-right tabular-nums">${c}</td>`).join('')}</tr>`;
    }).join('');
  }

  function renderJP() {
    const j = state.jp;
    const r = calcJP(j.income, j.bonus, j.age === 1, j.dep);
    lastResult = r;

    $('jpIncomeHint').textContent = j.income > 0 ? `= ${yen(j.income)}（${man(j.income)}）` : '';
    $('jpBonusVal').textContent = j.bonus;
    $('jpBonusHint').textContent = r.bonusTotal > 0
      ? `月給 約${man(r.monthly)} × 12か月 ＋ 賞与 約${man(r.bonusTotal / 2)} × 年2回`
      : `月給 約${man(r.monthly)} × 12か月（賞与なし）`;

    $('rNetAnnual').textContent = yen(r.net);
    $('rNetAnnualSub').textContent = `（約${man(r.net)}）`;
    $('rHeadline').innerHTML = r.gross > 0
      ? `額面年収 <strong>${man(r.gross)}</strong> のうち、<strong>${man(r.total)}</strong> が税金・社会保険料として天引きされ、手取りは額面の <strong>${pct(r.netRate)}</strong> です。`
      : '額面年収を入力してください。';

    const monthlySub = r.bonusTotal > 0
      ? `毎月の給与の手取り 約${yen(floorTo(r.monthlyNet, 100))}／賞与1回 約${yen(floorTo(r.bonusNetEach, 100))}`
      : '年間手取り ÷ 12';
    $('tiles').innerHTML = [
      tile('年間手取り額', yen(r.net), `約${man(r.net)}`, true),
      tile('月平均手取り額', yen(r.net / 12), monthlySub),
      tile('天引き合計額', yen(r.total), `税金 ${man(r.tax)}＋社会保険料 ${man(r.social)}`),
      tile('手取り率', pct(r.netRate), `所得税の限界税率 ${Math.round(r.marginalIT * 100)}%`)
    ].join('');

    const rows = [
      { label: '額面年収', cells: [yen(r.gross), yen(r.gross / 12)], strong: true },
      { label: '社会保険料 合計', cells: [yen(r.social), yen(r.social / 12)], color: COLORS.social },
      { label: '健康保険', cells: [yen(r.health), yen(r.health / 12)], sub: true },
      { label: '介護保険' + (j.age === 1 ? '' : '（40歳未満は対象外）'), cells: [yen(r.care), yen(r.care / 12)], sub: true },
      { label: '子ども・子育て支援金', cells: [yen(r.kosodate), yen(r.kosodate / 12)], sub: true },
      { label: '厚生年金', cells: [yen(r.pension), yen(r.pension / 12)], sub: true },
      { label: '雇用保険', cells: [yen(r.employment), yen(r.employment / 12)], sub: true },
      { label: '税金 合計', cells: [yen(r.tax), yen(r.tax / 12)], color: COLORS.tax },
      { label: '所得税（復興特別所得税込み）', cells: [yen(r.incomeTax), yen(r.incomeTax / 12)], sub: true },
      { label: '住民税', cells: [yen(r.residentTax), yen(r.residentTax / 12)], sub: true },
      { label: '天引き合計', cells: [yen(r.total), yen(r.total / 12)], strong: true },
      { label: '手取り額', cells: [yen(r.net), yen(r.net / 12)], strong: true, color: COLORS.net }
    ];
    breakdownRows(rows, ['項目', '年額', '月額（÷12）']);
    $('breakdownNote').textContent = '※ 健康保険料は協会けんぽ東京支部の料率で概算。住民税は前年も同じ年収だった場合の金額です。月額は年額を12で割った平均値です。';

    renderCharts([
      { label: '手取り額', value: r.net, color: COLORS.net },
      { label: '税金（所得税・住民税）', value: r.tax, color: COLORS.tax },
      { label: '社会保険料', value: r.social, color: COLORS.social }
    ], [
      { label: '厚生年金', value: r.pension, color: COLORS.social },
      { label: '健康保険', value: r.health, color: COLORS.social },
      { label: '介護保険', value: r.care, color: COLORS.social },
      { label: '子育て支援金', value: r.kosodate, color: COLORS.social },
      { label: '雇用保険', value: r.employment, color: COLORS.social },
      { label: '所得税', value: r.incomeTax, color: COLORS.tax },
      { label: '住民税', value: r.residentTax, color: COLORS.tax }
    ], yen, r.gross);

    // Quick reference table
    $('quickHead').innerHTML = ['額面年収', '手取り（年）', '手取り（月平均）', '所得税', '住民税', '社会保険料', '手取り率']
      .map((h, i) => `<th class="p-3 font-semibold ${i ? 'text-right' : 'text-left'}">${h}</th>`).join('');
    let html = '';
    const nearest = Math.round(j.income / 500000) * 500000;
    for (let g = 3000000; g <= 15000000; g += 500000) {
      const q = calcJP(g, j.bonus, j.age === 1, j.dep);
      html += `<tr class="${g === nearest ? 'is-current' : ''}"><td class="p-3 font-semibold text-navy-800">${man(g)}</td>
        <td class="p-3 text-right tabular-nums font-semibold text-emerald-700">${man(q.net)}</td>
        <td class="p-3 text-right tabular-nums">${man(q.net / 12)}</td>
        <td class="p-3 text-right tabular-nums">${man(q.incomeTax)}</td>
        <td class="p-3 text-right tabular-nums">${man(q.residentTax)}</td>
        <td class="p-3 text-right tabular-nums">${man(q.social)}</td>
        <td class="p-3 text-right tabular-nums">${pct(q.netRate)}</td></tr>`;
    }
    $('quickBody').innerHTML = html;
  }

  function renderUS() {
    const u = state.us;
    const r = calcUS(u.gross, u.fs, u.k401, u.state);
    lastResult = r;
    const n = PERIODS[u.freq];
    const freqName = { monthly: 'monthly', biweekly: 'bi-weekly', weekly: 'weekly' }[u.freq];

    $('rNetAnnual').textContent = usd(r.net);
    $('rNetAnnualSub').textContent = `${usd(r.net / n)} per ${freqName} paycheck`;
    $('rHeadline').innerHTML = r.gross > 0
      ? `Out of a <strong>${usd(r.gross)}</strong> salary, you pay <strong>${usd(r.totalTax)}</strong> in taxes${r.k401 ? ` and save <strong>${usd(r.k401)}</strong> in your 401(k)` : ''}, keeping <strong>${pct(r.netRate)}</strong> as take-home pay.`
      : 'Enter your gross annual salary.';

    $('tiles').innerHTML = [
      tile('Monthly take-home', usd(r.net / 12), 'Net pay ÷ 12', true),
      tile('Bi-weekly take-home', usd(r.net / 26), `Weekly: ${usd(r.net / 52)}`, true),
      tile('Total taxes', usd(r.totalTax), `Federal ${usd(r.fed)} + FICA ${usd(r.fica)}${r.state ? ` + State ${usd(r.state)}` : ''}`),
      tile('Effective tax rate', pct(r.effective), `Marginal federal rate: ${Math.round(r.marginal * 100)}%`)
    ].join('');

    const per = (v) => usd(v / n);
    const rows = [
      { label: 'Gross salary', cells: [usd(r.gross), usd(r.gross / 12), per(r.gross)], strong: true },
      { label: 'Federal income tax', cells: [usd(r.fed), usd(r.fed / 12), per(r.fed)], color: COLORS.tax },
      { label: 'State & local income tax', cells: [usd(r.state), usd(r.state / 12), per(r.state)], color: COLORS.tax },
      { label: 'FICA total', cells: [usd(r.fica), usd(r.fica / 12), per(r.fica)], color: COLORS.social },
      { label: 'Social Security (6.2%)', cells: [usd(r.ss), usd(r.ss / 12), per(r.ss)], sub: true },
      { label: 'Medicare (1.45% + 0.9%)', cells: [usd(r.medicare), usd(r.medicare / 12), per(r.medicare)], sub: true },
      { label: 'Pre-tax 401(k)', cells: [usd(r.k401), usd(r.k401 / 12), per(r.k401)], color: COLORS.retire },
      { label: 'Total taxes', cells: [usd(r.totalTax), usd(r.totalTax / 12), per(r.totalTax)], strong: true },
      { label: 'Net take-home pay', cells: [usd(r.net), usd(r.net / 12), per(r.net)], strong: true, color: COLORS.net }
    ];
    breakdownRows(rows, ['Item', 'Annual', 'Monthly', `Per paycheck (${n}/yr)`]);
    $('breakdownNote').textContent = `Federal taxable income: ${usd(r.taxable)} (after the ${usd(US.std[u.fs])} standard deduction${r.k401 ? ' and 401(k)' : ''}). 2026 tax year estimate; credits and itemized deductions are not included.`;

    const slices = [
      { label: 'Take-home pay', value: r.net, color: COLORS.net },
      { label: 'Income taxes (federal + state)', value: r.fed + r.state, color: COLORS.tax },
      { label: 'FICA (Social Security + Medicare)', value: r.fica, color: COLORS.social }
    ];
    if (r.k401 > 0) slices.push({ label: '401(k) savings', value: r.k401, color: COLORS.retire });
    renderCharts(slices, [
      { label: 'Federal tax', value: r.fed, color: COLORS.tax },
      { label: 'State tax', value: r.state, color: COLORS.tax },
      { label: 'Social Security', value: r.ss, color: COLORS.social },
      { label: 'Medicare', value: r.medicare, color: COLORS.social },
      { label: '401(k)', value: r.k401, color: COLORS.retire }
    ], usd, r.gross);

    // Quick reference table
    $('quickHead').innerHTML = ['Gross salary', 'Federal tax', 'FICA', ...(u.state ? ['State tax'] : []), 'Net (annual)', 'Net (monthly)', 'Net (bi-weekly)', 'Effective rate']
      .map((h, i) => `<th class="p-3 font-semibold ${i ? 'text-right' : 'text-left'}">${h}</th>`).join('');
    const levels = [40000, 50000, 60000, 70000, 80000, 90000, 100000, 125000, 150000, 175000, 200000, 225000, 250000];
    let nearest = levels[0];
    levels.forEach((g) => { if (Math.abs(g - u.gross) < Math.abs(nearest - u.gross)) nearest = g; });
    $('quickBody').innerHTML = levels.map((g) => {
      const q = calcUS(g, u.fs, u.k401, u.state);
      return `<tr class="${g === nearest ? 'is-current' : ''}"><td class="p-3 font-semibold text-navy-800">${usd(g)}</td>
        <td class="p-3 text-right tabular-nums">${usd(q.fed)}</td>
        <td class="p-3 text-right tabular-nums">${usd(q.fica)}</td>
        ${u.state ? `<td class="p-3 text-right tabular-nums">${usd(q.state)}</td>` : ''}
        <td class="p-3 text-right tabular-nums font-semibold text-emerald-700">${usd(q.net)}</td>
        <td class="p-3 text-right tabular-nums">${usd(q.net / 12)}</td>
        <td class="p-3 text-right tabular-nums">${usd(q.net / 26)}</td>
        <td class="p-3 text-right tabular-nums">${pct(q.effective)}</td></tr>`;
    }).join('');
  }

  function renderCharts(slices, items, fmt, gross) {
    const total = slices.reduce((s, x) => s + Math.max(0, x.value), 0);
    const netSlice = slices[0];
    $('donutCenter').textContent = total > 0 ? pct(netSlice.value / total) : '—';
    $('donutLegend').innerHTML = slices.map((s) => `
      <li class="flex items-center justify-between gap-3">
        <span class="flex items-center gap-2 min-w-0"><span class="w-3 h-3 rounded-sm shrink-0" style="background:${s.color}"></span><span class="truncate text-slate-700">${s.label}</span></span>
        <span class="tabular-nums font-semibold text-navy-800 whitespace-nowrap">${fmt(s.value)} <span class="text-slate-400 font-normal">${total > 0 ? pct(s.value / total) : ''}</span></span>
      </li>`).join('');

    if (typeof Chart === 'undefined') return;   // CDN blocked: numbers still work
    const shown = items.filter((x) => x.value > 0.5);

    const tooltipBase = {
      backgroundColor: '#0f2a4a', padding: 10, cornerRadius: 8, displayColors: true, boxPadding: 4,
      titleFont: { weight: '600' }, bodyFont: { family: 'Inter, system-ui, sans-serif' }
    };

    if (!donut) {
      donut = new Chart($('donutChart'), {
        type: 'doughnut',
        data: { labels: [], datasets: [{ data: [], backgroundColor: [], borderColor: '#ffffff', borderWidth: 2, hoverOffset: 6 }] },
        options: {
          cutout: '66%', maintainAspectRatio: false, animation: { duration: 300 },
          plugins: { legend: { display: false }, tooltip: { ...tooltipBase, callbacks: {
            label: (c) => ` ${c.label}: ${chartFmt(c.raw)} (${chartTotal ? pct(c.raw / chartTotal) : ''})`
          } } }
        }
      });
    }
    chartFmt = fmt; chartTotal = total;
    chartGross = gross;
    chartTick = state.lang === 'ja' ? (v) => (v >= 10000 ? (v / 10000).toLocaleString('ja-JP') + '万' : v) : (v) => (v >= 1000 ? '$' + (v / 1000) + 'k' : '$' + v);
    donut.data.labels = slices.map((s) => s.label);
    donut.data.datasets[0].data = slices.map((s) => Math.max(0, s.value));
    donut.data.datasets[0].backgroundColor = slices.map((s) => s.color);
    donut.update();

    if (!bar) {
      bar = new Chart($('barChart'), {
        type: 'bar',
        data: { labels: [], datasets: [{ data: [], backgroundColor: [], borderRadius: 4, borderSkipped: 'start', maxBarThickness: 18, categoryPercentage: 0.8 }] },
        options: {
          indexAxis: 'y', maintainAspectRatio: false, animation: { duration: 300 },
          plugins: { legend: { display: false }, tooltip: { ...tooltipBase, callbacks: {
            label: (c) => ` ${chartFmt(c.raw)}${chartGross ? ` (${pct(c.raw / chartGross)} of gross)` : ''}`
          } } },
          scales: {
            x: { beginAtZero: true, grid: { color: '#eef2f7' }, border: { display: false }, ticks: { color: '#64748b', font: { size: 11 }, maxTicksLimit: 5, callback: (v) => chartTick(v) } },
            y: { grid: { display: false }, border: { color: '#cbd5e1' }, ticks: { color: '#334155', font: { size: 12 } } }
          }
        }
      });
    }
    bar.options.plugins.tooltip.callbacks.label = (c) => ` ${chartFmt(c.raw)}${chartGross ? (state.lang === 'ja' ? `（額面の${pct(c.raw / chartGross)}）` : ` (${pct(c.raw / chartGross)} of gross)`) : ''}`;
    bar.data.labels = shown.map((x) => x.label);
    bar.data.datasets[0].data = shown.map((x) => x.value);
    bar.data.datasets[0].backgroundColor = shown.map((x) => x.color);
    bar.update();
  }

  function render() {
    if (state.lang === 'ja') renderJP(); else renderUS();
    scheduleUrlSync();
  }

  // =====================================================================
  //  Language, SEO metadata, JSON-LD
  // =====================================================================
  const META = {
    ja: {
      title: '年収 手取り計算シミュレーター｜額面から手取り・税金・社会保険料を自動計算【早見表付き】',
      desc: '年収から手取りを無料で計算。額面年収・ボーナス比率・年齢・扶養人数を入力するだけで、所得税・住民税・社会保険料（健康保険・厚生年金・雇用保険）と年間・月々の手取り額、手取り率をシミュレーション。年収300万〜1500万円の額面・手取り早見表付き。',
      appName: '年収 手取り計算シミュレーター'
    },
    en: {
      title: 'Take-Home Pay Calculator 2026 | Salary After Tax & Paycheck Calculator',
      desc: 'Free take-home pay calculator. Enter your gross salary, pay frequency and filing status to estimate 2026 federal income tax, Social Security and Medicare, and see your net pay per year, month and paycheck. Includes a $40k–$250k salary table.',
      appName: 'Take-Home Pay & Salary After Tax Calculator'
    }
  };

  function applyLang() {
    const L = state.lang;
    document.documentElement.lang = L;
    document.title = META[L].title;
    $('metaDesc').setAttribute('content', META[L].desc);
    $('ogTitle').setAttribute('content', META[L].title);
    $('ogDesc').setAttribute('content', META[L].desc);
    try {
      const app = JSON.parse($('ld-webapp').textContent);
      app.name = META[L].appName;
      app.description = META[L].desc;
      app.inLanguage = L;
      $('ld-webapp').textContent = JSON.stringify(app, null, 2);
    } catch (_) { /* keep static JSON-LD */ }
    buildFaqJsonLd();
  }

  function buildFaqJsonLd() {
    const container = document.querySelector(`.faq-list[data-faq-lang="${state.lang}"]`);
    if (!container) return;
    const items = [...container.querySelectorAll('[data-faq]')].map((d) => ({
      '@type': 'Question',
      name: d.querySelector('.faq-q').textContent.trim(),
      acceptedAnswer: { '@type': 'Answer', text: d.querySelector('.faq-a').textContent.trim() }
    }));
    let el = $('ld-faq');
    if (!el) {
      el = document.createElement('script');
      el.type = 'application/ld+json';
      el.id = 'ld-faq';
      document.head.appendChild(el);
    }
    el.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', inLanguage: state.lang, mainEntity: items }, null, 2);
  }

  function setLang(lang) {
    state.lang = lang;
    applyLang();
    render();
  }

  // =====================================================================
  //  URL sharing
  // =====================================================================
  function buildShareUrl() {
    const p = new URLSearchParams();
    p.set('lang', state.lang);
    if (state.lang === 'ja') {
      const j = state.jp;
      p.set('inc', Math.round(j.income)); p.set('b', j.bonus); p.set('age', j.age); p.set('dep', j.dep);
    } else {
      const u = state.us;
      p.set('g', Math.round(u.gross)); p.set('f', u.freq); p.set('fs', u.fs);
      if (u.k401) p.set('k', u.k401);
      if (u.state) p.set('st', u.state);
    }
    return location.origin + location.pathname + '?' + p.toString();
  }

  function readUrl() {
    const p = new URLSearchParams(location.search);
    const num = (k, lo, hi) => { const v = parseFloat(p.get(k)); return Number.isFinite(v) ? clamp(v, lo, hi) : null; };
    const j = state.jp, u = state.us;
    let v;
    if ((v = num('inc', 0, 1e10)) !== null) j.income = v;
    if ((v = num('b', 0, 50)) !== null) j.bonus = Math.round(v);
    if ((v = num('age', 0, 1)) !== null) j.age = Math.round(v);
    if ((v = num('dep', 0, 10)) !== null) j.dep = Math.round(v);
    if ((v = num('g', 0, 1e9)) !== null) u.gross = v;
    if (PERIODS[p.get('f')]) u.freq = p.get('f');
    if (p.get('fs') === 'single' || p.get('fs') === 'married') u.fs = p.get('fs');
    if ((v = num('k', 0, 100)) !== null) u.k401 = v;
    if ((v = num('st', 0, 20)) !== null) u.state = v;
  }

  let urlTimer = null;
  function scheduleUrlSync() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      try { history.replaceState(null, '', buildShareUrl()); } catch (_) { /* file:// etc. */ }
    }, 400);
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.style.opacity = '0'; }, 2200);
  }

  async function copyShare() {
    const url = buildShareUrl();
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(url); ok = true; }
    } catch (_) { ok = false; }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
      ta.remove();
    }
    const ja = state.lang === 'ja';
    toast(ok ? (ja ? '✓ 条件付きのURLをコピーしました' : '✓ Link copied to clipboard') : (ja ? 'コピーできませんでした。アドレスバーのURLをご利用ください。' : 'Copy failed. Please copy the URL from the address bar.'));
  }

  // =====================================================================
  //  Init
  // =====================================================================
  function init() {
    readUrl();
    fillInputs();
    $('year').textContent = new Date().getFullYear();

    // Japan
    $('jpIncome').addEventListener('input', (e) => {
      const v = Math.max(0, readNum(e.target, 0));
      state.jp.income = state.jp.unit === 'man' ? v * 10000 : v;
      $('jpIncomeRange').value = clamp(Math.round(state.jp.income / 10000), 100, 2000);
      render();
    });
    $('jpIncomeRange').addEventListener('input', (e) => {
      state.jp.income = +e.target.value * 10000;
      $('jpIncome').value = state.jp.unit === 'man' ? +e.target.value : state.jp.income;
      render();
    });
    document.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => {
      state.jp.unit = b.dataset.unit; fillInputs(); render();
    }));
    $('jpBonus').addEventListener('input', (e) => { state.jp.bonus = +e.target.value; render(); });
    document.querySelectorAll('[data-age]').forEach((b) => b.addEventListener('click', () => {
      state.jp.age = +b.dataset.age; setPressed('[data-age]', 'age', state.jp.age); render();
    }));
    $('jpDep').addEventListener('input', (e) => { state.jp.dep = clamp(Math.round(readNum(e.target, 0)), 0, 10); render(); });
    document.querySelectorAll('.dep-step').forEach((b) => b.addEventListener('click', () => {
      state.jp.dep = clamp(state.jp.dep + (+b.dataset.step), 0, 10); $('jpDep').value = state.jp.dep; render();
    }));

    // US
    $('usGross').addEventListener('input', (e) => {
      state.us.gross = Math.max(0, readNum(e.target, 0));
      $('usGrossRange').value = clamp(state.us.gross, 10000, 400000);
      render();
    });
    $('usGrossRange').addEventListener('input', (e) => { state.us.gross = +e.target.value; $('usGross').value = state.us.gross; render(); });
    document.querySelectorAll('[data-freq]').forEach((b) => b.addEventListener('click', () => {
      state.us.freq = b.dataset.freq; setPressed('[data-freq]', 'freq', state.us.freq); render();
    }));
    document.querySelectorAll('[data-fs]').forEach((b) => b.addEventListener('click', () => {
      state.us.fs = b.dataset.fs; setPressed('[data-fs]', 'fs', state.us.fs); render();
    }));
    $('us401k').addEventListener('input', (e) => { state.us.k401 = clamp(readNum(e.target, 0), 0, 100); render(); });
    $('usState').addEventListener('input', (e) => { state.us.state = clamp(readNum(e.target, 0), 0, 20); render(); });

    // Common
    $('langToggle').addEventListener('click', () => setLang(state.lang === 'ja' ? 'en' : 'ja'));
    $('shareBtn').addEventListener('click', copyShare);
    $('resetBtn').addEventListener('click', () => {
      if (state.lang === 'ja') state.jp = { ...DEFAULTS.jp, unit: state.jp.unit };
      else state.us = { ...DEFAULTS.us };
      fillInputs(); render();
    });

    applyLang();
    render();
  }

  // Exposed for testing in the console (no effect on the page)
  window.TakeHome = { calcJP, calcUS };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
