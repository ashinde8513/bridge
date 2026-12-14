'use strict';
// Tests for the calculation core inside index.html, plus a smoke test of the chart drawing. Run from the repo root with: node --test
// Every expected number below was worked out by hand (or with a calculator) from the fixture next to it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const coreSrc = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const mod = {exports: {}};
// The core is the repo's own source, run in this realm so deepEqual sees ordinary arrays and objects.
new vm.Script(`(function (module) {${coreSrc}\n})`, {filename: 'index.html#core'}).runInThisContext()(mod);
const C = mod.exports;

const near = (got, want, what = 'value') => assert.ok(Math.abs(got - want) < 0.005, `${what}: expected ${want}, got ${got}`);
const eff = (res, key) => res.effects.find(e => e.key === key).amount;
const total = res => res.effects.reduce((s, e) => s + e.amount, 0);
function noBadNumbers(v, where = 'result') {
  if (typeof v === 'number') assert.ok(Number.isFinite(v), `${where} is ${v}`);
  else if (v && typeof v === 'object') for (const [k, x] of v instanceof Map ? v : Object.entries(v)) noBadNumbers(x, `${where}.${k}`);
}
const rows = (mode, text) => {
  const rd = C.read(mode, text);
  assert.deepEqual(rd.errors, [], 'fixture should read cleanly');
  return rd.rows;
};

// A hand-built price-volume-mix fixture: two continuing items, one new, one discontinued.
const PVM = `item,base_units,base_price,actual_units,actual_price,base_unit_cost,actual_unit_cost
A,100,10,120,11,6,7
B,50,40,40,38,25,24
N,,,10,25,,15
D,20,5,,,4,
`;

test('the page is one self-contained file with the agreed policy line', () => {
  assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; form-action 'none'">`));
  assert.ok(!/<(script|link|img|iframe)[^>]+(src|href)\s*=/i.test(html.replace('<link rel="icon" href="data:,">', '')), 'no external script, style, image or frame');
  assert.ok(html.includes('<link rel="icon" href="data:,">'), 'an inline icon, so a browser does not ask for /favicon.ico');
  assert.ok(!/\b(fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie)/.test(html), 'no network or storage calls');
});

test('every script block compiles', () => {
  const blocks = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(blocks.length, 2);
  for (const b of blocks) assert.doesNotThrow(() => new vm.Script(b));
});

test('parseNumber reads the formats Excel pastes', () => {
  assert.equal(C.parseNumber('1234'), 1234);
  assert.equal(C.parseNumber('$1,234.50'), 1234.5);
  assert.equal(C.parseNumber('(1,234)'), -1234);
  assert.equal(C.parseNumber('$ (1,234.00)'), -1234);
  assert.equal(C.parseNumber('-$1,234'), -1234);
  assert.equal(C.parseNumber('1,234-'), -1234);
  assert.equal(C.parseNumber('−5'), -5); // U+2212 minus sign, as Excel and Word write it
  assert.equal(C.parseNumber('+7'), 7);
  assert.equal(C.parseNumber(' 2 500 '), 2500);
  assert.equal(C.parseNumber('1e3'), 1000);
  assert.equal(C.parseNumber('.5'), 0.5);
  near(C.parseNumber('12.5%'), 0.125);
  near(C.parseNumber('(3%)'), -0.03);
  assert.equal(C.parseNumber(''), null);
  assert.equal(C.parseNumber('   '), null);
  assert.equal(C.parseNumber(null), null);
  assert.equal(C.parseNumber('-'), 0); // accounting format prints zero as a dash
  assert.equal(C.parseNumber('$ -'), 0);
  for (const bad of ['abc', 'N/A', '#DIV/0!', '12abc', '1.2.3', '--5', '5-3']) assert.ok(Number.isNaN(C.parseNumber(bad)), bad);
});

test('parseTable handles CSV quotes, tabs from Excel, blank lines and a byte order mark', () => {
  const csv = C.parseTable(String.fromCharCode(0xFEFF) + 'item,amount\r\n"Bolt, large","1,200"\r\n\r\n"He said ""go""",5\r\n');
  assert.equal(csv.delim, ',');
  assert.deepEqual(csv.rows.map(r => r.cells), [['item', 'amount'], ['Bolt, large', '1,200'], ['He said "go"', '5']]);
  assert.deepEqual(csv.rows.map(r => r.line), [1, 2, 4]); // row numbers are the lines the user sees
  const tsv = C.parseTable('item\tamount\nBolt, large\t1,200\n');
  assert.equal(tsv.delim, '\t');
  assert.deepEqual(tsv.rows[1].cells, ['Bolt, large', '1,200']);
  assert.deepEqual(C.parseTable('').rows, []);
  assert.deepEqual(C.parseTable(null).rows, []);
});

test('header aliases ignore case, spaces and punctuation', () => {
  const m = C.mapHeaders('pvm', ['Product Name', 'Plan Units', 'plan_price', 'ACTUAL-UNITS', 'Actual Price ($)', 'Notes']);
  assert.deepEqual(m.idx, {item: 0, base_units: 1, base_price: 2, actual_units: 3, actual_price: 4});
  assert.deepEqual(m.ignored, ['Notes']);
  assert.deepEqual(m.labels, {base: 'Plan', actual: 'Actual'});
  const py = C.mapHeaders('pvm', ['SKU', 'PY Units', 'PY Revenue', 'CY Units', 'CY Revenue']);
  assert.deepEqual(py.idx, {item: 0, base_units: 1, base_revenue: 2, actual_units: 3, actual_revenue: 4});
  assert.deepEqual(py.labels, {base: 'Prior year', actual: 'Current year'});
  const ev = C.mapHeaders('ru', ['Labor category', 'Earned hours', 'Budgeted rate', 'Actual hours', 'Actual rate']);
  assert.deepEqual(ev.idx, {item: 0, base_qty: 1, base_rate: 2, actual_qty: 3, actual_rate: 4});
  assert.equal(ev.labels.base, 'Earned');
  const fx = C.mapHeaders('flux', ['GL Account', 'Section', 'Account type', 'Budget', 'Actuals', 'Comment']);
  assert.deepEqual(fx.idx, {account: 0, group: 1, type: 2, base: 3, actual: 4, note: 5});
  const suffix = C.mapHeaders('ru', ['Part', 'Qty (standard)', 'Unit cost std', 'Qty actual', 'Unit cost actual']);
  assert.deepEqual(suffix.idx, {item: 0, base_qty: 1, base_rate: 2, actual_qty: 3, actual_rate: 4});
  // words that merely contain a period word are not taken for one
  assert.deepEqual(C.mapHeaders('ru', ['Item', 'Quantity', 'Activity', 'Supply']).idx, {item: 0});
});

test('price-volume-mix: hand-built fixture sums to the revenue change to the cent', () => {
  // Continuing A and B: Q0 150, R0 3,000, average price 20, Q1 160, R1 2,840.
  const r = C.pvm(rows('pvm', PVM));
  near(r.base, 3100, 'base revenue'); // 3,000 + D 100
  near(r.actual, 3090, 'actual revenue'); // 2,840 + N 250
  near(eff(r, 'volume'), 200, 'volume'); // (160 − 150) × 20
  near(eff(r, 'mix'), -400, 'mix'); // (120 × 10 + 40 × 40) − 160 × 20
  near(eff(r, 'price'), 40, 'price'); // 1 × 120 − 2 × 40
  near(eff(r, 'new'), 250, 'new items');
  near(eff(r, 'discontinued'), -100, 'discontinued items');
  near(total(r), r.change, 'sum of effects');
  near(r.change, -10, 'change');
  near(r.residual, 0, 'residual');
  // per-item drill-down adds back to each effect
  const A = r.lines.find(l => l.item === 'A'), B = r.lines.find(l => l.item === 'B');
  near(A.volume, 66.67, 'A volume'); near(B.volume, 133.33, 'B volume');
  near(A.mix, -133.33, 'A mix'); near(B.mix, -266.67, 'B mix');
  assert.deepEqual(r.lines.map(l => l.status), ['continuing', 'continuing', 'new', 'discontinued']);
  assert.deepEqual(r.effects.find(e => e.key === 'mix').items.map(i => i.label), ['B', 'A']); // sorted by size
});

test('price-volume-mix: margin bridge sums to the gross margin change to the cent', () => {
  // Unit margins: A 4 then 4, B 15 then 14, N 10, D 1. Base margin 1,170, actual 1,140.
  const r = C.pvm(rows('pvm', PVM), {margin: true});
  assert.equal(r.measure, 'margin');
  near(r.base, 1170, 'base margin'); near(r.actual, 1140, 'actual margin');
  near(eff(r, 'volume'), 76.67, 'volume'); // 10 × (1,150 ÷ 150)
  near(eff(r, 'mix'), -146.67, 'mix'); // 1,080 − 160 × 7.6667
  near(eff(r, 'price'), 40, 'price');
  near(eff(r, 'cost'), -80, 'unit cost'); // −(1 × 120 − 1 × 40)
  near(eff(r, 'new'), 100, 'new items'); // 10 × (25 − 15)
  near(eff(r, 'discontinued'), -20, 'discontinued items'); // −20 × (5 − 4)
  near(total(r), -30, 'sum of effects');
  near(r.residual, 0, 'residual');
});

test('price-volume-mix: units not comparable gives one volume effect per item', () => {
  const r = C.pvm(rows('pvm', PVM), {combine: true});
  assert.deepEqual(r.effects.map(e => e.key), ['volume', 'price', 'new', 'discontinued']);
  near(eff(r, 'volume'), -200, 'volume'); // 20 × 10 − 10 × 40
  near(total(r), -10, 'sum of effects');
  near(r.residual, 0, 'residual');
});

test('price-volume-mix: revenue-only input derives the price', () => {
  const rd = C.read('pvm', 'product,py_units,py_revenue,cy_units,cy_revenue\nA,100,"1,000",120,"1,320"\nB,50,"2,000",40,"1,520"\n');
  assert.deepEqual(rd.errors, []);
  assert.deepEqual(rd.labels, {base: 'Prior year', actual: 'Current year'});
  near(rd.rows[0].p0, 10, 'derived base price'); near(rd.rows[0].p1, 11, 'derived actual price');
  const r = C.pvm(rd.rows);
  near(eff(r, 'volume'), 200); near(eff(r, 'mix'), -400); near(eff(r, 'price'), 40);
  near(r.change, -160); near(r.residual, 0);
  assert.equal(C.canMargin(rd.rows), false);
  assert.equal(C.pvm(rd.rows, {margin: true}).measure, 'revenue'); // no unit costs, so it stays a revenue bridge
});

test('price-volume-mix: revenue without units is kept in its own step', () => {
  const r = C.pvm(rows('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nA,100,1000,120,1320\nServices,,500,,650\n'));
  near(eff(r, 'volume'), 200); near(eff(r, 'mix'), 0); near(eff(r, 'price'), 120);
  near(eff(r, 'nounits'), 150);
  near(r.change, 470); near(r.residual, 0);
});

test('price-volume-mix: the sample matches its hand check', () => {
  const data = rows('pvm', C.SAMPLES.pvm);
  const r = C.pvm(data);
  near(r.base, 47440000); near(r.actual, 52642000); near(r.change, 5202000);
  near(eff(r, 'volume'), 2553021.28); // 5,300 units × 481.7021 base average price
  near(eff(r, 'mix'), 2006978.72); // 49,840,000 − 99,300 × 481.7021
  near(eff(r, 'price'), 670000);
  near(eff(r, 'new'), 2132000); near(eff(r, 'discontinued'), -2160000);
  near(r.residual, 0);
  const m = C.pvm(data, {margin: true});
  near(m.base, 16876000); near(m.actual, 18822900);
  near(eff(m, 'volume'), 922200); near(eff(m, 'mix'), 824300); near(eff(m, 'price'), 670000);
  near(eff(m, 'cost'), -703600); near(eff(m, 'new'), 754000); near(eff(m, 'discontinued'), -520000);
  near(m.residual, 0);
  const c = C.pvm(data, {combine: true});
  near(eff(c, 'volume'), 4560000); near(c.residual, 0);
});

test('rate and usage: hand-built fixture sums to the cost change to the cent', () => {
  // X: 100 h at 20 to 110 h at 22. Y: 50 h at 30 to 45 h at 28. Z dropped. W new.
  const data = rows('ru', 'item,base_qty,base_rate,actual_qty,actual_rate\nX,100,20,110,22\nY,50,30,45,28\nZ,10,5,,\nW,,,4,25\n');
  const r = C.rateUsage(data);
  near(eff(r, 'rate'), 130, 'rate'); // 2 × 110 − 2 × 45
  near(eff(r, 'usage'), 50, 'usage'); // 10 × 20 − 5 × 30
  near(eff(r, 'dropped'), -50, 'dropped'); near(eff(r, 'added'), 100, 'new');
  near(r.base, 3550); near(r.actual, 3780); near(r.change, 230);
  near(total(r), 230, 'sum of effects'); near(r.residual, 0, 'residual');
  const X = r.lines[0];
  near(X.rate + X.usage, 110 * 22 - 100 * 20, 'one line: rate + usage = r1·q1 − r0·q0');
  // Earned value convention: variance = earned − actual, so every sign flips and positive is favorable.
  const e = C.rateUsage(data, {evm: true});
  near(e.cv, -230, 'cost variance');
  near(e.effects.find(x => x.key === 'rate').variance, -130, 'rate variance'); // (r0 − r1) × q1
  near(e.effects.find(x => x.key === 'efficiency').variance, -50, 'efficiency variance'); // (q0 − q1) × r0
  near(e.effects.reduce((s, x) => s + x.variance, 0), e.cv, 'variances sum to CV');
  // higher cost is unfavorable, lower is favorable
  const B = C.bridge(r, {});
  assert.equal(B.higherIsFavorable, false);
  assert.equal(B.steps.find(s => s.key === 'rate').fav, false);
  assert.equal(B.steps.find(s => s.key === 'dropped').fav, true);
});

test('rate and usage: amounts in place of rates, and the sample hand check', () => {
  const a = rows('ru', 'resource,budget hours,budget cost,actual hours,actual cost\nX,100,"2,000",110,"2,420"\n');
  near(a[0].r0, 20); near(a[0].r1, 22);
  const s = C.rateUsage(rows('ru', C.SAMPLES.ru), {evm: true});
  near(s.base, 1557300, 'earned value'); near(s.actual, 1916000, 'actual cost'); near(s.cv, -358700, 'cost variance');
  near(eff(s, 'rate'), 67850); near(eff(s, 'efficiency'), 207150); near(eff(s, 'added'), 83700);
  near(s.residual, 0);
});

test('account flux: change, direction, materiality and operating result', () => {
  const r = C.flux(rows('flux', C.SAMPLES.flux));
  assert.equal(r.basis, 'result');
  near(r.revenue.base, 21600000); near(r.expense.base, 17735000);
  near(r.base, 3865000); near(r.actual, 3247000); near(r.change, -618000); near(r.residual, 0);
  const line = n => r.lines.find(l => l.account === n);
  assert.equal(line('Product revenue').fav, true); // revenue up
  assert.equal(line('Service revenue').fav, false); // revenue down
  assert.equal(line('Materials').fav, false); // expense up
  assert.equal(line('Marketing').fav, true); // expense down
  assert.equal(line('Rent and facilities').fav, null); // no change
  near(line('Materials').change, 880000); near(line('Materials').pct, 880000 / 7900000);
  near(line('Materials').impact, -880000, 'a cost increase lowers the operating result');
  // default line: more than $50,000 and more than 10%
  assert.deepEqual(r.lines.filter(l => l.material).map(l => l.account), ['Materials', 'Freight', 'Marketing']);
  assert.equal(line('Product revenue').material, false, '+$750K is only 4.1%');
  assert.equal(line('Travel').material, false, '19.4% is only $35K');
  const tight = C.flux(rows('flux', C.SAMPLES.flux), {matAmount: 30000, matPct: 0.15});
  assert.deepEqual(tight.lines.filter(l => l.material).map(l => l.account), ['Freight', 'Travel', 'Professional fees']);
  assert.deepEqual(r.groups.map(g => g.group), ['Revenue', 'Cost of sales', 'Operating expenses']);
  near(r.groups[1].actual - r.groups[1].base, 1040000, 'cost of sales subtotal change');
});

test('account flux: type words, favorable_when, inferred types and expense-only data', () => {
  const fw = rows('flux', 'account,favorable_when,base,actual\nBookings,Higher,100,120\nScrap,lower,50,40\n');
  assert.deepEqual(fw.map(r => r.type), ['revenue', 'expense']);
  assert.deepEqual(C.flux(fw).lines.map(l => l.fav), [true, true]);
  const words = rows('flux', 'account,type,base,actual\nFees,Income,10,12\nHosting,Cost,5,6\n');
  assert.deepEqual(words.map(r => r.type), ['revenue', 'expense']);
  const guess = C.read('flux', 'account,budget,actual\nProduct sales,100,90\nCost of sales,60,50\nRent,10,10\n');
  assert.deepEqual(guess.rows.map(r => r.type), ['revenue', 'expense', 'expense']);
  assert.match(guess.warnings[0].msg, /No type was given for 3 lines/);
  const bad = C.read('flux', 'account,type,base,actual\nCash,asset,1,2\n');
  assert.equal(bad.errors[0].row, 2); assert.equal(bad.errors[0].col, 'type');
  const exp = C.flux(rows('flux', 'account,type,base,actual\nLabor,expense,100,130\nTravel,expense,20,10\n'));
  assert.equal(exp.basis, 'expense');
  near(exp.base, 120); near(exp.actual, 140);
  const B = C.bridge(exp, {});
  assert.equal(B.higherIsFavorable, false);
  assert.deepEqual(B.steps.map(s => [s.label, s.amount, s.fav]), [['Labor', 30, false], ['Travel', -10, true]]);
});

test('small steps roll into Other, and material lines always keep their own step', () => {
  const r = C.flux(rows('flux', C.SAMPLES.flux));
  const B = C.bridge(r, {topN: 8});
  assert.equal(B.steps.length, 9);
  assert.equal(B.steps[8].label, 'Other (5 lines)');
  near(B.steps[8].amount, -103000);
  assert.deepEqual(B.steps[8].items.map(i => i.label), ['Professional fees', 'Travel', 'Other operating expense', 'Software and subscriptions', 'Depreciation']);
  near(B.residual, 0);
  const B3 = C.bridge(r, {topN: 3}); // the three largest, plus Freight and Marketing because they are material
  assert.deepEqual(B3.steps.map(s => s.label), ['Product revenue', 'Service revenue', 'Materials', 'Freight', 'Marketing', 'Other (8 lines)']);
  near(B3.steps[5].amount, -293000); near(B3.residual, 0);
  // one leftover step is not worth a bucket
  const four = [10, -8, 5, 1].map((amount, i) => ({kind: 'step', label: `S${i}`, amount}));
  assert.equal(C.limitSteps(four, 3, null, 'item').length, 4);
  const five = C.limitSteps([...four, {kind: 'step', label: 'S4', amount: -2}], 3, null, 'item');
  assert.deepEqual(five.map(s => s.label), ['S0', 'S1', 'S2', 'Other (2 items)']);
  near(five[3].amount, -1);
});

test('walk: end = start + drivers, and a different end shows as Unexplained', () => {
  const rd = C.read('walk', C.SAMPLES.walk);
  assert.deepEqual(rd.errors, []);
  assert.deepEqual(rd.meta, {start: {label: 'Prior EAC (October)', value: 48200000}, end: {label: 'Current EAC (November)', value: 50400000}});
  assert.equal(rd.rows.length, 7);
  assert.equal(rd.rows[0].label, 'Labor hours growth, avionics');
  const w = C.walk(48200000, rd.rows, 50400000);
  near(w.computed, 50335000); near(w.unexplained, 65000); near(w.actual, 50400000); near(w.residual, 0);
  assert.equal(w.steps.at(-1).label, 'Unexplained');
  const open = C.walk(48200000, rd.rows, null);
  near(open.actual, 50335000); assert.equal(open.unexplained, 0); assert.ok(!open.steps.some(s => s.unexplained));
  assert.ok(!C.walk(48200000, rd.rows, 50335000).steps.some(s => s.unexplained), 'an end that ties has no plug');
  const cost = C.bridge(w, {higherIsFavorable: false});
  assert.equal(cost.steps[0].fav, false); // cost growth
  assert.equal(cost.steps.find(s => s.label === 'Software reuse risk retired').fav, true);
  assert.equal(cost.steps.at(-1).fav, null); // unexplained is neither
  near(cost.residual, 0);
  assert.equal(C.bridge(w, {higherIsFavorable: true}).steps[0].fav, true); // the same step on a profit walk
});

test('walk: subtotal rows show the running total and are not counted as drivers', () => {
  const rd = C.read('walk', 'label,amount,category\nOpening cash,100,start\nReceipts,50,\nPayments,-30,\nOperating cash,,subtotal\nCapex,-45,\nNo amount,,\n');
  assert.match(rd.warnings[0].msg, /No amount/);
  const w = C.walk(rd.meta.start.value, rd.rows, null);
  assert.deepEqual(w.steps.map(s => [s.kind, s.amount]), [['step', 50], ['step', -30], ['subtotal', 120], ['step', -45]]);
  near(w.actual, 75);
  const B = C.bridge(w, {higherIsFavorable: true, topN: 3});
  assert.equal(B.steps[2].fav, null); near(B.residual, 0);
});

test('zero and blank inputs give nulls and zeros, never NaN or Infinity', () => {
  const p = C.pvm(rows('pvm', 'item,base_units,base_price,actual_units,actual_price\nGhost,,,,\nZero,0,0,0,0\nOffset,-5,10,5,10\nBack,5,10,-5,10\n'));
  noBadNumbers(p, 'pvm');
  assert.equal(p.totals.avg0, null); // base units net to zero, so there is no average price
  assert.equal(p.combine, true); assert.equal(p.notes.length, 1);
  near(p.residual, 0);
  const none = C.pvm(rows('pvm', 'item,base_units,base_price,actual_units,actual_price\nGhost,,,,\n'));
  noBadNumbers(none, 'empty pvm');
  const Bp = C.bridge(none, {});
  assert.equal(Bp.pct, null); // no base, so no percent
  const F = C.formatter('auto', 'auto', [Bp.start, Bp.end]);
  const words = [C.headline(Bp, F, {subject: 'Revenue', baseNoun: 'plan'}), ...C.commentary(Bp, F, {subject: 'Revenue', baseNoun: 'plan'}), F.pct(Bp.pct), F.money(null)].join(' ');
  assert.doesNotMatch(words, /NaN|Infinity|undefined|null/);
  assert.equal(C.headline(Bp, F, {subject: 'Revenue', baseNoun: 'plan'}), 'Revenue is in line with plan');
  const r = C.rateUsage(rows('ru', 'item,base_qty,base_rate,actual_qty,actual_rate\nNew,,,10,5\nBlank,,,,\n'), {evm: true});
  noBadNumbers(r, 'rate usage');
  const Br = C.bridge(r, {});
  assert.equal(Br.pct, null);
  assert.doesNotMatch(C.commentary(Br, C.formatter('auto', 'auto', [0, 50]), {subject: 'Actual cost', baseNoun: 'earned value', evm: true}).join(' '), /NaN|Infinity|undefined/);
  const f = C.flux(rows('flux', 'account,type,base,actual\nNew line,expense,0,80000\nFlat,revenue,0,0\n'));
  noBadNumbers(f, 'flux');
  assert.equal(f.lines[0].pct, null);
  assert.equal(f.lines[0].material, true, 'a new line over the dollar threshold needs an explanation');
  noBadNumbers(C.walk(0, [], null), 'walk');
});

test('bad input is reported with the row, the column and a fix', () => {
  assert.equal(C.read('pvm', '').errors[0].msg, 'There is no data to read.');
  assert.equal(C.read('ru', 'item,base_qty,base_rate,actual_qty,actual_rate\n').errors[0].msg, 'The header row has no data under it.');
  const miss = C.read('pvm', 'item,units,price\nA,1,2\n').errors[0];
  assert.match(miss.msg, /Missing columns: base_units, base_price or base_revenue, actual_units, actual_price or actual_revenue/);
  assert.match(miss.fix, /Your header row reads: item, units, price/);
  const nan = C.read('ru', 'item,base_qty,base_rate,actual_qty,Actual Rate\nA,10,5,12,5\nB,10,5,12,x5\n').errors;
  assert.equal(nan.length, 1);
  assert.deepEqual([nan[0].row, nan[0].col], [3, 'Actual Rate']);
  assert.match(nan[0].msg, /x5/);
  const noPrice = C.read('pvm', 'item,base_units,base_price,actual_units,actual_price\nA,10,,12,5\n').errors;
  assert.deepEqual([noPrice[0].row, noPrice[0].col], [2, 'base_price']);
  assert.match(C.read('flux', 'account;type;budget;actual\nSales;revenue;1;2\n').errors[0].fix, /semicolon/);
  // total and computed lines in a pasted statement are left out, with a note
  const tot = C.read('flux', C.SAMPLES.flux + 'Total expense,,expense,17735000,18953000\nOperating income,,,3865000,3247000\nSection heading,,,,\n');
  assert.deepEqual(tot.errors, []);
  assert.equal(tot.rows.length, 14);
  assert.deepEqual(tot.warnings.map(w => w.row), [16, 17, 18]);
  // an unknown first column is taken as the name
  const named = C.read('pvm', 'Widget,plan units,plan price,actual units,actual price\nGizmo,1,2,3,4\n');
  assert.equal(named.rows[0].item, 'Gizmo'); assert.deepEqual(named.ignored, []);
});

test('formatter picks units, keeps small steps readable and prints no NaN', () => {
  const F = C.formatter('auto', 'auto', [47440000, 52642000, 670000]);
  assert.deepEqual([F.unit, F.decimals], ['M', 2]);
  assert.equal(F.money(47440000), '$47.44M');
  assert.equal(F.signed(-2160000), '−$2.16M');
  assert.equal(F.signed(670000), '+$0.67M');
  assert.equal(F.num(-2160000, true), '−2.16');
  assert.equal(F.signed(0), '$0.00M'); assert.equal(F.signed(-1), '$0.00M'); // no sign on a figure that rounds to zero
  const K = C.formatter('auto', 'auto', [1557300, 1916000, 67850]);
  assert.deepEqual([K.unit, K.decimals], ['K', 0]);
  assert.equal(K.money(1557300), '$1,557K'); assert.equal(K.signed(-358700), '−$359K');
  assert.equal(C.formatter('auto', 'auto', [950, 12.5]).money(12.5), '$12.50');
  assert.equal(C.formatter('M', 1, []).money(52642000), '$52.6M');
  assert.equal(C.formatter('n', 0, []).signed(12), '+12');
  assert.equal(F.money(null), '–'); assert.equal(F.pct(null), 'n/a');
  assert.equal(F.pct(0.1097), '11.0%'); assert.equal(F.pct(-0.125, true), '−12.5%'); assert.equal(F.pct(0.05, true), '+5.0%');
});

test('headline and commentary are built from the numbers only', () => {
  const p = C.pvm(rows('pvm', C.SAMPLES.pvm));
  const B = C.bridge(p, {baseLabel: 'Plan', actualLabel: 'Actual'});
  const F = C.formatter('auto', 'auto', [B.start, B.end, ...B.steps.map(s => s.amount)]);
  const ctx = {subject: 'Revenue', baseNoun: 'plan'};
  assert.equal(C.headline(B, F, ctx), 'Revenue is $5.20M (11.0%) above plan');
  assert.equal(C.topDrivers(B, F, ctx), 'volume +$2.55M, discontinued items −$2.16M, new items +$2.13M');
  assert.deepEqual(C.commentary(B, F, ctx), ['Revenue was $52.64M, $5.20M (11.0%) above plan of $47.44M, a favorable variance. Higher volume added $2.55M, new items added $2.13M and a richer mix added $2.01M. Discontinued items (−$2.16M) partly offset that. The largest single item effect was Servo actuator SA-300 on mix (+$3.00M).']);
  assert.equal(B.steps.find(s => s.key === 'volume').fav, true);
  assert.equal(B.steps.find(s => s.key === 'discontinued').fav, false);
});

test('earned value wording states cost variance, positive favorable', () => {
  const data = rows('ru', C.SAMPLES.ru);
  const e = C.rateUsage(data, {evm: true});
  const B = C.bridge(e, {baseLabel: 'Earned value', actualLabel: 'Actual cost'});
  const F = C.formatter('auto', 'auto', [B.start, B.end, ...B.steps.map(s => s.amount)]);
  const ctx = {subject: 'Actual cost', baseNoun: 'earned value', evm: true};
  assert.equal(C.headline(B, F, ctx), 'Actual cost is $359K (23.0%) above earned value');
  assert.equal(C.topDrivers(B, F, ctx), 'efficiency −$207K, new items −$84K, rate −$68K');
  assert.deepEqual(C.commentary(B, F, ctx), ['Cost variance was −$359K (−23.0% of earned value), unfavorable. Earned value was $1,557K against actual cost of $1,916K. The variance splits into rate (−$68K), efficiency (−$207K) and new items (−$84K). The largest single item effect was Engineer II on efficiency (−$101K).']);
  const s = C.bridge(C.rateUsage(data), {baseLabel: 'Budget cost', actualLabel: 'Actual cost'});
  assert.deepEqual(C.commentary(s, F, {subject: 'Cost', baseNoun: 'budget'}), ['Cost was $1,916K, $359K (23.0%) above budget of $1,557K, an unfavorable variance. Higher usage added $207K, new items added $84K and higher rates added $68K. The largest single item effect was Engineer II on usage (+$101K).']);
});

test('flux commentary names the material lines and carries the typed explanations', () => {
  const r = C.flux(rows('flux', C.SAMPLES.flux));
  const B = C.bridge(r, {baseLabel: 'Budget', actualLabel: 'Actual', topN: 8});
  const F = C.formatter('auto', 'auto', [B.start, B.end, ...B.steps.map(s => s.amount)]);
  const ctx = {subject: 'Operating result', baseNoun: 'budget', lines: r.lines, matAmount: r.matAmount, matPct: r.matPct,
    notes: new Map([['Materials', 'Resin prices rose after the supplier change']])};
  assert.equal(C.headline(B, F, ctx), 'Operating result is $618K (16.0%) below budget');
  assert.deepEqual(C.commentary(B, F, ctx), [
    'Operating result was $3,247K, $618K (16.0%) below budget of $3,865K, an unfavorable variance. The main drivers were higher Materials (+$880K), lower Service revenue (−$150K) and higher Freight (+$110K). Higher Product revenue (+$750K) and lower Marketing (−$65K) partly offset that. Materials (+11.1%), Freight (+26.8%) and Marketing (−12.5%) moved by more than the materiality line of $50,000 and 10%.',
    'Materials: Resin prices rose after the supplier change.',
    'Freight and Marketing still need an explanation.',
  ]);
});

test('walk commentary flags the unexplained amount', () => {
  const rd = C.read('walk', C.SAMPLES.walk);
  const w = C.walk(rd.meta.start.value, rd.rows, rd.meta.end.value);
  const B = C.bridge(w, {startLabel: rd.meta.start.label, endLabel: rd.meta.end.label, higherIsFavorable: false});
  const F = C.formatter('auto', 'auto', [B.start, B.end, ...B.steps.map(s => s.amount)]);
  const text = C.commentary(B, F, {subject: B.endLabel, baseNoun: B.startLabel});
  assert.deepEqual(text, ['Current EAC (November) was $50.40M, $2.20M (4.6%) above Prior EAC (October) of $48.20M, an unfavorable variance. The main drivers were Labor hours growth, avionics (+$1.15M), Late valve subcontract (+$0.62M) and Added thermal test (scope change) (+$0.45M). Software reuse risk retired (−$0.51M) and Travel and other direct cost underrun (−$0.10M) partly offset that. $0.07M of the change is not explained by the listed drivers.']);
});

test('exports guard against formula injection and keep numbers as numbers', () => {
  assert.equal(C.safeCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(C.safeCell('+1'), "'+1"); assert.equal(C.safeCell('-x'), "'-x"); assert.equal(C.safeCell('@cmd'), "'@cmd");
  assert.equal(C.safeCell(-1234.567), '-1234.57');
  assert.equal(C.safeCell('Line\tone\ntwo'), 'Line one two');
  assert.equal(C.safeCell(null), '');
  for (const hidden of ['\v', '\f', '\x00', '\x1f', ' ']) assert.equal(C.safeCell(hidden + '=1+1'), "' =1+1", JSON.stringify(hidden)); // a formula behind an invisible character
  for (const zero of ['\uFEFF', '\u200B']) assert.equal(C.safeCell(zero + '=1+1'), "'=1+1", JSON.stringify(zero));   // a zero-width character is removed, then the formula is guarded
  assert.deepEqual([C.safeCell('ok\u200Btext'), C.safeCell('a\tb')], ['oktext', 'a b']);   // inside text a zero-width character leaves no gap; a tab becomes a space
  assert.equal(C.safeCell(' -5'), ' -5');
  assert.equal(C.toTSV([['a', 1], ['=b', -2]]), "a\t1\n'=b\t-2");
  assert.equal(C.toCSV([['Bolt, large', 'say "hi"'], ['=x', 3]]), '"Bolt, large","say ""hi"""\n\'=x,3');
});

test('sample and template files match the page and read cleanly', () => {
  const NAMES = {pvm: 'price-volume-mix', ru: 'rate-usage', flux: 'account-flux', walk: 'walk'};
  for (const [k, name] of Object.entries(NAMES)) {
    assert.equal(fs.readFileSync(path.join(root, 'samples', `${name}-sample.csv`), 'utf8'), C.SAMPLES[k], `${name} sample`);
    assert.equal(fs.readFileSync(path.join(root, 'samples', `${name}-template.csv`), 'utf8'), C.TEMPLATES[k], `${name} template`);
    for (const text of [C.SAMPLES[k], C.TEMPLATES[k]]) {
      const rd = C.read(k, text);
      assert.deepEqual(rd.errors, [], name); assert.deepEqual(rd.ignored, [], name);
    }
  }
});

// The chart code lives in the page's second script. It is sliced out by its section comment and run without a DOM.
test('the waterfall draws every sample, and awkward data, with finite whole-pixel coordinates', () => {
  const from = html.indexOf('// ---------- waterfall ----------'), to = html.indexOf('function draw(');
  assert.ok(from > 0 && to > from, 'the waterfall section is where the test expects it');
  const esc = new vm.Script(`(function () {${html.match(/^const esc = .*$/m)[0]}\nreturn esc;})`, {filename: 'index.html#esc'}).runInThisContext()(); // the page's own escaping, not a copy
  const waterfall = new vm.Script(`(function (C, esc) {${html.slice(from, to)}\nreturn waterfall;})`, {filename: 'index.html#waterfall'}).runInThisContext()(C, esc);
  const T = {bg: '#fff', ink: '#111', slate: '#555', rule: '#ddd', green: '#080', red: '#c00'};
  const bridges = {
    pvm: C.bridge(C.pvm(rows('pvm', C.SAMPLES.pvm)), {baseLabel: 'Plan', actualLabel: 'Actual'}),
    ru: C.bridge(C.rateUsage(rows('ru', C.SAMPLES.ru), {evm: true}), {baseLabel: 'Earned value', actualLabel: 'Actual cost'}),
    flux: C.bridge(C.flux(rows('flux', C.SAMPLES.flux)), {baseLabel: 'Budget', actualLabel: 'Actual'}),
    walk: C.bridge(C.walk(48200000, rows('walk', C.SAMPLES.walk), 50400000), {startLabel: 'Prior EAC', endLabel: 'Current EAC'}),
    zero: C.bridge(C.walk(0, [{kind: 'step', label: 'Nothing', amount: 0}], null)),
    // Levels on both sides of zero, with a running total in the middle: -500, -750, then 150.
    mixed: C.bridge(C.walk(-500, [{kind: 'step', label: 'Worse <b>', amount: -250}, {kind: 'subtotal', label: 'So far'}, {kind: 'step', label: 'Better', amount: 900}], null), {higherIsFavorable: true}),
  };
  assert.equal(bridges.mixed.end, 150);
  for (const [name, B] of Object.entries(bridges)) {
    const F = C.formatter('auto', 'auto', [B.start, B.end, ...B.steps.map(s => s.amount)]);
    for (const [W, ex] of [[254, false], [624, false], [1000, true]]) {
      const g = waterfall(B, F, W, T, ex), where = `${name} at ${W}px`;
      const marks = g.svg.replace(/<style>.*?<\/style>/, '').replace(/aria-label="[^"]*"/g, '').replace(/>[^<]*</g, '><'); // geometry only, no label text
      assert.ok(!/NaN|undefined|Infinity/.test(g.svg), `${where} has a bad number`);
      assert.ok(!/\d\.\d{2,}/.test(marks), `${where} has unrounded coordinates`);
      assert.equal(g.svg.split('class="bar"').length - 1, g.bars.length, `${where} draws every bar`);
      assert.ok(Number.isInteger(g.h) && g.h > 0, `${where} has a height`);
    }
  }
  // Earned value convention: the label has no sign, and the bar's spoken name states the cost variance.
  const ev = waterfall(bridges.ru, C.formatter('auto', 'auto', [bridges.ru.start, bridges.ru.end, ...bridges.ru.steps.map(s => s.amount)]), 624, T).svg;
  assert.ok(ev.includes('aria-label="Rate: cost variance −$68K, unfavorable"'), 'an earned value bar states its cost variance');
  assert.ok(!/<\/tspan> [+−]/.test(ev), 'earned value step labels carry no sign');
  const svg = waterfall(bridges.mixed, C.formatter('$', 0, [900]), 624, T).svg;
  assert.ok(svg.includes('Worse &lt;b&gt;') && !svg.includes('<b>'), 'labels are escaped');
});

test('a comma is read as a thousands separator and nothing else', () => {
  assert.equal(C.parseNumber('1,234.5'), 1234.5);
  assert.equal(C.parseNumber('1,234,567'), 1234567);
  assert.equal(C.parseNumber('(1,234)'), -1234);
  for (const bad of ['1,5', '12,34', '1,2345']) assert.ok(Number.isNaN(C.parseNumber(bad)), bad);
});

test('the check line names a plug instead of saying the drivers tie', () => {
  const steps = [{kind: 'step', label: 'A', amount: 300}], F = C.formatter('$', 0, []), note = ' Checked on unrounded amounts; rounded figures can differ in the last digit.';
  const tied = C.bridge(C.walk(1000, steps, null), {}), plug = C.bridge(C.walk(1000, steps, 1400), {});
  assert.deepEqual(C.check(tied, F), {state: 'ok', text: 'Drivers sum to the total change. +$300 total, residual $0.00.' + note});
  assert.deepEqual(C.check(plug, F), {state: 'plug', text: 'Listed drivers explain +$300 of the +$400 change. +$100 is unexplained.' + note});
  assert.equal(C.check(tied, C.formatter('n', 0, [])).text, 'Drivers sum to the total change. +300 total, residual 0.00.' + note); // "No currency" drops the $ everywhere
  assert.deepEqual(C.check({...tied, residual: 5}, F), {state: 'bad', text: 'Drivers do not sum to the total change. +$300 total, residual $5.00.' + note});
});

test('the largest-steps lead switches to semicolons when a label holds a comma', () => {
  const rd = C.read('walk', C.SAMPLES.walk), B = C.bridge(C.walk(rd.meta.start.value, rd.rows, rd.meta.end.value), {higherIsFavorable: false});
  const F = C.formatter('auto', 'auto', [B.start, B.end, ...B.steps.map(s => s.amount)]);
  assert.equal(C.topDrivers(B, F, {}), 'Labor hours growth, avionics +$1.15M; Late valve subcontract +$0.62M; Software reuse risk retired −$0.51M');
});

test('parentheses with a minus sign are refused, and a percent that rounds to zero has no sign', () => {
  for (const bad of ['(-5)', '(5-)', '(-5%)']) assert.ok(Number.isNaN(C.parseNumber(bad)), bad);
  const F = C.formatter('$', 0, []);
  assert.equal(F.pct(-0.0001), '0.0%');
  assert.equal(F.pct(-0.0001, true), '0.0%');
  assert.equal(F.pct(0.0001, true), '0.0%');
  assert.equal(F.pct(-0.05), '−5.0%');
  assert.equal(F.pct(0.05, true), '+5.0%');
});

test('account flux warns when one side of a line is blank and still reads it as zero', () => {
  const rd = C.read('flux', 'account,type,budget,actual\nMarketing,expense,520000,\nSales,revenue,,120\nRent,expense,10,10\n');
  assert.equal(rd.errors.length, 0);
  assert.equal(rd.rows[0].actual, 0);
  assert.deepEqual(rd.warnings, [{row: 2, col: 'actual', msg: '“Marketing” has no actual amount, so it was read as 0.'}, {row: 3, col: 'budget', msg: '“Sales” has no base amount, so it was read as 0.'}]);
});

test('a type and a favorable_when that disagree stop the read', () => {
  const head = 'account,type,favorable_when,budget,actual\n';
  assert.deepEqual(C.read('flux', head + 'Rebates,expense,higher,100,120\nSales,revenue,higher,100,120\n').errors,
    [{row: 2, col: 'type and favorable_when', msg: '“expense” and “higher” disagree.', fix: 'Keep one. Use type expense for an amount that reduces the result.'}]);
  assert.equal(C.read('flux', head + 'Returns,revenue,lower,100,120\n').errors.length, 1);
  assert.equal(C.read('flux', head + 'Sales,revenue,higher,100,120\nRent,expense,lower,10,10\n').errors.length, 0);
});

test('typed explanations are kept only while a line keeps its numbers', () => {
  const was = [{account: 'Materials', base: 100, actual: 150}, {account: 'Freight', base: 10, actual: 12}, {account: 'Gone', base: 1, actual: 2}];
  const now = [{account: 'Materials', base: 100, actual: 150}, {account: 'Freight', base: 10, actual: 15}, {account: 'Rent', base: 5, actual: 5, note: 'From the file'}];
  const k = C.keepNotes(new Map([['Materials', 'Price rise'], ['Freight', 'Fuel'], ['Gone', 'Closed'], ['Rent', '']]), was, now);
  assert.deepEqual([...k.notes], [['Materials', 'Price rise'], ['Rent', 'From the file']]);
  assert.equal(k.cleared, 2);
});

test('the roll-up is never named as a largest step', () => {
  const steps = [['A', 100], ['B', 90], ['C', 80], ...Array.from({length: 9}, (_, i) => [`Small ${i + 1}`, 30])].map(([label, amount]) => ({kind: 'step', label, amount}));
  const B = C.bridge(C.walk(0, steps, null), {topN: 3, higherIsFavorable: true});
  assert.equal(B.steps.find(s => s.key === 'other').amount, 270);
  assert.equal(C.topDrivers(B, C.formatter('$', 0, []), {}), 'A +$100, B +$90, C +$80');
});

test('type words match whole words, expense first, and direction words only as the whole cell', () => {
  const type = v => C.read('flux', `account,type,budget,actual\nX,${v},100,120\n`);
  for (const v of ['Operating expense', 'Cost of sales', 'COGS', 'lower', 'Down']) assert.equal(type(v).rows[0].type, 'expense', v);
  for (const v of ['Other income', 'Revenue', 'higher', 'UP']) assert.equal(type(v).rows[0].type, 'revenue', v);
  assert.match(type('Upkeep').errors[0].msg, /is not a type this bridge knows/);
});

test('inferred types leave out returns and discounts, and the warning names the accounts', () => {
  const rd = C.read('flux', 'account,budget,actual\nProduct sales,100,120\nSales returns,10,12\nSales discounts,5,6\nOpen orders,1,2\n');
  assert.deepEqual(rd.rows.map(r => r.type), ['revenue', 'expense', 'expense', 'expense']);
  assert.equal(rd.warnings[0].msg, 'No type was given for 4 lines, so revenue or expense was read from the account name: Product sales, Sales returns, Sales discounts, Open orders. Add a type column to set it yourself.');
});

test('a forecast column is the actual side beside a budget and the base side beside actuals', () => {
  const a = C.mapHeaders('flux', ['Account', 'Budget', 'Forecast']), b = C.mapHeaders('flux', ['Account', 'Fcst', 'Actual']);
  assert.deepEqual([a.idx.base, a.idx.actual, a.labels], [1, 2, {base: 'Budget', actual: 'Forecast'}]);
  assert.deepEqual([b.idx.base, b.idx.actual, b.labels], [1, 2, {base: 'Forecast', actual: 'Actual'}]);
});

test('a price that disagrees with the amount is flagged, and the amount wins', () => {
  const rd = C.read('pvm', 'item,plan_units,plan_price,plan_revenue,actual_units,actual_price\nA,10,5,60,10,5\nB,10,5,50,10,5\n');
  assert.deepEqual(rd.warnings, [{row: 2, col: 'plan_revenue', msg: '“A”: base units × price does not equal the base revenue, so the revenue was used.'}]);
  assert.equal(rd.rows[0].p0, 6);
});

test('a flat total says its movements offset each other', () => {
  const B = C.bridge(C.walk(1000, [{kind: 'step', label: 'A', amount: 100}, {kind: 'step', label: 'B', amount: -100}], null), {startLabel: 'Start', endLabel: 'End'});
  assert.equal(C.commentary(B, C.formatter('$', 0, []), {subject: 'End', baseNoun: 'start'})[0], 'End was $1,000, in line with start. The largest movements offset each other: A (+$100) and B (−$100).');
});

test('rate and usage: a line with amounts and no quantity moves the total by actual less base', () => {
  const rd = C.read('ru', 'item,base_qty,base_amount,actual_qty,actual_amount\nLabor,10,100,12,150\nFee,,40,,70\n');
  assert.equal(rd.errors.length, 0);
  const r = C.rateUsage(rd.rows);
  assert.equal(r.effects.find(e => e.key === 'noqty').amount, 30);
  near(r.residual, 0);
  near(r.change, 80);
});

test('account flux with revenue lines only bridges total revenue', () => {
  const f = C.flux(C.read('flux', 'account,type,budget,actual\nProduct,revenue,100,130\nService,revenue,50,40\n').rows), B = C.bridge(f, {});
  assert.deepEqual([f.basis, f.base, f.actual, f.change], ['revenue', 150, 170, 20]);
  assert.deepEqual(B.steps.map(s => [s.amount, s.fav]), [[30, true], [-10, false]]);
  assert.equal(B.higherIsFavorable, true);
});

test('gross margin is offered only when every line with units has a unit cost', () => {
  const head = 'item,plan_units,plan_price,actual_units,actual_price,plan_unit_cost,actual_unit_cost\n', can = t => C.canMargin(C.read('pvm', t).rows);
  assert.equal(can(head + 'A,10,5,12,5,3,3\n'), true);
  assert.equal(can(head + 'A,10,5,12,5,3,3\nB,0,,5,4,,2\n'), true); // a new item needs no base cost
  assert.equal(can(head + 'A,10,5,12,5,3,\n'), false);
  assert.equal(can('item,plan_units,plan_price,actual_units,actual_price\nA,10,5,12,5\n'), false);
});

test('walk: the plug starts above half a cent, and change is end less start', () => {
  const steps = [{kind: 'step', label: 'A', amount: 10}];
  assert.equal(C.walk(100, steps, 110.004).unexplained, 0);
  assert.equal(C.walk(100, steps, 110.004).steps.length, 1);
  near(C.walk(100, steps, 110.006).unexplained, 0.006);
  assert.equal(C.walk(100, steps, 110.006).steps[1].unexplained, true);
  assert.deepEqual([C.walk(100, steps, null).change, C.walk(100, steps, null).actual], [10, 110]);
  assert.deepEqual([C.walk(100, steps, 150).change, C.walk(100, steps, 150).computed], [50, 110]);
});

test('automatic units switch at ten thousand and ten million', () => {
  assert.deepEqual([9999, 10000, 9999999, 10000000].map(v => C.formatter('auto', 'auto', [v]).unit), ['$', 'K', 'K', 'M']);
});

test('eight steps are kept by default, and the roll-up sits before the unexplained step', () => {
  const steps = Array.from({length: 12}, (_, i) => ({kind: 'step', label: `S${i + 1}`, amount: (i + 1) * 10}));
  const B = C.bridge(C.walk(0, steps, 785), {});
  assert.deepEqual(B.steps.map(s => s.label), ['S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'Other (4 items)', 'Unexplained']);
  assert.deepEqual([B.steps[8].amount, B.steps[9].amount, B.steps[9].unexplained], [100, 5, true]);
  near(B.residual, 0);
});

test('a negative number in text form is exported as a number, and a formula is still guarded', () => {
  assert.equal(C.safeCell('-0.041667'), '-0.041667');
  assert.equal(C.safeCell('-0.04+1'), "'-0.04+1");
  assert.equal(C.toCSV([['Rate', '0.041667'], ['-cmd', 0.041667]]), "Rate,0.041667\n'-cmd,0.04");
});

test('a number too large for JavaScript, or negative twice, is refused', () => {
  for (const bad of ['1e999', '9'.repeat(310), '-5-', '-5%-']) assert.ok(Number.isNaN(C.parseNumber(bad)), bad.slice(0, 12));
  assert.equal(C.parseNumber('5-'), -5);
  assert.deepEqual(C.read('flux', 'account,type,budget,actual\nRent,expense,1e999,2\n').errors, [{row: 2, col: 'budget', msg: '“1e999” is not a number.', fix: 'Enter a number or clear the cell.'}]);
});

test('standing notices come first, and the message box folds the rest away without losing any', () => {
  const rd = C.read('flux', 'account,budget,actual\n' + Array.from({length: 7}, (_, i) => `Total ${i},1,2\n`).join('') + 'Product sales,100,120\n');
  assert.equal(rd.warnings.length, 8);
  assert.match(rd.warnings[0].msg, /^No type was given for 1 line/);
  const esc = new vm.Script(`(function () {${html.match(/^const esc = .*$/m)[0]}\nreturn esc;})`).runInThisContext()(), box = {live: '', writes: 0, setAttribute(k, v) { this.live = v; }};
  Object.defineProperty(box, 'innerHTML', {get() { return this.h; }, set(v) { this.h = v; this.writes++; }});
  const src = html.slice(html.indexOf('function paintMsgs('), html.indexOf('function render('));
  const paint = new vm.Script(`(function ($, esc) {let lastMsgs = '';${src}\nreturn paintMsgs;})`, {filename: 'index.html#paintMsgs'}).runInThisContext()(() => box, esc);
  paint({m: {}, rd});
  const [shown, folded] = box.innerHTML.split('<details>');   // six notes show; the rest sit in a fold the reader can open, so none is lost
  assert.ok(shown.includes('No type was given') && shown.includes('Total 4') && !shown.includes('Total 5'), 'six notes are listed');
  assert.ok(folded.includes('<summary>And 2 more notes.</summary>') && folded.includes('Total 5') && folded.includes('Total 6'), 'the other two are in the fold');
  rd.warnings.pop();
  paint({m: {}, rd});
  assert.ok(box.innerHTML.includes('And 1 more note.'));
  // The same text again is not rewritten (a screen reader would repeat it), and an error panel that speaks for itself mutes the box.
  const w = box.writes; paint({m: {}, rd});
  assert.equal(box.writes, w);
  assert.equal(box.live, 'polite');
  paint({m: {}, rd}, true);
  assert.equal(box.live, 'off');
});

test('account flux leaves out a computed line whatever its type, and keeps a typed account that only starts like one', () => {
  const typed = C.read('flux', 'account,type,budget,actual\nContribution to 401k,expense,10,12\nNet income tax,expense,5,6\nOperating loss reserve,expense,1,2\nNet income,revenue,100,120\n');
  assert.deepEqual([typed.rows.map(r => r.account), typed.warnings.length, typed.errors.length], [['Contribution to 401k', 'Net income tax', 'Operating loss reserve'], 1, 0]);
  // With no type to say otherwise, a name that starts like a computed line goes too, and the page names it.
  const bare = C.read('flux', 'account,budget,actual\nSales,100,120\nNet income,40,50\nNet income tax,5,6\n');
  assert.deepEqual(bare.rows.map(r => r.account), ['Sales']);
  assert.ok(bare.warnings.some(w => w.row === 3 && w.msg.startsWith('“Net income” looks like a total')) && bare.warnings.some(w => w.row === 4 && w.msg.startsWith('“Net income tax” looks like a total')));
  // An export with a type on every row: the computed lines go whether their type is known ("Income") or not ("Subtotal"), and the load is not refused.
  // Sales 1,000 to 1,100, COGS 400 to 450, Rent 100 flat: the result moves from 500 to 550. Kept, Gross Profit and Net Income would make it 1,600 to 1,750.
  for (const [t1, t2] of [['Subtotal', 'Calculated'], ['Income', 'Revenue']]) {
    const r = C.read('flux', `Account,Type,Budget,Actual\nSales,Revenue,1000,1100\nCOGS,Expense,400,450\nGross Profit,${t1},600,650\nRent,Expense,100,100\nNet Income,${t2},500,550\n`);
    assert.deepEqual([r.errors, r.rows.map(x => x.account)], [[], ['Sales', 'COGS', 'Rent']], t1);
    const B = C.bridge(C.flux(r.rows, {}), {});
    assert.deepEqual([B.start, B.end], [500, 550], t1);
  }
});

test('account flux leaves out a computed line that carries a decoration, and keeps a real account', () => {
  const out = ['Net income (loss)', 'Operating income / (loss)', 'Net income/loss', 'Net (loss) income', 'Gross margin %', 'Gross margin (%)', 'Gross profit margin', 'Net income before tax', 'Net profit after taxes', 'EBITDA (adjusted)', 'Adjusted EBITDA', 'EBITDA margin', 'Net income:', 'NET INCOME', '  Operating result  ',
    'Gross Profit $', 'Operating Income (EBIT)', 'Net Income - GAAP', 'Operating Income (USD)', 'EBIT (Operating Income)', 'Operating income before D&A', 'Net income attributable to common', 'Operating Income (Loss) Total', 'Net Income - Total', 'Gross Profit (GAAP)', 'EBITDA less capex', 'Contribution Margin - Total'];
  const keep = ['Contribution to 401k', 'Contribution income', 'Net sales', 'Contributions', 'Gross receipts', 'Operating lease expense'];
  const r = C.read('flux', 'account,budget,actual\nSales,100,120\n' + [...out, ...keep].map(n => `"${n}",10,12`).join('\n') + '\n');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows.map(x => x.account), ['Sales', ...keep]);
  assert.equal(r.warnings.filter(w => w.msg.includes('looks like a total')).length, out.length);
  // With a type of revenue or expense, a name that only starts like a computed line is a real account. A decorated computed line still goes.
  const typed = ['Net income tax', 'Operating loss reserve', 'Gross margin adjustments', 'Operating income taxes', 'Net loss carryforward expense'];
  const t = C.read('flux', 'account,type,budget,actual\nSales,revenue,100,120\n' + typed.map(n => `"${n}",expense,10,12`).join('\n') + '\n"Net income (loss)",revenue,90,108\n"Operating Income (EBIT)",income,90,108\n');
  assert.deepEqual([t.errors, t.rows.map(x => x.account)], [[], ['Sales', ...typed]]);
});

test('an explicit budget column takes the base slot whatever the column order', () => {
  const m = C.mapHeaders('flux', ['Account', 'Forecast', 'Budget', 'Actual']);
  assert.deepEqual([m.idx.base, m.idx.actual, m.labels, m.ignored], [2, 3, {base: 'Budget', actual: 'Actual'}, ['Forecast']]);
  const p = C.mapHeaders('flux', ['Account', 'Fcst', 'Actual', 'Prior year']);
  assert.deepEqual([p.idx.base, p.idx.actual, p.ignored], [3, 2, ['Fcst']]);
});

test('walk: a second start or end row is reported and the first one stands', () => {
  const rd = C.read('walk', 'label,amount,category\nOpen,100,start\nA,10,\nOpen again,999,start\nClose,110,end\nClose again,5,end\n');
  assert.deepEqual([rd.meta.start, rd.meta.end], [{label: 'Open', value: 100}, {label: 'Close', value: 110}]);
  assert.deepEqual(rd.warnings, [{row: 4, msg: '“Open again” is a second start row, so it was left out.'}, {row: 6, msg: '“Close again” is a second end row, so it was left out.'}]);
});

test('walk commentary counts the unexplained step, and states the roll-up only as a net when it outweighs every named driver', () => {
  const A = {kind: 'step', label: 'A', amount: 100}, Bs = {kind: 'step', label: 'B', amount: -50}, F = C.formatter('$', 0, []);
  const say = (steps, end, o) => C.commentary(C.bridge(C.walk(1000, steps, end), {startLabel: 'Start', endLabel: 'End', ...o}), F, {subject: 'End', baseNoun: 'start'})[0];
  // 1,000 + 100 - 50 = 1,050 against an entered 800: the plug of -250 is the largest driver.
  assert.equal(say([A, Bs], 800), 'End was $800, $200 (20.0%) below start of $1,000, a favorable variance. The main drivers were Unexplained (−$250) and B (−$50). A (+$100) partly offset that. $250 of the change is not explained by the listed drivers.');
  assert.equal(say([A], 1000), 'End was $1,000, in line with start. The largest movements offset each other: A (+$100) and Unexplained (−$100). $100 of the change is not explained by the listed drivers.');
  assert.equal(say([{kind: 'step', label: 'Tiny', amount: 0.001}], null), 'End was $1,000, in line with start.');
  // X -900 against twenty steps of 41 to 60 (sum 1,010): end 1,110. The top 8 keep X and 60 down to 54; the three named drivers sum to 177, less than 900.
  const small = [{kind: 'step', label: 'X', amount: -900}, ...Array.from({length: 20}, (_, i) => ({kind: 'step', label: `S${i + 1}`, amount: 41 + i}))];
  assert.equal(say(small, null), 'End was $1,110, $110 (11.0%) above start of $1,000, an unfavorable variance. The largest single drivers were S20 (+$60), S19 (+$59) and S18 (+$58). Other (13 items) nets to +$611. X (−$900) moved the other way.');
  // Start 1,000, D0 -500, D1 -400 and ten steps of +100: end 1,100. With two steps kept every rise sits in the roll-up, so its net is stated and the falls have something to refer to.
  const rolled = [{kind: 'step', label: 'D0', amount: -500}, {kind: 'step', label: 'D1', amount: -400}, ...Array.from({length: 10}, (_, i) => ({kind: 'step', label: `P${i}`, amount: 100}))];
  assert.equal(say(rolled, null, {topN: 2}), 'End was $1,100, $100 (10.0%) above start of $1,000, an unfavorable variance. Other (10 items) nets to +$1,000. D0 (−$500) and D1 (−$400) partly offset that.');
  // Thirteen steps, three kept: D7 +601 is the largest rise, but the ten rolled up net to +2,077, so D7 is not called the main driver.
  const mixed = [548, -343, 382, 257, -784, 516, 358, 601, -533, 88, 396, -665, 408].map((amount, i) => ({kind: 'step', label: `D${i}`, amount}));
  assert.equal(C.commentary(C.bridge(C.walk(1965, mixed, null), {startLabel: 'Start', endLabel: 'End', topN: 3}), F, {subject: 'End', baseNoun: 'start'})[0],
    'End was $3,194, $1,229 (62.5%) above start of $1,965, an unfavorable variance. The largest single driver was D7 (+$601). Other (10 items) nets to +$2,077. D4 (−$784) and D11 (−$665) moved the other way.');
  // Big 500 and eleven steps of 35: with three steps kept, nine roll up to 315 and must not be named.
  const many = [{kind: 'step', label: 'Big', amount: 500}, ...Array.from({length: 11}, (_, i) => ({kind: 'step', label: `S${i + 1}`, amount: 35}))];
  assert.equal(say(many, null, {topN: 3}), 'End was $1,885, $885 (88.5%) above start of $1,000, an unfavorable variance. The main drivers were Big (+$500), S1 (+$35) and S2 (+$35).');
});

test('the check line states cost variance in the earned value convention', () => {
  const B = C.bridge(C.rateUsage(C.read('ru', 'item,earned_hours,budgeted_rate,actual_hours,actual_rate\nA,170,100,153,100\n').rows, {evm: true}), {});
  assert.deepEqual([B.start, B.end, B.evm], [17000, 15300, true]);
  assert.equal(C.check(B, C.formatter('$', 0, [])).text, 'Drivers sum to the cost variance. +$1,700 total, residual $0.00. Checked on unrounded amounts; rounded figures can differ in the last digit.');
});

test('a note is cleared when a line changes type, or when any line sharing its name changes', () => {
  const notes = new Map([['Rent', 'Lease step'], ['Fees', 'Audit'], ['Same', 'Kept']]);
  const was = [{account: 'Rent', type: 'expense', base: 5, actual: 6}, {account: 'Fees', type: 'expense', base: 1, actual: 2}, {account: 'Fees', type: 'expense', base: 3, actual: 4}, {account: 'Same', type: 'expense', base: 7, actual: 8}];
  const now = [{account: 'Rent', type: 'revenue', base: 5, actual: 6}, {account: 'Fees', type: 'expense', base: 1, actual: 9}, {account: 'Fees', type: 'expense', base: 3, actual: 4}, {account: 'Same', type: 'expense', base: 7, actual: 8}];
  const k = C.keepNotes(notes, was, now);
  assert.deepEqual([[...k.notes], k.cleared], [[['Same', 'Kept']], 2]);
});

// Sum rows. A row ties when every figure it states equals the sum of the members (rows whose names hold no total word) in a window: back to the
// start or to an earlier total, forward to the end or to a later total, or every other row; within half a rounding unit per summed row, or 0.1%.
const out = (name, where, diff = '') => `“${name}” equals ${where}, so it was left out as a total.${diff} Rename it if it is a driver.`;
const kept = (name, where, diff = '') => `“${name}” equals ${where} and is counted as a driver.${diff} If it is a total, remove it.`;
const word = (name, w = 'total', as = 'a driver') => `“${name}” holds the word ${w} and is counted as ${as}. If it is a total, remove it.`;
const step = (name, where) => `“${name}” equals ${where} and is counted as a step. If it is a total, remove it.`;
const ends = B => [B.start, B.end];
const pvmB = rd => ends(C.bridge(C.pvm(rd.rows), {}));

test('sum rows: a strong word leaves a tying row out; a weak word or an ordinary name is kept and named', () => {
  // Price columns: A 100 at 10 = 1,000 to 120 at 11 = 1,320. B 50 at 40 = 2,000 to 40 at 38 = 1,520. The sum row's prices 20 and 17.75 are
  // averages, so its revenue is worked out, not stated, and only units are compared: 150 = 100 + 50 and 160 = 120 + 40. Two figures.
  const priced = 'item,base_units,base_price,actual_units,actual_price\nA,100,10,120,11\nB,50,40,40,38\n';
  for (const name of ['Total', 'Grand Total', 'Company total', 'Total company', 'TOTAL REVENUE', 'Program total', 'Sum', 'SUMS']) {
    const rd = C.read('pvm', priced + `${name},150,20,160,17.75\n`);
    assert.deepEqual([rd.errors, rd.rows.map(r => r.item), rd.warnings], [[], ['A', 'B'], [{row: 4, msg: out(name, 'the sum of rows 2 to 3')}]], name);
    assert.deepEqual(pvmB(rd), [3000, 2840], name);
  }
  // A weak word or an ordinary name: kept and named, however many figures tie. Counted, the bridge doubles: 150 × 20 = 3,000 more base and
  // 160 × 17.75 = 2,840 more actual. In coarse figures a real line such as Company cars can equal two others exactly, so the page does not drop it.
  for (const name of ['All products', 'Group A', 'Widgets']) {
    const rd = C.read('pvm', priced + `${name},150,20,160,17.75\n`);
    assert.deepEqual([rd.rows.length, rd.warnings], [3, [{row: 4, msg: kept(name, 'the sum of rows 2 to 3')}]], name);
    assert.deepEqual(pvmB(rd), [6000, 5680], name);
  }
  // Revenue columns state four figures: 150 and 3,000 to 160 and 2,840. Still kept and named.
  const stated = 'item,base_units,base_revenue,actual_units,actual_revenue\nA,100,1000,120,1320\nB,50,2000,40,1520\n';
  for (const name of ['All products', 'Sums of A and B', 'Widgets']) assert.deepEqual(C.read('pvm', stated + `${name},150,3000,160,2840\n`).warnings, [{row: 4, msg: kept(name, 'the sum of rows 2 to 3')}], name);
  // A total in the middle sums every other row: A + B + C + D. C 10, 50 to 10, 60. D 30, 150 to 20, 100. So 190, 3,200 to 190, 3,000.
  const mid = C.read('pvm', stated + 'Company total,190,3200,190,3000\nC,10,50,10,60\nD,30,150,20,100\n');
  assert.deepEqual([mid.rows.length, mid.warnings], [4, [{row: 4, msg: out('Company total', 'the sum of the other 4 rows')}]]);
  // A row that repeats the row above may be a total over one row: named, and counted.
  for (const name of ['A again', 'All A']) assert.deepEqual(C.read('pvm', priced.split('B,')[0] + `${name},100,10,120,11\n`).warnings, [{row: 3, msg: kept(name, 'row 2')}], name);
});

test('sum rows: prices are not compared, so a total with an average price is found by its units', () => {
  // Bolt 1,000 at 0.25 = 250 to 1,200 at 0.27 = 324. Nut 5,000 at 0.10 = 500 to 5,600 at 0.11 = 616. Washer 3,000 at 0.05 = 150 to 2,900 at 0.06 = 174.
  // Total units 9,000 and 9,700. Revenue 900 and 1,114, so the average prices are 0.10 and 0.1148..., shown as 0.11: 9,700 × 0.11 = 1,067, 4% short.
  const rd = C.read('pvm', 'item,base_units,base_price,actual_units,actual_price\nBolt,1000,0.25,1200,0.27\nNut,5000,0.10,5600,0.11\nWasher,3000,0.05,2900,0.06\nCompany total,9000,0.10,9700,0.11\n');
  assert.deepEqual([rd.rows.length, rd.warnings], [3, [{row: 5, msg: out('Company total', 'the sum of rows 2 to 4')}]]);
  const B = pvmB(rd); near(B[0], 900, 'base'); near(B[1], 1114, 'actual');
  // A weak word ties on units the same way, and is kept and named.
  const weak = 'item,base_units,base_price,actual_units,actual_price\nBolt,1000,0.25,1200,0.27\nNut,5000,0.10,5600,0.11\nWasher,3000,0.05,2900,0.06\nAll products,9000,0.11,9700,0.11\n';
  assert.deepEqual(C.read('pvm', weak).warnings, [{row: 5, msg: kept('All products', 'the sum of rows 2 to 4')}]);
});

test('sum rows: a row that says total and does not tie is still named', () => {
  // Rent 120,000 + Insurance 51,000 = 171,000, and 120,000 + 52,000 = 172,000. Admin total says 171,400 and 172,300: 400 and 300 off. The base
  // column is in hundreds (171,400), so two rows allow 2 × 50 = 100, and 0.1% of 171,000 is 171. Both are under 400: no tie, and a note.
  // Production total = 400,000 + 30,000 and 460,000 + 35,000; People total = 45,000 + 12,000 and 62,000 + 9,000: each sums back to the total before it.
  const rd = C.read('flux', 'account,type,base,actual\nRent,expense,120000,120000\nInsurance,expense,51000,52000\nAdmin total,expense,171400,172300\n' +
    'Materials,expense,400000,460000\nFreight,expense,30000,35000\nProduction total,expense,430000,495000\nTravel,expense,45000,62000\nTraining,expense,12000,9000\nPeople total,expense,57000,71000\n');
  assert.deepEqual(rd.warnings, [{row: 4, msg: word('Admin total')}, {row: 7, msg: out('Production total', 'the sum of rows 5 to 6')}, {row: 10, msg: out('People total', 'the sum of rows 8 to 9')}]);
  // Counted: 120,000 + 51,000 + 171,400 + 400,000 + 30,000 + 45,000 + 12,000 = 829,400, and 120,000 + 52,000 + 172,300 + 460,000 + 35,000 + 62,000 + 9,000 = 910,300.
  assert.deepEqual(ends(C.bridge(C.flux(rd.rows), {})), [829400, 910300]);
  // Units tie (150 and 160) but revenue does not (9,999 against 2,840): no tie, and a note.
  assert.deepEqual(C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nA,100,1000,120,1320\nB,50,2000,40,1520\nCompany total,150,3000,160,9999\n').warnings, [{row: 4, msg: word('Company total')}]);
  // Section totals over rows that are not next to each other: East 100 + 300 = 400 and 110 + 330 = 440, West 200 + 400 and 190 + 420. No window holds them.
  const apart = C.read('flux', 'account,type,base,actual\nEast 1,expense,100,110\nWest 1,expense,200,190\nEast 2,expense,300,330\nWest 2,expense,400,420\nEast total,expense,400,440\nWest total,expense,600,610\n');
  assert.deepEqual([apart.rows.length, apart.warnings], [6, [{row: 6, msg: word('East total')}, {row: 7, msg: word('West total')}]]);
  // In a walk too: 60 + 40 = 100, not 98. The amounts are in ones, so two rows allow 2 × 0.5 = 1. A name that is only "Sum" says sum.
  const walk98 = name => C.read('walk', `label,amount,category\nStart,1000,start\nLabor hours,60,\nLabor rate,40,\n${name},98,\nEnd,1198,end\n`).warnings;
  assert.deepEqual(walk98('Labor total'), [{row: 5, msg: word('Labor total', 'total', 'a step')}]);
  assert.deepEqual(walk98('Sum'), [{row: 5, msg: word('Sum', 'sum', 'a step')}]);
  // "Sum" that ties is a total in a walk and in flux: 60 + 40 = 100, and 10 + 20 = 30 and 15 + 25 = 40.
  assert.deepEqual(C.read('walk', 'label,amount,category\nStart,1000,start\nLabor hours,60,\nLabor rate,40,\nSum,100,\nEnd,1100,end\n').warnings, [{row: 5, msg: out('Sum', 'the sum of rows 3 to 4')}]);
  assert.deepEqual(C.read('flux', 'account,type,base,actual\nA,expense,10,15\nB,expense,20,25\nSum,expense,30,40\n').warnings, [{row: 4, msg: out('Sum', 'the sum of rows 2 to 3')}]);
});

test('sum rows: one missed or chance tie does not hide the next total', () => {
  // Utilities 15,000 = Rent 10,000 + Insurance 5,000 by chance: named, but it does not end the section. Admin total sums back to the start:
  // base 10,000 + 5,000 + 15,000 + 4,000 = 34,000; actual 10,000 + 5,000 + 15,000 + 6,000 = 36,000.
  // Production total = Materials + Freight: 400,000 + 30,000 = 430,000 and 460,000 + 35,000 = 495,000.
  const rd = C.read('flux', 'account,type,base,actual\nRent,expense,10000,10000\nInsurance,expense,5000,5000\nUtilities,expense,15000,15000\nTravel,expense,4000,6000\n' +
    'Admin total,expense,34000,36000\nMaterials,expense,400000,460000\nFreight,expense,30000,35000\nProduction total,expense,430000,495000\n');
  assert.deepEqual(rd.rows.map(r => r.account), ['Rent', 'Insurance', 'Utilities', 'Travel', 'Materials', 'Freight']);
  assert.deepEqual(rd.warnings, [{row: 4, msg: kept('Utilities', 'the sum of rows 2 to 3')}, {row: 6, msg: out('Admin total', 'the sum of rows 2 to 5')}, {row: 9, msg: out('Production total', 'the sum of rows 7 to 8')}]);
  // Walk: Valve 77,242 is within 0.1% of -3,608 + 80,888 = 77,280, a chance tie with no note. Labor total 157,300 = -3,608 + 80,888 + 77,242 + 2,778 still goes.
  const w = C.read('walk', 'label,amount,category\nStart,1000000,start\nLabor growth,-3608,\nRate increase,80888,\nValve subcontract,77242,\nThermal test,2778,\nLabor total,157300,\nEnd,1157300,end\n');
  assert.deepEqual([w.rows.length, w.warnings], [4, [{row: 7, msg: out('Labor total', 'the sum of rows 3 to 6')}]]);
  assert.equal(C.walk(w.meta.start.value, w.rows, w.meta.end.value).unexplained, 0);
  // A walk subtotal row ends a section: B total 50 = 30 + 20. Start 1,000 + 100 + 50 + 30 + 20 = 1,200, the end.
  const e = C.read('walk', 'label,amount,category\nStart,1000,start\nA1,100,\nA2,50,\nAfter A,,subtotal\nB1,30,\nB2,20,\nB total,50,\nEnd,1200,end\n');
  assert.deepEqual([e.rows.length, e.warnings], [5, [{row: 8, msg: out('B total', 'the sum of rows 6 to 7')}]]);
  assert.equal(C.walk(e.meta.start.value, e.rows, e.meta.end.value).unexplained, 0);
});

test('sum rows: a one-row group goes when its name ends with total', () => {
  // East total = Rotor + Valve: 150, 3,000 to 160, 2,840. North total = Pump alone: 20, 100 to 25, 130. West total = Seal + Filter: 380, 1,540 to 370, 1,633.
  const rd = C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nRotor,100,1000,120,1320\nValve,50,2000,40,1520\nEast total,150,3000,160,2840\n' +
    'Pump,20,100,25,130\nNorth total,20,100,25,130\nSeal,300,900,280,868\nFilter,80,640,90,765\nWest total,380,1540,370,1633\n');
  assert.deepEqual(rd.rows.map(r => r.item), ['Rotor', 'Valve', 'Pump', 'Seal', 'Filter']);
  assert.deepEqual(rd.warnings, [{row: 4, msg: out('East total', 'the sum of rows 2 to 3')}, {row: 6, msg: out('North total', 'row 5')}, {row: 9, msg: out('West total', 'the sum of rows 7 to 8')}]);
  // Base 1,000 + 2,000 + 100 + 900 + 640 = 4,640; actual 1,320 + 1,520 + 130 + 868 + 765 = 4,603.
  assert.deepEqual(pvmB(rd), [4640, 4603]);
  // The word is not at the end: kept and named.
  assert.deepEqual(C.read('flux', 'account,type,base,actual\nRent,expense,100,120\nRent total adjustment,expense,100,120\n').warnings, [{row: 3, msg: kept('Rent total adjustment', 'row 2')}]);
});

test('sum rows: nested totals tie at every level, above or below their rows', () => {
  // A total = 100 + 200 = 300 and 110 + 190 = 300. East total = A1 + A2 + A3 = 350 and 360. West total = 400 + 500 = 900 and 420 + 480 = 900.
  // Grand total = 350 + 900 = 1,250 and 360 + 900 = 1,260, the totals between not counted.
  const rd = C.read('flux', 'account,type,base,actual\nA1,expense,100,110\nA2,expense,200,190\nA total,expense,300,300\nA3,expense,50,60\nEast total,expense,350,360\n' +
    'Z1,expense,400,420\nZ2,expense,500,480\nWest total,expense,900,900\nGrand total,expense,1250,1260\n');
  assert.deepEqual(rd.rows.map(r => r.account), ['A1', 'A2', 'A3', 'Z1', 'Z2']);
  assert.deepEqual(rd.warnings, [{row: 4, msg: out('A total', 'the sum of rows 2 to 3')}, {row: 6, msg: out('East total', 'the sum of rows 2 to 5 except row 4')},
    {row: 9, msg: out('West total', 'the sum of rows 7 to 8')}, {row: 10, msg: out('Grand total', 'the sum of rows 2 to 8 except rows 4 and 6')}]);
  assert.deepEqual(ends(C.bridge(C.flux(rd.rows), {})), [1250, 1260]);
  // A grand total on top sums forward; each section total sums back to the total above it. Units and revenue as in the first test, C and D as in the middle case.
  const top = C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nCompany total,190,3200,190,3000\nA,100,1000,120,1320\nB,50,2000,40,1520\nEast total,150,3000,160,2840\n' +
    'C,10,50,10,60\nD,30,150,20,100\nWest total,40,200,30,160\n');
  assert.deepEqual(top.warnings, [{row: 2, msg: out('Company total', 'the sum of rows 3 to 7 except row 5')}, {row: 5, msg: out('East total', 'the sum of rows 3 to 4')}, {row: 8, msg: out('West total', 'the sum of rows 6 to 7')}]);
  assert.deepEqual(pvmB(top), [3200, 3000]);
  // Ordinary-named subtotals are kept and named; a grand total over them still sums back to the start without them.
  const plain = C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nA,100,1000,120,1320\nB,50,2000,40,1520\nEast,150,3000,160,2840\n' +
    'C,10,50,10,60\nD,30,150,20,100\nWest,40,200,30,160\nCompany,190,3200,190,3000\n');
  assert.deepEqual(plain.warnings, [{row: 4, msg: kept('East', 'the sum of rows 2 to 3')}, {row: 7, msg: kept('West', 'the sum of rows 5 to 6')}, {row: 8, msg: kept('Company', 'the sum of rows 2 to 6 except row 4')}]);
  // Counted: 1,000 + 2,000 + 3,000 + 50 + 150 + 200 + 3,200 = 9,600 and 1,320 + 1,520 + 2,840 + 60 + 100 + 160 + 3,000 = 9,000.
  assert.deepEqual(pvmB(plain), [9600, 9000]);
});

test('sum rows: a rounded file ties within half a unit per summed row, and the note states the difference', () => {
  // Figures in whole thousands. 12,000 + 25,000 + 31,000 = 68,000 and 15,000 + 24,000 + 30,000 = 69,000. Three rows allow 3 × 500 = 1,500;
  // 0.1% of 68,000 is only 68. A total of 69,000 and 70,000 is 1,000 off on each side: a tie.
  const head = 'account,type,budget,actual\nA,expense,12000,15000\nB,expense,25000,24000\nC,expense,31000,30000\n';
  const rd = C.read('flux', head + 'Opex total,expense,69000,70000\n');
  assert.deepEqual([rd.rows.length, rd.warnings], [3, [{row: 5, msg: out('Opex total', 'the sum of rows 2 to 4', ' The difference is 1,000 in budget and 1,000 in actual.')}]]);
  assert.deepEqual(ends(C.bridge(C.flux(rd.rows), {})), [68000, 69000]);
  // 2,000 off is more than 1,500: no tie, and the word is named.
  assert.deepEqual(C.read('flux', head + 'Opex total,expense,70000,71000\n').warnings, [{row: 5, msg: word('Opex total')}]);
  // The unit is at most 1,000: 600,000 + 400,000 = 1,000,000, and 1,100,000 is 100,000 off, more than 2 × 500 and 0.1%. No tie.
  // "Program total" is counted and named. "Total" starts with Total, so it is left out by its name, as on the public page, and the note shows the gap.
  const big = 'account,type,budget,actual\nA,expense,600000,600000\nB,expense,400000,400000\n';
  const prog = C.read('flux', big + 'Program total,expense,1100000,1100000\n');
  assert.deepEqual([prog.rows.length, prog.warnings], [3, [{row: 4, msg: word('Program total')}]]);
  assert.deepEqual(C.read('flux', big + 'Total,expense,1100000,1100000\n').warnings, [{row: 4, msg: '“Total” looks like a total, so it was left out. It is 1,100,000 in budget and 1,100,000 in actual; the sum of rows 2 to 3 is 1,000,000 in budget and 1,000,000 in actual. Rename it if it is a driver.'}]);
  // A walk has one figure: 60 + 40 = 100 against 120.
  assert.deepEqual(C.read('walk', 'label,amount\nPrice,60\nVolume,40\nTotal change,120\n').warnings, [{row: 4, msg: '“Total change” looks like a total, so it was left out. It is 120; the sum of rows 2 to 3 is 100. Rename it if it is a driver.'}]);
  // Cents: 10.10 + 20.20 = 30.30 and 5.05 + 6.06 = 11.11; a total of 30.31 and 11.10 is within 2 × 0.005 = 0.01.
  const cents = C.read('flux', 'account,type,budget,actual\nA,expense,10.10,5.05\nB,expense,20.20,6.06\nTotal,expense,30.31,11.10\n');
  assert.deepEqual(cents.warnings, [{row: 4, msg: out('Total', 'the sum of rows 2 to 3', ' The difference is 0.01 in budget and −0.01 in actual.')}]);
});

test('sum rows: negative amounts, rows of zeros, and names that only look like totals', () => {
  // -50 + 30 = -20 and -40 + 10 = -30. Revenue only, so the bridge runs -20 to -30.
  const neg = C.read('flux', 'account,type,budget,actual\nRefunds,revenue,-50,-40\nSales,revenue,30,10\nLines total,revenue,-20,-30\n');
  assert.deepEqual([neg.rows.map(r => r.account), neg.warnings], [['Refunds', 'Sales'], [{row: 4, msg: out('Lines total', 'the sum of rows 2 to 3')}]]);
  assert.deepEqual(ends(C.bridge(C.flux(neg.rows), {})), [-20, -30]);
  // A row of zeros equals 50 - 50 and 20 - 20 but adds nothing: no note. It does not count toward the two rows a sum needs either.
  assert.deepEqual(C.read('flux', 'account,type,budget,actual\nA,expense,50,20\nB,expense,-50,-20\nNothing,expense,0,0\n').warnings, []);
  assert.deepEqual(C.read('flux', 'account,type,budget,actual\nRent,expense,100,120\nNothing,expense,0,0\nGroup rent,expense,100,120\n').warnings, []);
  // Real accounts with weak words: 10,000 + 5,000 = 15,000 by chance. On two figures each stays a driver and is named. Travel 4,200 puts the
  // base column in hundreds, so Rent is not a chance total of the rows after it.
  for (const name of ['Group A', 'Company cars', 'Lump sum bonus', 'Consolidated Edison', 'Sum insured', 'All other']) {
    const f = C.read('flux', `account,type,base,actual\nRent,expense,10000,10000\nInsurance,expense,5000,5000\n${name},expense,15000,15000\nTravel,expense,4200,6300\n`);
    assert.deepEqual([f.rows.length, f.warnings], [4, [{row: 4, msg: kept(name, 'the sum of rows 2 to 3')}]], name);
    // Walk: 60,000 + 40,000 = 100,000. Kept, so 1,000,000 + 200,000 = 1,200,000 ties with the end. A weak word is named; "All other" is an ordinary step, with no note.
    const w = C.read('walk', `label,amount,category\nStart,1000000,start\nLabor,60000,\nMaterial,40000,\n${name},100000,\nEnd,1200000,end\n`);
    assert.deepEqual([w.rows.length, w.warnings], [3, name === 'All other' ? [] : [{row: 5, msg: step(name, 'the sum of rows 3 to 4')}]], name);
    assert.equal(C.walk(w.meta.start.value, w.rows, w.meta.end.value).unexplained, 0, name);
  }
});

test('sum rows: a row that repeats the row above is named, so the totals over it can tie', () => {
  // Widget A 100, 1,000 to 120, 1,320 and Widget B 50, 2,000 to 40, 1,520 make East. West repeats Gadget: 20, 500 to 25, 650. All products is
  // A + B + Gadget = 170, 3,500 to 185, 3,490, the sum of rows 2 to 5 without East. All three are named, so none is counted in silence.
  const h = 'item,base_units,base_revenue,actual_units,actual_revenue\nWidget A,100,1000,120,1320\nWidget B,50,2000,40,1520\nEast,150,3000,160,2840\nGadget,20,500,25,650\nWest,20,500,25,650\nAll products,170,3500,185,3490\n';
  const rd = C.read('pvm', h);
  assert.deepEqual(rd.warnings, [{row: 4, msg: kept('East', 'the sum of rows 2 to 3')}, {row: 6, msg: kept('West', 'row 5')}, {row: 7, msg: kept('All products', 'the sum of rows 2 to 5 except row 4')}]);
  // Removing the three named rows, as the notes say, gives the true bridge in one round: 1,000 + 2,000 + 500 = 3,500 to 1,320 + 1,520 + 650 = 3,490.
  const fixed = C.read('pvm', h.split('\n').filter((l, k) => ![4, 6, 7].includes(k + 1)).join('\n'));
  assert.deepEqual([fixed.warnings, pvmB(fixed)], [[], [3500, 3490]]);
  // Flux: Admin = Rent + Travel = 165,000 and 182,000; Production repeats Materials; Company = Rent + Travel + Materials = 565,000 and 642,000.
  const f = C.read('flux', 'account,type,base,actual\nRent,expense,120000,120000\nTravel,expense,45000,62000\nAdmin,expense,165000,182000\nMaterials,expense,400000,460000\nProduction,expense,400000,460000\nCompany,expense,565000,642000\n');
  assert.deepEqual(f.warnings, [{row: 4, msg: kept('Admin', 'the sum of rows 2 to 3')}, {row: 6, msg: kept('Production', 'row 5')}, {row: 7, msg: kept('Company', 'the sum of rows 2 to 5 except row 4')}]);
  // A walk: a step with an ordinary name is not checked, so a total above it is compared with it. Overall West repeats Filter, 500.
  // Counted, the steps are 500 + 500 + 200 = 1,200 against the 700 from 1,000 to 1,700. Removed, they tie.
  const walk = 'label,amount,category\nStart,1000,start\nOverall West,500,\nFilter,500,\nRent,200,\nEnd,1700,end\n';
  assert.deepEqual(C.read('walk', walk).warnings, [{row: 3, msg: step('Overall West', 'row 4')}]);
  const fixed2 = C.read('walk', walk.replace('Overall West,500,\n', ''));
  assert.deepEqual([fixed2.warnings, fixed2.rows.reduce((s, r) => s + r.amount, 0)], [[], 700]);
});

test('sum rows: a weak word never leaves a row out, so a small real line in a coarse file still counts', () => {
  // Units in tens and revenue in thousands. Fuel 10 + Tolls 10 = 20 units and 1,000 + 1,000 = 2,000; Company cars says 10 and 1,000. Half a
  // unit per summed row allows 10 units and 1,000, so Company cars ties rows 3 to 4 by chance. It is named and counted: 7,000 to 8,000.
  const rd = C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nCompany cars,10,1000,10,1000\nFuel,10,1000,10,1000\nTolls,10,1000,10,1000\nParking,20,4000,30,5000\n');
  assert.equal(rd.rows.length, 4);
  assert.deepEqual(pvmB(rd), [7000, 8000]);
  assert.deepEqual(rd.warnings.map(w => w.row), [2, 3, 4]);
  assert.match(rd.warnings[0].msg, /^“Company cars” equals the sum of rows 3 to 4 and is counted as a driver./);
});

test('sum rows: a counted row that may be a total is flagged beside the result, not only under the data box', () => {
  const head = 'item,base_units,base_revenue,actual_units,actual_revenue\nRotor,100,1000,120,1320\nCompany cars,50,2000,40,1520\nPump,20,100,25,130\n';
  const rd = C.read('pvm', head + 'All products,170,3100,185,2970\n');
  assert.deepEqual(pvmB(rd), [6200, 5940]); // kept, so the bridge is doubled: the page must say so where the result is read
  assert.equal(rd.counted, 'Row 5 is counted as a driver, though it may be a total. If it is, remove it. The notes under the data box say why.');
  assert.equal(C.read('pvm', head).counted, undefined);
  const many = C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nCompany cars,10,1000,10,1000\nFuel,10,1000,10,1000\nTolls,10,1000,10,1000\nParking,20,4000,30,5000\n');
  assert.match(many.counted, /^Rows 2 to 4 are counted as drivers, though each may be a total\. If one is, remove it\./);
  assert.ok(html.includes('${v.rd && v.rd.counted ? `<div class="check">'), 'the line is drawn right after the check line');
});

test('sum rows: the one row that equals the sum of all the others can be left out on request, and put back', () => {
  // Rotor + Company cars + Pump = 170, 3,100 to 185, 2,970, which All products states. Counted, the bridge doubles to 6,200 to 5,940.
  const t = 'item,base_units,base_revenue,actual_units,actual_revenue\nRotor,100,1000,120,1320\nCompany cars,50,2000,40,1520\nPump,20,100,25,130\nAll products,170,3100,185,2970\n';
  const kept = C.read('pvm', t), left = C.read('pvm', t, true);
  assert.deepEqual([kept.total, kept.left, pvmB(kept)], [5, undefined, [6200, 5940]]);
  assert.deepEqual([left.total, left.left, left.counted, left.rows.map(r => r.item), pvmB(left)], [5, true, undefined, ['Rotor', 'Company cars', 'Pump'], [3100, 2970]]);
  assert.deepEqual(left.warnings, [{row: 5, msg: '“All products” equals the sum of the other 3 rows, so it was left out, as you chose. Put it back under the chart.'}]);
  // The check line and the commentary are built from the rebuilt bridge: 3,100 less 2,970 is 130.
  const B = C.bridge(C.pvm(left.rows), {}), F = C.formatter('auto', 'auto', [B.start, B.end]);
  assert.match(C.check(B, F).text, /−\$130 total/);
  assert.match(C.commentary(B, F, {subject: 'Revenue', baseNoun: 'plan'})[0], /^Revenue was \$2,970, \$130 \(4\.2%\) below plan of \$3,100/);
  // Rate usage, account flux and a walk: each offers its grand total, and leaving it out gives the true bridge.
  const ru = C.read('ru', 'item,base_qty,base_amount,actual_qty,actual_amount\nX,100,2000,110,2420\nY,50,1500,40,1300\nZ,10,500,12,600\nAll labor,160,4000,162,4320\n', true);
  assert.deepEqual([ru.total, ru.left, ru.rows.length], [5, true, 3]);
  const fx = C.read('flux', 'account,type,base,actual\nRent,expense,120000,120000\nTravel,expense,45000,62000\nMaterials,expense,400000,460000\nCompany,expense,565000,642000\n', true);
  assert.deepEqual([fx.total, fx.left, ends(C.bridge(C.flux(fx.rows), {}))], [5, true, [565000, 642000]]);
  const wt = 'label,amount,category\nStart,1000,start\nLabor,600,\nMaterial,400,\nOverall,1000,\nEnd,2000,end\n', wk = C.read('walk', wt), wl = C.read('walk', wt, true);
  assert.deepEqual([wk.total, C.walk(1000, wk.rows, 2000).unexplained, wl.left, C.walk(1000, wl.rows, 2000).unexplained], [5, -1000, true, 0]);
});

test('sum rows: with several flagged rows, only a row that ties all the others is offered, so a chance tie is never left out', () => {
  // Company cars, Fuel and Tolls each equal the sum of two others by chance; none equals all the others, so nothing is offered.
  const lines = 'item,base_units,base_revenue,actual_units,actual_revenue\nCompany cars,10,1000,10,1000\nFuel,10,1000,10,1000\nTolls,10,1000,10,1000\nParking,20,4000,30,5000\n';
  assert.equal(C.read('pvm', lines).total, undefined);
  // Add their grand total, 50, 7,000 to 60, 8,000: only row 6 is offered. Left out, the chance ties stay counted and named, as before.
  const g = C.read('pvm', lines + 'All vehicles,50,7000,60,8000\n'), gl = C.read('pvm', lines + 'All vehicles,50,7000,60,8000\n', true);
  assert.equal(g.total, 6);
  assert.match(g.counted, /^Rows 2 to 4 and 6 are counted as drivers/);
  assert.deepEqual([gl.rows.length, pvmB(gl), gl.counted], [4, [7000, 8000], 'Rows 2 to 4 are counted as drivers, though each may be a total. If one is, remove it. The notes under the data box say why.']);
  // Subtotals and a grand total: the grand total does not equal all the others while the subtotals are counted, so nothing is offered.
  assert.equal(C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nWidget A,100,1000,120,1320\nWidget B,50,2000,40,1520\nEast,150,3000,160,2840\nGadget,20,500,25,650\nWest,20,500,25,650\nAll products,170,3500,185,3490\n').total, undefined);
  // A walk step with no total word is never offered, even when it equals all the other steps: Big 600 = 100 + 200 + 300. Group A ties
  // rows 3 to 4 and is named, but does not equal all the others.
  const walk = C.read('walk', 'label,amount,category\nStart,1000,start\nLabor,100,\nMaterial,200,\nGroup A,300,\nBig,600,\n');
  assert.deepEqual([walk.total, walk.counted], [undefined, 'Row 5 is counted as a step, though it may be a total. If it is, remove it. The notes under the data box say why.']);
  // Two rows that each equal all the others (100 = 100 − 100 + 100) offer nothing: leaving out one would not settle which.
  assert.equal(C.read('flux', 'account,type,base,actual\nA,expense,100,100\nB,expense,-100,-100\nC,expense,100,100\nD,expense,100,100\n').total, undefined);
  for (const m of ['pvm', 'ru', 'flux', 'walk']) for (const s of [C.SAMPLES[m], C.TEMPLATES[m]]) assert.equal(C.read(m, s, true).total, undefined, m);
});

test('sum rows: the counted line names at most eight rows, then how many more', () => {
  let t = 'account,type,base,actual\n'; // 2,000 lines of 1,000 to 9,000, each moving by up to 2,000: hundreds tie by chance
  for (let i = 0, s = 1; i < 2000; i++) { s = s * 16807 % 2147483647; const b = (1 + s % 9) * 1000; s = s * 16807 % 2147483647; t += `A${i},expense,${b},${b + (s % 5 - 2) * 1000}\n`; }
  const rd = C.read('flux', t), listed = rd.counted.match(/^Rows (.*) and (\d,\d{3}|\d{1,3}) more are counted/); // past 999 the count has a thousands separator
  assert.ok(listed, rd.counted.slice(0, 120));
  assert.equal(listed[1].split(/, /).flatMap(p => { const [a, b] = p.split(' to ').map(Number); return b ? Array.from({length: b - a + 1}, (_, i) => a + i) : [a]; }).length, 8);
  assert.ok(rd.counted.length < 240, `${rd.counted.length} characters`);
  // Eight sections, each Region = A + B by its figures and named: eight rows are listed with no "more"; a ninth adds "and 1 more".
  let r = 'account,type,base,actual\n';
  for (let i = 0; i < 9; i++) { const a = 1000 + i * 7, b = 2000 + i * 3; r += `A${i},expense,${a},${a + 5}\nB${i},expense,${b},${b + 9}\nRegion ${i},expense,${a + b},${a + b + 14}\n`; }
  const eight = r.split('\n').slice(0, 25).join('\n') + '\n';
  assert.equal(C.read('flux', eight).counted, 'Rows 4, 7, 10, 13, 16, 19, 22 and 25 are counted as drivers, though each may be a total. If one is, remove it. The notes under the data box say why.');
  assert.match(C.read('flux', r).counted, /^Rows 4, 7, 10, 13, 16, 19, 22, 25 and 1 more are counted as drivers/);
  for (let i = 9; i < 1009; i++) { const a = 1000 + i * 7, b = 2000 + i * 3; r += `A${i},expense,${a},${a + 5}\nB${i},expense,${b},${b + 9}\nRegion ${i},expense,${a + b},${a + b + 14}\n`; }
  assert.match(C.read('flux', r).counted, /^Rows 4, 7, 10, 13, 16, 19, 22, 25 and 1,001 more are counted as drivers/);
});

test('sum rows: a row only near the sum of all the others is not offered, and keeps its note with the difference', () => {
  // Lump sum bonus says 9,000 and 9,000; the other two rows add to 8,000 and 8,000. Two summed rows allow 1,000 for a note, but "equals"
  // needs the row within half a unit (500) of the sum, so no button: the row stays counted and named, with its difference.
  const t = 'account,type,base,actual\nConsulting 1,expense,5000,5000\nLump sum bonus,expense,9000,9000\nRotor 3,expense,3000,3000\n';
  for (const leave of [false, true]) {
    const rd = C.read('flux', t, leave);
    assert.deepEqual([rd.total, rd.left, rd.rows.length], [undefined, undefined, 3]);
    assert.equal(rd.counted, 'Row 3 is counted as a driver, though it may be a total. If it is, remove it. The notes under the data box say why.');
    assert.deepEqual(rd.warnings, [{row: 3, msg: '“Lump sum bonus” equals the sum of the other 2 rows and is counted as a driver. The difference is 1,000 in base and 1,000 in actual. If it is a total, remove it.'}]);
  }
  // Rotor 1 is 6,000 and 6,000; the rows below add to 5,000 and 6,000: 1,000 off in base, so no offer either.
  assert.equal(C.read('flux', 'account,type,base,actual\nRotor 1,expense,6000,6000\nFreight 2,expense,5000,5000\nFreight 3,expense,0,1000\n').total, undefined);
  // A row left out by its name is never offered, even when it equals all the others.
  const named = C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nRotor,100,1000,120,1320\nCompany cars,50,2000,40,1520\nPump,20,100,25,130\nProducts total,170,3100,185,2970\n', true);
  assert.deepEqual([named.total, named.left, named.rows.length], [undefined, undefined, 3]);
});

// Runs a slice of the page script with stubs for what it touches, so the page's own code is tested, not a copy.
const pageCode = (from, to, args, ret) => new vm.Script(`(function (${args}) {${html.slice(html.indexOf(from), html.indexOf(to))}\nreturn ${ret};})`, {filename: 'index.html#page'}).runInThisContext();

test('the page line names the offered row and its button, before and after it is left out', () => {
  const esc = new vm.Script(`(function () {${html.match(/^const esc = .*$/m)[0]}\nreturn esc;})`).runInThisContext()();
  const line = pageCode('const leaveLine = ', 'function leaveOut(', 'esc', 'leaveLine')(esc), text = h => h.replace(/<[^>]+>/g, '');
  assert.equal(line({}), '');
  const offer = line({total: 5}), left = line({total: 5, left: true});
  assert.equal(text(offer), '■Row 5 equals the sum of all the other counted rows. Leave out row 5');
  assert.match(offer, /<button class="link" type="button" data-act="leave">Leave out row 5<\/button>/);
  assert.equal(text(left), '■Row 5 equals the sum of all the other counted rows, so it is left out, as you chose. The bridge is rebuilt without it. Put row 5 back');
  assert.match(left, /<button class="link" type="button" data-act="putback">Put row 5 back<\/button>/);
  assert.ok(html.includes('${leaveLine(v.rd)}') && html.includes("else if (act === 'leave' || act === 'putback') leaveOut(act);"), 'drawn beside the result and wired to the buttons');
  assert.ok(html.includes('rd = C.read(mode, m.text, S.leave)'), 'the bridge, its exports and the commentary are built from the same read');
  assert.match(html, /@media print\{[^\n]*\.check \.link\{display:none/);
});

test('the page leaves the row out and puts it back in one action, moves focus to the undo button, and says so once', () => {
  const S = {leave: false}, view = {rd: {total: 5}}, log = [];
  const $ = sel => sel === '#out h1' ? {textContent: `Headline ${S.leave ? 'rebuilt' : 'doubled'}`} : {focus: () => log.push(`focus ${sel}`)};
  // render(true): the message box stays quiet, so each action is heard once, in the same pattern both ways.
  const leaveOut = pageCode('function leaveOut(', 'const tabbable = ', 'S, view, $, render, say', 'leaveOut')(S, view, $, q => log.push(`render ${S.leave} quiet ${q}`), t => log.push(`say ${t}`));
  leaveOut('leave');
  assert.deepEqual(log.splice(0), ['render true quiet true', 'focus [data-act="putback"]', 'say Row 5 is left out. Headline rebuilt']);
  leaveOut('putback');
  assert.deepEqual(log.splice(0), ['render false quiet true', 'focus [data-act="leave"]', 'say Row 5 is counted again. Headline doubled']);
  assert.ok(html.includes('paintMsgs(v, v.rd.errors.length > 0 || quiet);'), 'a quiet render mutes the message box');
});

test('tables are named by their heading, each body row has a row header, and each expander names the rows it opens', () => {
  const esc = new vm.Script(`(function () {${html.match(/^const esc = .*$/m)[0]}\nreturn esc;})`).runInThisContext()();
  const {driversGrid, gridHTML, gridRows} = pageCode('const mark = ', 'function detailGrid(', 'esc', '{driversGrid, gridHTML, gridRows}')(esc);
  const res = C.pvm(rows('pvm', C.SAMPLES.pvm), {}), B = C.bridge(res, {}), F = C.formatter('auto', 'auto', [B.start, B.end]);
  const g = driversGrid({B, F, res, ctx: {}}), h = gridHTML(g, 'hDrv'), body = h.split('<tbody>')[1];
  assert.ok(h.startsWith('<table aria-labelledby="hDrv"><thead><tr><th scope="col">Driver</th>'));
  const trs = body.split('<tr').slice(1);
  assert.equal(trs.length, g.rows.length);
  trs.forEach((tr, i) => assert.ok(g.rows[i].ui ? !tr.includes('<th') : tr.includes('><th scope="row">') && (tr.match(/<th /g) || []).length === 1, `row ${i}`));
  const ctl = [...h.matchAll(/aria-controls="([^"]+)"/g)].map(m => m[1].split(' '));
  assert.equal(ctl.length, g.rows.filter(r => r.kids).length);
  assert.ok(ctl.length > 0);
  for (const ids of ctl) for (const id of ids) assert.ok(h.includes(` id="${id}" data-p=`), id);
  assert.deepEqual(ctl.flat().length, g.rows.filter(r => r.cls === 'kid' && !r.ui).length, 'every drill-down row is named once');
  assert.equal(gridRows(g)[0][0], 'Driver'); // exports read the grid, not the markup
  assert.ok(html.includes('<h2 id="hDrv">Drivers</h2>') && html.includes("gridHTML(dg, 'hDrv')") && html.includes('<h2 id="hDet">${esc(det.title)}</h2>') && html.includes("gridHTML(det, 'hDet')"));
});

test('a table scroller is a Tab stop only while it overflows, and the floating main button comes just before the data box', () => {
  const box = (sw, cw) => ({scrollWidth: sw, clientWidth: cw, tabIndex: -1, removeAttribute(k) { if (k === 'tabindex') this.tabIndex = -1; }});
  const a = box(560, 560), b = box(1047, 338);
  const tabbable = pageCode('const tabbable = ', 'function render(', '$$', 'tabbable')(() => [a, b]);
  tabbable();
  assert.deepEqual([a.tabIndex, b.tabIndex], [-1, 0]);
  a.scrollWidth = 600; b.clientWidth = 1200; tabbable();
  assert.deepEqual([a.tabIndex, b.tabIndex], [0, -1]);
  assert.ok(html.includes("$$('.scroll, .scroll table').forEach(e => ro.observe(e));") && !/class="scroll" tabindex/.test(html), 'checked on render and on every resize');
  const log = [], el = name => ({before: x => log.push(`${x.n} before ${name}`), append: x => log.push(`${x.n} into ${name}`), n: name});
  const q = {matches: true}, $ = sel => ({'#data': el('data'), '.acts': el('header'), '#go': {n: 'go'}})[sel];
  const dock = pageCode('const float = ', 'dock(); float', 'matchMedia, $', 'dock')(() => q, $);
  dock(); q.matches = false; dock();
  assert.deepEqual(log, ['go before data', 'go into header']);
  assert.match(html, /@media\(max-width:600px\) and \(min-height:480px\)\{#go\{position:fixed/);
  assert.match(html, /@media print\{\.acts,#go,/);
});

test('the choice resets on new data box content and on a new bridge type, by tab or by address', () => {
  const S = {mode: 'pvm', leave: true, pvm: {text: 'a'}, ru: {text: 'b'}}, C = {read: () => ({errors: ['stop']}), SAMPLES: {}};
  const load = pageCode('function load(', 'function setMode(', 'S, C, sync, render', 'load')(S, C, () => {}, () => {});
  load('a');
  assert.equal(S.leave, true, 'the same data rebuilt keeps the choice');
  load('a, edited');
  assert.equal(S.leave, false, 'new data starts with every row counted');
  let onHash;
  const location = {hash: ''}, win = {addEventListener: (k, f) => { if (k === 'hashchange') onHash = f; }};
  const MODES = {pvm: {id: 'price-volume-mix'}, ru: {id: 'rate-usage'}}, ORDER = ['pvm', 'ru'];
  const setMode = new vm.Script(`(function (S, MODES, ORDER, location, history, window, sync, render) {${html.slice(html.indexOf('function setMode('), html.indexOf('async function readFile('))}
${html.match(/^window\.addEventListener\('hashchange'.*$/m)[0]}\nreturn setMode;})`).runInThisContext()(S, MODES, ORDER, location, {replaceState() {}}, win, () => {}, () => {});
  S.leave = true; setMode('pvm', true);
  assert.equal(S.leave, true, 'the same type again keeps the choice');
  S.leave = true; location.hash = '#rate-usage'; onHash();
  assert.deepEqual([S.mode, S.leave], ['ru', false], 'a hash change to another type resets it');
  S.leave = true; setMode('pvm', true);
  assert.deepEqual([S.mode, S.leave], ['pvm', false], 'a tab to another type resets it');
});

test('sum rows: a weak-word line is summed like any other row and ends no section', () => {
  // Rent 120,000 and 120,000; Group insurance 51,000 and 52,000; Travel 45,000 and 62,000; Materials 400,000 and 460,000; Freight 30,000 and 35,000.
  // All five: 646,000 and 729,000. Group insurance is a real line, so a total over it must count it.
  const lines = 'account,type,base,actual\nRent,expense,120000,120000\nGroup insurance,expense,51000,52000\nTravel,expense,45000,62000\nMaterials,expense,400000,460000\nFreight,expense,30000,35000\n';
  const strong = C.read('flux', lines + 'Company total,expense,646000,729000\n');
  assert.deepEqual(strong.warnings, [{row: 7, msg: out('Company total', 'the sum of rows 2 to 6')}]);
  assert.deepEqual(ends(C.bridge(C.flux(strong.rows), {})), [646000, 729000]);
  // A weak word on two figures is kept and named, no longer counted in silence.
  assert.deepEqual(C.read('flux', lines + 'All expenses,expense,646000,729000\n').warnings, [{row: 7, msg: kept('All expenses', 'the sum of rows 2 to 6')}]);
  // Ordinary subtotals: Admin = Rent + Group insurance + Travel = 216,000 and 234,000; Production = Materials + Freight = 430,000 and 495,000.
  // Company sums the five lines, not Admin (row 5) and not Production, which falls outside rows 2 to 7.
  const sub = C.read('flux', 'account,type,base,actual\nRent,expense,120000,120000\nGroup insurance,expense,51000,52000\nTravel,expense,45000,62000\nAdmin,expense,216000,234000\n' +
    'Materials,expense,400000,460000\nFreight,expense,30000,35000\nProduction,expense,430000,495000\nCompany,expense,646000,729000\n');
  assert.deepEqual(sub.warnings, [{row: 5, msg: kept('Admin', 'the sum of rows 2 to 4')}, {row: 8, msg: kept('Production', 'the sum of rows 6 to 7')}, {row: 9, msg: kept('Company', 'the sum of rows 2 to 7 except row 5')}]);
  // Four stated figures: Rotor 100, 1,000 to 120, 1,320; Company cars 50, 2,000 to 40, 1,520; Pump 20, 100 to 25, 130. Their sum is 170, 3,100 to 185, 2,970.
  const three = 'item,base_units,base_revenue,actual_units,actual_revenue\nRotor,100,1000,120,1320\nCompany cars,50,2000,40,1520\nPump,20,100,25,130\n';
  const pvm = C.read('pvm', three + 'Products total,170,3100,185,2970\n');
  assert.deepEqual([pvm.rows.map(r => r.item), pvm.warnings], [['Rotor', 'Company cars', 'Pump'], [{row: 5, msg: out('Products total', 'the sum of rows 2 to 4')}]]);
  assert.deepEqual(pvmB(pvm), [3100, 2970]);
  assert.deepEqual(C.read('pvm', three + 'All products,170,3100,185,2970\n').warnings, [{row: 5, msg: kept('All products', 'the sum of rows 2 to 4')}]);
});

test('sum rows: following a note\'s advice does not change how any other row is read', () => {
  // How each row is read: counted or left out, and named in a note or not.
  const how = rd => line => (rd.rows.some(r => r.line === line) ? 'counted' : 'left out') + (rd.warnings.some(w => w.row === line) ? ', named' : '');
  const follow = (mode, text) => {
    const rd = C.read(mode, text), lines = text.trimEnd().split('\n');
    for (const w of rd.warnings.filter(w => /remove it/.test(w.msg))) {
      const after = C.read(mode, lines.filter((l, k) => k !== w.row - 1).join('\n')), was = how(rd), now = how(after);
      for (let line = 2; line <= lines.length; line++) if (line !== w.row) assert.equal(now(line > w.row ? line - 1 : line), was(line), `${mode}: removing row ${w.row} changes row ${line}`);
    }
    return rd;
  };
  // East A is a group of one row: it repeats Materials, 104 and 113. East B = Travel + Valve: 71 + 33 = 104 and 86 + 19 = 105.
  // East = Materials + Travel + Valve = 208 and 218. With East B gone, East A + Travel + Valve gives the same sum, so East stays named.
  const t = 'account,type,base,actual\nMaterials,expense,104,113\nEast A,expense,104,113\nTravel,expense,71,86\nValve,expense,33,19\nEast B,expense,104,105\nEast,expense,208,218\n';
  assert.deepEqual(follow('flux', t).warnings, [{row: 3, msg: kept('East A', 'row 2')}, {row: 6, msg: kept('East B', 'the sum of rows 4 to 5')}, {row: 7, msg: kept('East', 'the sum of rows 2 to 5 except row 3')}]);
  assert.deepEqual(C.read('flux', t.replace('East B,expense,104,105\n', '')).warnings, [{row: 3, msg: kept('East A', 'row 2')}, {row: 6, msg: kept('East', 'the sum of rows 3 to 5')}]);
  // The same check on the weak-line and nested files above: no other row changes when a named row is removed.
  follow('flux', 'account,type,base,actual\nRent,expense,120000,120000\nGroup insurance,expense,51000,52000\nTravel,expense,45000,62000\nAdmin,expense,216000,234000\n' +
    'Materials,expense,400000,460000\nFreight,expense,30000,35000\nProduction,expense,430000,495000\nCompany,expense,646000,729000\n');
  follow('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nA,100,1000,120,1320\nB,50,2000,40,1520\nEast,150,3000,160,2840\nC,10,50,10,60\nD,30,150,20,100\nWest,40,200,30,160\nCompany,190,3200,190,3000\n');
});

test('sum rows: a note names exactly the rows it summed, and past twenty the rows are listed', () => {
  // A 100, 1,000 to 120, 1,320 and B 50, 2,000 to 40, 1,520 make East: 150, 3,000 to 160, 2,840, named and counted. C 10, 50 to 10, 60 and
  // D 30, 150 to 20, 100 make West. The unnamed row 8 is A + B + C + D = 190, 3,200 to 190, 3,000: rows 2 to 6 without row 4, as it says.
  const rd = C.read('pvm', 'item,base_units,base_revenue,actual_units,actual_revenue\nA,100,1000,120,1320\nB,50,2000,40,1520\nEast,150,3000,160,2840\nC,10,50,10,60\nD,30,150,20,100\nWest,40,200,30,160\n,190,3200,190,3000\n');
  assert.deepEqual(rd.warnings, [{row: 4, msg: kept('East', 'the sum of rows 2 to 3')}, {row: 7, msg: kept('West', 'the sum of rows 5 to 6')}, {row: 8, msg: kept('Row 8', 'the sum of rows 2 to 6 except row 4')}]);
  // 25 sections: A_i = 1,000 + 7i, B_i = 2,000 + 3i, and a total of the two on line 4 + 3i. Twenty are named; the last five are listed by row.
  let t = 'account,type,base,actual\n';
  for (let i = 0; i < 25; i++) { const a = 1000 + i * 7, b = 2000 + i * 3; t += `A${i},expense,${a},${a + 5}\nB${i},expense,${b},${b + 9}\nSection ${i} total,expense,${a + b},${a + b + 14}\n`; }
  const many = C.read('flux', t);
  assert.equal(many.rows.length, 50);
  assert.deepEqual(many.warnings.slice(19), [{row: 61, msg: out('Section 19 total', 'the sum of rows 59 to 60')}, {msg: '5 more rows equal the sum of other rows, so they were left out as totals: rows 64, 67, 70, 73 and 76.'}]);
});

test('sum rows: twenty notes of a kind, then one line, and a long paste stays fast', () => {
  const cpu = f => { const t = process.cpuUsage(); const r = f(); const d = process.cpuUsage(t); return [r, (d.user + d.system) / 1000]; };
  // 2,000 sections of ten steps, each with its total, and a company total: 2,001 totals. Twenty are listed and 1,981 counted in one line.
  const lines = ['label,amount'], all = [];
  for (let s = 0; s < 2000; s++) {
    const sec = Array.from({length: 10}, (_, i) => (s * 10 + i) * 37 % 1000 - 300);
    sec.forEach((a, i) => lines.push(`Step ${s * 10 + i},${a}`)); all.push(...sec);
    lines.push(`Section ${s} total,${sec.reduce((x, y) => x + y, 0)}`);
  }
  lines.push(`Company total,${all.reduce((x, y) => x + y, 0)}`);
  const [rd, ms] = cpu(() => C.read('walk', lines.join('\n')));
  assert.equal(rd.rows.length, 20000);
  assert.equal(rd.warnings.filter(w => w.row && w.msg.includes('left out as a total')).length, 20);
  // The line names every one of them: section totals every eleventh row from 232, then the company total on row 22,002.
  const last = rd.warnings.at(-1).msg, listed = last.split(': rows ')[1].replace(/\.$/, '').split(/, | and /).map(Number);
  assert.ok(last.startsWith('1981 more rows equal the sum of other rows, so they were left out as totals: rows 232, 243, '), last.slice(0, 120));
  assert.deepEqual(listed, [...Array.from({length: 1980}, (_, i) => 232 + 11 * i), 22002]);
  assert.ok(ms < 3000, `20,000 steps with totals read in ${ms} ms of CPU`);
  // 10,002 rows of +100 and 10,000 of -100 sum to 200, so every +100 row equals all the others: thousands of ties, one line past twenty.
  const adv = ['account,type,base,actual', ...Array.from({length: 20000}, (_, i) => `Acct ${i},expense,${i % 2 ? -100 : 100},${i % 2 ? -100 : 100}`), 'Acct x,expense,100,100', 'Acct y,expense,100,100'];
  const [ra, ma] = cpu(() => C.read('flux', adv.join('\n')));
  assert.equal(ra.rows.length, 20002);
  assert.ok(ra.warnings.length <= 21 && /^\d+ more rows equal the sum of other rows and are counted as drivers/.test(ra.warnings.at(-1).msg));
  assert.ok(ma < 3000, `20,002 tying rows read in ${ma} ms of CPU`);
});

test('the built-in samples and templates read as before: every row, no note', () => {
  for (const m of ['pvm', 'ru', 'flux', 'walk']) for (const [text, n] of [[C.SAMPLES[m], {pvm: 8, ru: 5, flux: 14, walk: 7}[m]], [C.TEMPLATES[m], 2]]) {
    const rd = C.read(m, text);
    assert.deepEqual([rd.errors, rd.warnings, rd.rows.length], [[], [], n], m);
  }
});

test('the offered row is named by the sum the line beside the result states', () => {
  // The row equals all five others exactly and, within the allowance, a shorter run: one "equals" claim, not two.
  const rd = C.read('flux', 'account,type,base,actual\nScrap 1,expense,8000,8000\nPump 2,expense,3000,3000\nAll-in rate,expense,-10000,-10000\nConsulting 4,expense,3000,5000\nSpares 5,expense,-6000,-6000\nTravel 6,expense,8000,10000\n');
  assert.equal(rd.total, 5);
  assert.equal(rd.warnings.find(w => w.row === 5).msg, kept('Consulting 4', 'the sum of the other 5 rows'));
});

test('the "Show all" row of a long drill-down stays an ordinary cell', () => {
  const esc = new vm.Script(`(function () {${html.match(/^const esc = .*$/m)[0]}\nreturn esc;})`).runInThisContext()();
  const {driversGrid, gridHTML} = pageCode('const mark = ', 'function detailGrid(', 'esc', '{driversGrid, gridHTML}')(esc);
  const [head, first] = C.SAMPLES.pvm.split('\n'), text = [head, ...Array.from({length: 12}, (_, i) => first.replace(/^[^,]*/, `Item ${i + 1}`))].join('\n');
  const res = C.pvm(rows('pvm', text), {}), B = C.bridge(res, {}), F = C.formatter('auto', 'auto', [B.start, B.end]);
  const g = driversGrid({B, F, res, ctx: {}}), trs = gridHTML(g, 'hDrv').split('<tbody>')[1].split('<tr').slice(1);
  const ui = g.rows.flatMap((r, i) => r.ui ? [i] : []);
  assert.ok(ui.length > 0, 'twelve items give a Show all row');
  for (const i of ui) assert.ok(!trs[i].includes('<th') && trs[i].includes('data-all'), `row ${i}`); // a control, not a row of data
});
