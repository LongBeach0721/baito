'use strict';
const CFG = window.BAITO_CONFIG || {}, FIRST = 5;
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/' + CFG.sheetId + '/edit';
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = s => { const v = Number(String(s == null ? '' : s).replace(/[¥,\s円%]/g, '').replace('−', '-')); return isNaN(v) ? 0 : v; };
const yen = v => (v < 0 ? '−' : '') + '¥' + Math.round(Math.abs(v)).toLocaleString('ja-JP');
const pad2 = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const key = s => { const m = String(s).match(/(\d{4})\D(\d{1,2})\D(\d{1,2})/); return m ? m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]) : ''; };
// 年月：文字（2027/01/01・2027年1月）でもスプシの日付の通し番号でも
const serialYm = v => typeof v === 'number' ? (d => [d.getUTCFullYear(), d.getUTCMonth() + 1])(new Date(Date.UTC(1899, 11, 30) + v * 864e5)) : ym(v);
const ym = s => { const m = String(s).match(/(\d{4})\D+(\d{1,2})/); return m ? [Number(m[1]), Number(m[2])] : null; };
const md = k => Number(k.slice(5, 7)) + '/' + Number(k.slice(8));
const man = v => v >= 10000 ? (Math.round(v / 1000) / 10) + '<small>万</small>' : Math.round(v).toLocaleString('ja-JP') + '<small>円</small>';
const r2 = v => Math.round(v * 100) / 100;
const LS = { get: k => { try { return JSON.parse(localStorage.getItem('baito.' + k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('baito.' + k, JSON.stringify(v)); } catch (e) { } }, del: k => { try { localStorage.removeItem('baito.' + k); } catch (e) { } } };

/* ================= Googleログイン（画面を移動して戻ってくる方式） ================= */
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets email';   // email：黙ってログインし直すとき、どのアカウントかを Google に伝えるため
const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
function token() { const t = LS.get('token'); return t && t.exp > Date.now() + 60000 ? t.v : null; }
function signIn(silent) {
  const st = Math.random().toString(36).slice(2); LS.set('state', st);
  const p = new URLSearchParams({ client_id: CFG.clientId, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE, include_granted_scopes: 'true', state: st });
  if (silent) p.set('prompt', 'none');
  if (LS.get('hint')) p.set('login_hint', LS.get('hint'));          // アカウントが複数あっても選ぶ画面を出さない
  location.replace('https://accounts.google.com/o/oauth2/v2/auth?' + p);
}
let authError = '';
function takeRedirect() {
  if (!/access_token|error=/.test(location.hash)) return;
  const h = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
  if (h.get('state') !== LS.get('state')) return;
  LS.del('state');
  if (h.get('access_token')) {
    LS.set('token', { v: h.get('access_token'), exp: Date.now() + Number(h.get('expires_in') || 3600) * 1000 }); LS.set('signed', 1);
    fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(h.get('access_token'))).then(r => r.json()).then(j => j.email && LS.set('hint', j.email)).catch(() => { });
  }
  else authError = h.get('error') || 'error';
}
function signOut() { const t = token(); if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST' }).catch(() => { }); ['token', 'signed', 'cache', 'hint'].forEach(LS.del); location.reload(); }
// ログインは約1時間で切れる。切れる前・切れたときは、前にログインしていれば押さずに入り直す（入れかけの内容は残す）
const renewSoon = () => { const t = LS.get('token'); return !t || t.exp < Date.now() + 10 * 60000; };
function relogin() { if (!LS.get('signed') || window.BAITO_MOCK) return needLogin(); if (planDirty()) LS.set('pendingPlan', P); signIn(true); }

/* ================= スプレッドシートとのやりとり（Sheets API） ================= */
async function api(path, opt) {
  const t = token(); if (!t) throw { code: 'auth' };
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + CFG.sheetId + path, Object.assign({}, opt, { headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' } }));
  if (r.status === 401) { LS.del('token'); throw { code: 'auth' }; }
  if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (e) { } throw { code: r.status, message: m }; }
  return r.json();
}
let getMany = async ranges => (await api('/values:batchGet?' + ranges.map(r => 'ranges=' + encodeURIComponent(r)).join('&'))).valueRanges.map(v => v.values || []);
let putVals = (range, values) => api('/values/' + encodeURIComponent(range) + '?valueInputOption=USER_ENTERED', { method: 'PUT', body: JSON.stringify({ values }) });
if (window.BAITO_MOCK) ({ getMany, putVals } = window.BAITO_MOCK);
const get = async r => (await getMany([r]))[0];
// 行を詰めて書き戻すときは、表示の形ではなく元の値（日付は通し番号、金額は数値）で読む
let getRaw = async r => window.BAITO_MOCK ? get(r) : ((await api('/values/' + encodeURIComponent(r) + '?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER')).values || []);
const upto = rows => { const n = rows.findIndex(r => !r || !r[0]); return n < 0 ? rows : rows.slice(0, n); };

function errText(e) {
  if (!navigator.onLine) return '電波がないので、前に読み込んだ内容を出しています。';
  if (e && e.code === 403) return 'このGoogleアカウントでは、スプレッドシートを開けません。持ち主のアカウントでログインし直してください。';
  if (e && e.code === 404) return 'スプレッドシートが見つかりません。config.js のIDを確かめてください。';
  return 'スプレッドシートとやりとりできませんでした（' + ((e && (e.message || e.code)) || '不明') + '）。少し待って、右上の更新を押してください。';
}

/* ================= 読み込み ================= */
const RANGES = ["'税金と負担'!A5:B34", "'税金と負担'!A39:G44", "'月別集計'!A5:G16", "'勤務記録'!A5:G1000", "'給与明細'!A5:I300", "'設定'!A6:E21", "'設定'!A24:C25", "'予定'!A5:A17", "'予定の時間'!A5:D300", "'予定'!A21:D28"];
let S = null, msg = '', busyN = 0, updated = null;
// 予定：勤務月ごとに { '勤務先|業務': 時間 }。業務は時給表にあるものなら何でも足せる（TGT のような臨時の PJ も）
function planFrom(pm, pt) {
  const P = {}, k = r => { const q = ym(r[0]) || (key(r[0]) ? key(r[0]).split('-').map(Number) : null); return q ? q[0] + '-' + pad2(q[1]) : ''; };
  (pm || []).forEach(r => { const x = k(r); if (x) P[x] = {}; });
  upto(pt || []).forEach(r => { const x = k(r); if (!x || !r[1] || !r[2]) return; P[x] = P[x] || {}; P[x][r[1] + '|' + r[2]] = (P[x][r[1] + '|' + r[2]] || 0) + num(r[3]); });
  return P;
}
function build(raw) {
  const [tax, lines, mon, work, pay, cfg, cls, pm, pt, ex] = raw;
  const T = r => (tax[r - 5] || [])[1];
  const opts = {}, rates = {}, hist = {}, best = {}, now = Date.now();
  upto(cfg).forEach(([p, j, w, d, note], i) => {
    if (!p || !j) return;
    (opts[p] = opts[p] || []).indexOf(j) < 0 && opts[p].push(j);
    const k = p + '|' + j, t = key(d) ? new Date(key(d) + 'T00:00:00').getTime() : 0;
    (hist[k] = hist[k] || []).push({ rate: num(w), from: key(d), row: 6 + i, stop: /やめた/.test(note || '') });   // row：設定シートの行（直す・消すときに使う）
    if (w && t <= now && (!(k in best) || t >= best[k])) { best[k] = t; rates[k] = num(w); }
    if (w && !(k in rates)) rates[k] = num(w);
  });
  return {
    income: num(T(5)), confirmed: num(T(6)), total: num(T(10)), student: T(11) || '', tax: num(T(16)), withheld: num(T(17)),
    refund: num(T(18)), kokuho: num(T(22)), juumin: num(T(25)), net: num(T(34)),
    lines: lines.filter(r => r[0] && r[2]).map(r => ({ name: r[0], target: r[1], amount: num(r[2]), remain: num(r[4]), status: r[6] || '' })),
    months: mon.map(r => { const a = ym(r[0]) || [0, 0]; return { y: a[0], m: a[1], shin: num(r[1]), shinK: r[2] || '', naga: num(r[3]), nagaK: r[4] || '', total: num(r[1]) + num(r[3]) }; }).filter(m => m.y),
    works: upto(work).map(r => ({ date: key(r[0]), place: r[1], job: r[2], hours: num(r[3]) })),
    pays: upto(pay).map(r => ({ ym: ym(r[0]), place: r[1], salary: num(r[2]), fee: num(r[3]), commute: num(r[4]), taxS: num(r[5]), taxF: num(r[6]), net: num(r[7]) })),
    cfgCount: upto(cfg).length, opts, rates, hist,
    plan: planFrom(pm, pt), planN: upto(pt || []).length,
    extras: (ex || []).filter(r => ym(r[0]) && r[1]).map(r => ({ ym: ym(r[0]), place: r[1], amount: num(r[2]), note: r[3] || '' })),
    close: Object.fromEntries(cls.filter(r => r[0]).map(r => [r[0], { c: num(r[1]), k: num(r[2]) || 1 }]))
  };
}
async function load() {
  busy(true);
  try {
    const raw = await getMany(RANGES);
    S = build(raw); updated = new Date(); msg = '';
    LS.set('cache', { raw, at: updated.getTime() });
  } catch (e) {
    if (e && e.code === 'auth') { busy(false); return relogin(); }
    msg = errText(e);
  } finally { busy(false); }
  render();
}

/* ================= 締め期間（ナガセは26日締め、進学プラザは月末締め、どちらも翌月払い） ================= */
const PLACES = () => Object.keys(S.opts).sort((a, b) => (a === 'ナガセ' ? -1 : b === 'ナガセ' ? 1 : 0));
const closing = p => (S.close || {})[p] || { c: 0, k: 1 };
function periodForPay(p, y, m) {
  const { c, k } = closing(p); let ey = y, em = m - k; while (em < 1) { em += 12; ey--; }
  const end = c ? new Date(ey, em - 1, c) : new Date(ey, em, 0), start = c ? new Date(ey, em - 2, c + 1) : new Date(ey, em - 1, 1);
  return { start: ymd(start), end: ymd(end) };
}
function payOfDate(p, k) { const d = new Date(k + 'T00:00:00'), { c, k: sh } = closing(p); let y = d.getFullYear(), m = d.getMonth() + 1 + sh; if (c && d.getDate() > c) m++; while (m > 12) { m -= 12; y++; } return [y, m]; }
function defaultMonth() {
  const t = ymd(new Date());
  const ok = S.months.filter(mo => PLACES().some(p => periodForPay(p, mo.y, mo.m).end <= t));
  return (ok[ok.length - 1] || S.months[0] || {}).m || 1;
}
const monthOf = m => S.months.find(mo => mo.m === m) || S.months[0];
function recorded(p, per) { const t = {}; S.works.forEach(w => { if (w.place === p && w.date >= per.start && w.date <= per.end) t[w.job] = r2((t[w.job] || 0) + w.hours); }); return t; }
const rateOf = (p, j) => S.rates[p + '|' + j] || 0;
const stopOf = (p, j) => ((S.hist[p + '|' + j] || []).filter(x => x.stop).sort((a, b) => a.from < b.from ? 1 : -1)[0] || {}).from || '';   // やめた日（なければ空）
const activeAt = (p, j, day) => { const s = stopOf(p, j); return !s || day < s; };
const nextRate = (p, j) => { const t = ymd(new Date()); return (S.hist[p + '|' + j] || []).filter(x => !x.stop && x.rate && x.from > t).sort((a, b) => a.from < b.from ? -1 : 1)[0]; };
// その日に効いている時給（時給表の「いつから」で切り替わる）
function rateAt(p, j, day) { const h = (S.hist[p + '|' + j] || []).filter(x => (x.rate || x.stop) && (!x.from || x.from <= day)).sort((a, b) => a.from < b.from ? -1 : 1); return h.length ? h[h.length - 1].rate : rateOf(p, j); }
const amountOf = (mo, p) => p === 'ナガセ' ? mo.naga : mo.shin;
const kindOf = (mo, p) => p === 'ナガセ' ? mo.nagaK : mo.shinK;
function stateOf(k) { if (!/予定|記録/.test(k)) return 'done'; if (/記録|確定/.test(k)) return 'rec'; return 'plan'; }
function monthState(mo) { const a = PLACES().map(p => placeSt(mo, p)); return a.every(s => s === 'done') ? 'done' : a.some(s => s !== 'plan') ? 'rec' : 'plan'; }
const STATE = { done: ['check', '実績（明細）', 'ok'], rec: ['pencil', '実績', 'warn'], plan: ['clock', '予定', ''] };
// 予定シートの列（担任助手・助手・総研・模試）と業務の対応
const stateLine = st => '<small class="' + STATE[st][2] + '">' + ic(STATE[st][0]) + STATE[st][1] + '</small>';
const calIcon = (y, m) => '<span class="cal" aria-hidden="true"><b>' + y + '</b><span>' + m + '</span></span>';

/* ================= 共通の部品 ================= */
function busy(on) { busyN += on ? 1 : -1; $('busy').hidden = busyN <= 0; const r = document.querySelector('[data-act=refresh]'); if (r) r.classList.toggle('spin', busyN > 0); refreshButtons(); }
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2600); }
const head = (t, sub) => '<h1 class="big">' + t + '</h1><p class="big-sub">' + (sub || '&nbsp;') + '</p>' + (msg ? '<div class="msg">' + ic('warn') + '<span>' + esc(msg) + '</span></div>' : '');
const cell = (o) => {
  const tag = o.tap ? 'button type="button"' : 'div', end = o.tap ? 'button' : 'div';
  return '<' + tag + ' class="cell ' + (o.cls || '') + '"' + (o.tap ? ' data-tap="' + o.tap + '"' : '') + '>' + (o.icon || '') + '<span class="lbl">' + o.label + (o.sub ? o.sub : '') + '</span>' +
    (o.val != null ? '<span class="val ' + (o.vcls || '') + '">' + o.val + '</span>' : '') + (o.tap && !o.nochev ? '<span class="chev" aria-hidden="true"></span>' : '') + '</' + end + '>';
};

/* ================= タブ：今年（見る）／記録（実績を入れる）／計画（予定を組む） ================= */
const TABS = { year: ['yen', '今年'], plan: ['chart', '見込み'], log: ['receipt', '明細'] };
let tab = TABS[LS.get('tab')] ? LS.get('tab') : 'year';
document.querySelectorAll('.tabbar button').forEach(b => {
  const [i, l] = TABS[b.dataset.tab]; b.innerHTML = ic(i) + '<span>' + l + '</span>';
  b.onclick = () => { if (tab === b.dataset.tab) return window.scrollTo({ top: 0, behavior: 'smooth' }); const go = () => { P = null; tab = b.dataset.tab; LS.set('tab', tab); window.scrollTo(0, 0); render(); };
    if (planDirty()) { actionSheet([{ label: '保存して移動', run: () => Promise.resolve(savePlan()).then(() => { if (!planDirty()) go(); }) }, { label: '保存せずに移動', danger: true, run: go }]); $('confirm').querySelector('.cf-group').insertAdjacentHTML('afterbegin', '<p class="cf-msg">予定の変更をまだ保存していません</p>'); return; }
    go(); };
});
addEventListener('scroll', () => $('navbar').classList.toggle('solid', scrollY > 30), { passive: true });

function render() {
  if (!S) return;
  document.querySelectorAll('.tabbar button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const V = { year: yearView, log: logView, plan: planTab }[tab]();
  $('nb-title').textContent = V.title;
  $('nb-right').innerHTML = V.right || '';
  $('view').innerHTML = V.html;
  $('view').querySelectorAll('[data-tap]').forEach(el => el.onclick = () => TAP[el.dataset.tap.split(':')[0]](el.dataset.tap.split(':').slice(1).join(':')));
  $('nb-right').querySelectorAll('[data-act]').forEach(el => el.onclick = () => ACT[el.dataset.act]());
  V.bind && V.bind();
  if (busyN > 0) busy(true), busy(false);
}
/* 右上の「…」：読み直す・スプレッドシート・ログアウト（画面の中身とは別の操作なので一覧に混ぜない） */
function actionSheet(items) {
  $('toast').classList.remove('show');
  const box = $('confirm'); box.querySelector('.cf-box').innerHTML = '<div class="cf-group">' + items.map((x, i) => '<button type="button" class="cf-btn' + (x.danger ? ' danger' : '') + '" data-i="' + i + '">' + x.label + '</button>').join('') + '</div><button type="button" class="cf-btn cancel" data-i="-1">キャンセル</button>';
  box.hidden = false;
  box.querySelectorAll('.cf-btn').forEach(b => b.onclick = () => { box.hidden = true; const x = items[Number(b.dataset.i)]; x && x.run(); });
}
const ACT = { refresh: () => load(), saveplan: () => savePlan() };

const refreshBtn = '<button type="button" class="icon-btn txt" data-act="refresh">読み直す</button>';
const TAP = {
  month: m => openMonth(Number(m)),
  line: i => openSheet(lineView(S.lines[Number(i)])),
  tax: () => openSheet(taxSheet()),
  rates: () => openSheet(ratesView()),
  pmonth: k => { if (!P) { P = JSON.parse(JSON.stringify(S.plan)); P0 = JSON.parse(JSON.stringify(S.plan)); } openSheet(planMonthView(k)); },
  allmonths: () => openSheet(allMonthsView()),
  pay: k => { const [m, p] = k.split('|'); selM = Number(m); edit = {}; openSheet(payView(p)); },
  go: t => { tab = t; LS.set('tab', t); window.scrollTo(0, 0); render(); },
  sheet: () => window.open(SHEET_URL, '_blank'),
  logout: () => signOut()
};

/* 月の状態：支給済み（明細あり）／支給前（勤務を入れた）／予定 */
const isAct = mo => monthState(mo) !== 'plan';
const ST = { done: ['check', '明細で確定', 'ok', C.green], rec: ['pencil', '勤務から計算', 'warn', C.orange], plan: ['clock', '予定', '', '#c7c7cc'] };
// スプシの区分が「記録＋予定」（期間の途中）のときは、入れた勤務だけを実績として数える
const isMix = (mo, p) => /記録/.test(kindOf(mo, p)) && /予定/.test(kindOf(mo, p));
const recAmount = (mo, p) => { const r = recorded(p, periodForPay(p, mo.y, mo.m)); return Object.keys(r).reduce((s, j) => s + r[j] * rateOf(p, j), 0); };
const placeSt = (mo, p) => isMix(mo, p) ? (recAmount(mo, p) > 0 ? 'rec' : 'plan') : stateOf(kindOf(mo, p));
const placeAct = (mo, p) => placeSt(mo, p) === 'plan' ? 0 : isMix(mo, p) ? recAmount(mo, p) : amountOf(mo, p);
const actAmount = mo => PLACES().reduce((a, p) => a + placeAct(mo, p), 0);
const sumBy = st => st === 'plan' ? S.income - sumBy('done') - sumBy('rec') : S.months.reduce((s, mo) => s + PLACES().reduce((a, p) => a + (placeSt(mo, p) === st ? placeAct(mo, p) : 0), 0), 0);
const workMonth = m => (m + 10) % 12 + 1;                                  // 翌月払いなので、勤務した月は支給月の前の月
const sortedLines = () => S.lines.map((l, i) => Object.assign({ i }, l)).sort((a, b) => (a.remain < 0) - (b.remain < 0) || Math.abs(a.remain) - Math.abs(b.remain));
const lineCls = l => (l.remain < 0 ? 'bad' : l.status === '接近' ? 'warn' : 'ok') + ' num';
const lineState = l => l.remain < 0 ? yen(-l.remain) + ' 超過' : 'あと ' + yen(l.remain);
const lineBase = l => /合計所得/.test(l.target) ? '所得' : '年収';               // 年収で比べるか、所得で比べるか
const manYen = v => (Math.round(v / 1000) / 10).toLocaleString('ja-JP') + '万円';
const hasAnyPay = () => S.pays.length > 0;
const monthRow = mo => { const st = monthState(mo);
  return cell({ tap: 'month:' + mo.m, cls: st === 'plan' ? 'dim' : '', label: mo.m + '月支給', sub: '<small class="' + ST[st][2] + '">' + ic(ST[st][0]) + workMonth(mo.m) + '月勤務分・' + ST[st][1] + '</small>', val: st === 'plan' ? '' : yen(actAmount(mo)), vcls: 'strong num' }); };

/* ---------- 今年 ---------- */
function yearView() {
  // 校舎ステーションの型：空の帯 → タイル。上は実績。予定は「見込み」「月ごと」の中で灰色・点線にする
  const y = (S.months[0] || {}).y, done = sumBy('done'), rec = sumBy('rec'), act = done + rec, hr = new Date().getHours();
  const sky = hr < 10 ? 'asa' : hr < 16 ? '' : hr < 19 ? 'yu' : 'yoru';
  const man = v => (Math.round(v / 1000) / 10).toLocaleString('ja-JP');
  let h = '<p class="brand"><span class="appic">' + ic('yen') + '</span>バイト代</p>' + (msg ? '<div class="msg">' + ic('warn') + '<span>' + esc(msg) + '</span></div>' : '');
  h += '<div class="sky" data-t="' + sky + '"><svg viewBox="0 0 640 128" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">' +
    '<g class="star"><circle cx="300" cy="22" r="1.6"/><circle cx="372" cy="18" r="1.8"/><circle cx="590" cy="60" r="1.4"/><circle cx="610" cy="20" r="1.8"/></g>' +
    '<circle class="halo" cx="616" cy="30" r="24"/><circle class="sun" cx="616" cy="30" r="13"/>' +
    '<path class="cloud" d="M470 36a9 9 0 0 1 2-18 14 14 0 0 1 26-3 11 11 0 0 1 15 10 6 6 0 0 1-1 11z"/>' +
    '<path class="hill" d="M180 128C270 84 350 92 430 104S580 92 640 78V128Z"/><path class="hill b" d="M300 128C380 108 450 116 520 112S610 104 640 100V128Z"/>' +
    '<g class="coin"><ellipse cx="572" cy="112" rx="28" ry="7.5"/><ellipse cx="572" cy="101" rx="28" ry="7.5"/><ellipse cx="572" cy="90" rx="28" ry="7.5"/>' +
    '<circle class="face" cx="572" cy="56" r="21"/><path d="M563 45l9 11 9-11M572 56v13M564 60h16M564 65h16"/></g></svg>' +
    '<div class="sky-t"><p class="k">' + y + '年 入力した分の給料</p><h1 class="num">' + yen(act) + '</h1><p>確定 ' + yen(done) + '・勤務から ' + yen(rec) + '</p></div></div>';
  const wt = (cls, tap, icon, color, title, sub, big, more) => (tap ? '<button type="button" class="wg ' + cls + '" data-tap="' + tap + '">' : '<div class="wg ' + cls + '">') + '<span class="wt">' + tile(icon, color) +
    '<span class="ww"><b>' + title + '</b><span class="ws">' + sub + '</span></span></span>' + (big ? '<span class="big num">' + big + '</span>' : '') + (more || '') + (tap ? '</button>' : '</div>');
  const next = S.months.find(mo => monthState(mo) === 'rec');
  const ws = S.works.filter(w => w.hours > 0), lastYm = ws.length ? ws.map(w => w.date.slice(0, 7)).sort().pop() : '';
  const hours = ws.filter(w => w.date.startsWith(lastYm)).reduce((s, w) => s + w.hours, 0);
  h += '<div class="wgrid">';
  h += next ? wt('', 'month:' + next.m, 'wallet', C.green, 'つぎの給料', next.m + '月支給', man(actAmount(next)) + '<small>万円</small>')
    : wt('', 'go:plan', 'wallet', C.green, 'つぎの給料', '勤務を入れると出ます', '');
  h += wt('static', '', 'clock', C.orange, '働いた時間', lastYm ? Number(lastYm.slice(5)) + '月' : 'まだありません', lastYm ? (Math.round(hours * 10) / 10) + '<small>時間</small>' : '');
  // 月ごと：実績の月だけ色と金額。予定の月は点線の枠で金額なし
  const mx = Math.max(1, ...S.months.map(mo => Math.max(mo.total, actAmount(mo))));
  h += '<section class="wg wide box"><span class="wt">' + tile('chart', C.blue) + '<span class="ww"><b>月ごと</b><span class="ws">支給月で数えます。押すとその月を開く</span></span></span><span class="mbs">' + S.months.map(mo => {
    const st = monthState(mo), v = st === 'plan' ? mo.total : actAmount(mo);
    return '<button type="button" class="mb ' + st + '" data-tap="' + (st === 'plan' ? 'pmonth:' + wkey(mo.m) : 'month:' + mo.m) + '"><em>' + (st === 'plan' ? '' : man(v)) + '</em><i style="height:' + Math.max(4, Math.round(v / mx * 100)) + '%"></i><small>' + mo.m + '</small></button>';
  }).join('') + '</span></section>';
  // ラインまでの道：1本の道に、実績（塗り）・見込み（点線）・各ライン（旗）を年収のものさしで並べる
  const ls = sortedLines(), eq = l => { const m = l.amount - l.remain; return m > 0 ? l.amount * S.income / m : l.amount; };
  const top = Math.max(S.income, ...ls.map(eq)) * 1.06, pc = v => Math.min(100, v / top * 100).toFixed(1);
  const srt = ls.slice().sort((p, q) => eq(p) - eq(q)), ni = srt.reduce((b, l, k) => Math.abs(eq(l) - S.income) < Math.abs(eq(srt[b]) - S.income) ? k : b, 0);
  const flags = srt.map((l, k) => '<i class="flag ' + (l.remain < 0 ? 'over' : '') + ((k - ni) % 2 ? ' lo' : '') + '" style="left:' + pc(eq(l)) + '%"><b>' + Math.round(eq(l) / 10000) + '</b></i>').join('');
  const road = '<span class="road"><span class="rail"><i class="real" style="width:' + pc(act) + '%"></i></span>' + flags +
    '<i class="est" style="left:' + pc(S.income) + '%"><b>見込み</b></i></span>';
  const rows = ls.map(l => '<span class="lt"><b>' + esc(lineShort(l.name)) + '<small>' + lineBase(l) + ' ' + manYen(l.amount) + (lineBase(l) === '所得' ? '（年収で約' + Math.round(eq(l) / 10000) + '万）' : '') + '</small></b><em class="' + (l.remain < 0 ? 'bad' : 'ok') + '">' +
    (l.remain < 0 ? manYen(-l.remain).replace('円', '') + '超過' : 'あと' + manYen(l.remain).replace('円', '')) + '</em></span>').join('');
  h += wt('wide lines', ls.length ? 'line:' + ls[0].i : 'tax', 'target', C.purple, 'ラインまでの道', '見込み ' + manYen(S.income) + '（予定を含む）', '',
    road + '<span class="lg"><i class="r"></i>入力した分<i class="e"></i>見込み<i class="f"></i>ライン（万円）</span><span class="lns">' + rows + '</span>');
  h += wt('wide sm', 'tax', 'receipt', C.pink, '確定申告', hasAnyPay() ? '明細から計算' : '仮の額', '', '<span class="n num">' + (S.refund >= 0 ? '戻る ' : '払う ') + man(Math.abs(S.refund)) + '<small>万円</small></span>');

  h += '</div>';
  h += '<div class="list" style="margin-top:28px">' + cell({ tap: 'sheet', icon: tile('table', C.green), label: 'スプレッドシートを開く', nochev: true, val: '' }) + '</div>';
  if (!window.BAITO_MOCK) h += '<div class="list" style="margin-top:16px"><button type="button" class="cell danger" data-tap="logout">ログアウト</button></div>';
  return { title: 'バイト代', right: refreshBtn, html: h };
}
function lineView(l) {
  const over = l.remain < 0, jobs = []; PLACES().forEach(p => S.opts[p].forEach(j => rateOf(p, j) && activeAt(p, j, ymd(new Date())) && jobs.push([p, j, rateOf(p, j)])));
  return {
    title: () => lineShort(l.name),
    body: () => '<div class="sum">' + lineTile(l.name) + '<span class="lbl">' + lineBase(l) + ' ' + yen(l.amount) + 'まで</span><b class="' + lineCls(l) + '">' + lineState(l) + '</b></div>' +
      '<h3 class="sh">' + (over ? '今年あと何時間減らせば内側に戻るか' : '今年あと何時間働けるか') + '</h3><div class="list plain">' +
      jobs.map(([p, j, r]) => cell({ icon: jobTile(j), label: esc(j), sub: '<small>' + esc(p) + '・' + yen(r) + '/時</small>', val: Math.floor(Math.abs(l.remain) / r) + '時間', vcls: 'strong num' })).join('') + '</div>' +
      '<p class="foot">その業務の時間だけを増減した場合です</p>'
  };
}
function taxSheet() {
  const y = (S.months[0] || {}).y, fixed = hasAnyPay();
  return {
    title: () => '税金',
    body: () => (fixed ? '' : '<div class="msg info">' + ic('clock') + '<span>明細がまだ1件もないので、源泉徴収は0円で計算しています。明細を入れると確定申告の額が決まります。</span></div>') +
      '<div class="list plain" style="margin-top:6px">' + cell({ label: '手取り（年間）', val: yen(S.net), vcls: 'strong num' }) + '</div>' +
      '<h3 class="sh">' + y + '年分の所得税</h3><div class="list plain">' +
      cell({ label: '合計所得', val: yen(S.total), vcls: 'num' }) + cell({ label: '所得税', val: yen(S.tax), vcls: 'num' }) +
      cell({ label: '源泉徴収', val: yen(S.withheld), vcls: 'num' }) +
      cell({ label: '確定申告', sub: fixed ? '' : '<small>仮の額</small>', val: (S.refund >= 0 ? '戻る ' : '払う ') + yen(Math.abs(S.refund)), vcls: 'strong num ' + (fixed ? (S.refund >= 0 ? 'ok' : 'bad') : '') }) + '</div>' +
      '<h3 class="sh">' + (y + 1) + '年度</h3><div class="list plain">' + cell({ label: '住民税', val: yen(S.juumin), vcls: 'num' }) + cell({ label: '国民健康保険', sub: '<small>自分で加入した場合</small>', val: yen(S.kokuho), vcls: 'num' }) + '</div>'
  };
}
function allMonthsView() {
  return { title: () => 'すべての月', body: () => '<div class="list" style="margin-top:6px">' + S.months.map(monthRow).join('') + '</div>',
    bind: () => $('s-body').querySelectorAll('[data-tap^=month]').forEach(el => el.onclick = () => { closeSheet(); setTimeout(() => openMonth(Number(el.dataset.tap.split(':')[1])), 320); }) };
}

/* ---------- 記録（実績だけ） ---------- */
// 勤務時間・給与明細の行（どちらも「締め・給料日が過ぎた分」だけ）
function dueRows() {
  const t = ymd(new Date()), now = new Date(), cm = now.getFullYear() * 12 + now.getMonth() + 1, W = [], Pp = [];
  S.months.forEach(mo => PLACES().forEach(p => {
    const per = periodForPay(p, mo.y, mo.m); if (per.end > t) return;
    const hasW = placeSt(mo, p) !== 'plan', hasP = S.pays.some(x => x.place === p && x.ym && x.ym[0] === mo.y && x.ym[1] === mo.m), payDue = mo.y * 12 + mo.m <= cm;
    if (!hasP) W.push({ ok: hasW, tap: 'month:' + mo.m, p, sub: md(per.start) + '〜' + md(per.end) + '・' + mo.m + '月支給' });   // 明細が来たら確定するので、見込みからは外す
    if (payDue || hasP || mo.y * 12 + mo.m === cm + 1) Pp.push({ ok: hasP, tap: 'pay:' + mo.m + '|' + p, p, sub: mo.m + '月支給' + (payDue || hasP ? '' : '・給料日に届いたら入れる') });
  }));
  return { W, Pp };
}
const prRows = (list, keep) => (keep ? list : list.filter(x => !x.ok).concat(list.filter(x => x.ok).reverse())).map(x => '<button type="button" class="pr" data-tap="' + x.tap + '">' + placeTile(x.p) +
  '<span class="pn"><b>' + esc(x.p) + '</b><small>' + x.sub + '</small></span>' + (x.ok ? '<span class="pill ok">' + ic('check') + '入力済み</span>' : '<span class="pill todo">入れる</span>') + '<span class="chev"></span></button>').join('');
const prBox = (icon, color, title, sub, list, empty, keep) => { const left = list.filter(x => !x.ok).length;
  return '<section class="wg wide box"><span class="wt">' + tile(icon, color) + '<span class="ww"><b>' + title + '</b><span class="ws">' + sub + '</span></span>' +
    '<span class="cnt ' + (left ? 'todo' : 'ok') + '">' + (list.length ? (left ? '<b class="num">' + left + '</b>件' : ic('check')) : '') + '</span></span>' +
    '<span class="prs">' + (prRows(list, keep) || '<span class="none">' + empty + '</span>') + '</span></section>'; };
function logView() {
  // 明細＝確定した額。見込み（勤務時間・予定）とは別のタブに置く
  const { Pp } = dueRows();
  let h = head('明細', '');
  const nx = S.months.find(mo => monthState(mo) !== 'done');
  h += '<div class="wgrid">' + prBox('receipt', C.green, '給与明細', '給料日のあとに入れて確定', Pp.slice().reverse(), nx ? nx.m + '月支給分（' + PLACES().join('・') + '）は、給料日のあとにここに出ます' : 'すべて入力済みです', true) + '</div>';
  return { title: '明細', html: h };
}

/* ---------- 計画（これからの勤務月だけ） ---------- */
const JOBS = () => Object.keys(S.hist);                       // 時給表の順（勤務先|業務）
const jobName = q => q.split('|')[1], jobPlace = q => q.split('|')[0];
let P = null, P0 = null, OFF = {};
const planDirty = () => !!P && JSON.stringify(clean(P)) !== JSON.stringify(clean(P0));
const clean = X => Object.fromEntries(Object.keys(X).map(k => [k, Object.fromEntries(Object.keys(X[k]).filter(q => X[k][q] > 0).sort().map(q => [q, X[k][q]]))]));
const Y = () => (S.months[0] || {}).y;
const wkey = m => (m === 1 ? (Y() - 1) + '-12' : Y() + '-' + pad2(m - 1));          // その支給月の勤務月
const inYear = k => k >= (Y() - 1) + '-12' && k <= Y() + '-11';                       // 12月の勤務は翌年の収入なので入れない
function planRows() { const now = new Date(), cm = now.getFullYear() * 12 + now.getMonth() + 1 + (now.getDate() >= 26 ? 1 : 0); return Object.keys(S.plan).map(k => ({ k, y: +k.slice(0, 4), m: +k.slice(5) })).filter(r => r.y * 12 + r.m >= cm); }
function planDelta() { return Object.keys(P).filter(inYear).reduce((d, k) => d + monthPay(k) - monthPayOf(P0, k), 0); }
const lineTiny = n => lineShort(n).replace('（大学院）', '').replace('健康保険の扶養', '健保の扶養').replace('の扶養控除', 'の扶養').replace('控除', '');
function planHead() {
  const d = planDelta(), ls = sortedLines().map(l => Object.assign({}, l, { remain: l.remain - d }));
  const ov = ls.filter(l => l.remain < 0).length, ok = ls.filter(l => l.remain >= 0).sort((p, q) => p.remain - q.remain)[0];
  return '<span class="k">' + Y() + '年の見込み年収</span><span class="n num">' + yen(S.income + d) + (d ? '<small>' + (d > 0 ? '+' : '−') + yen(Math.abs(d)).slice(1) + '</small>' : '') + '</span>' +
    '<span class="s">' + (ov ? '<b class="ovn">' + ov + '本超過</b>' : 'すべて内側') + (ok ? '・' + esc(lineTiny(ok.name)) + 'まであと' + manYen(ok.remain).replace('円', '') : '') + '</span>' +
    '<span class="pl">' + ls.map(l => '<span class="' + (l.remain < 0 ? 'over' : '') + '"><b>' + (l.remain < 0 ? '<i class="dot"></i>' : '') + esc(lineTiny(l.name)) + '</b>' + (l.remain < 0 ? manYen(-l.remain).replace('円', '') + '超過' : 'あと' + manYen(l.remain).replace('円', '')) + '</span>').join('') + '</span>';
}
const man1 = v => (Math.round(v / 1000) / 10).toLocaleString('ja-JP');
const JC = j => (jobTile(j).match(/background:([^"]+)/) || [])[1] || C.gray;
const isOff = r => !Object.values(P[r.k]).some(v => v > 0);
const SHORT = ['担任', '助手', '総研', '模試'];
const monthPayOf = (X, k) => Object.keys(X[k] || {}).reduce((s, q) => s + (X[k][q] || 0) * rateAt(jobPlace(q), jobName(q), k + '-15'), 0);
const monthPay = k => monthPayOf(P, k);
const hoursOf = k => Object.values(P[k]).reduce((s, v) => s + (v || 0), 0);
const shownJobs = k => JOBS().filter(q => q in P[k]).concat(Object.keys(P[k]).filter(q => JOBS().indexOf(q) < 0));
const hrsRow = (q, val, attrs, sub) => { const p = jobPlace(q), j = jobName(q);
  return '<div class="cell job">' + jobTile(j) + '<span class="lbl">' + esc(j) + (sub ? '<small>' + sub + '</small>' : '') + '</span><label class="hrs"><input type="number" inputmode="decimal" min="0" ' + attrs + ' value="' + (val || '') + '" placeholder="0" aria-label="' + j + 'の時間"><span>時間</span></label>' +
    '<span class="stepper"><button type="button" ' + attrs + ' data-d="-1" aria-label="1時間減らす">−</button><i></i><button type="button" ' + attrs + ' data-d="1" aria-label="1時間増やす">＋</button></span></div>'; };
function holdRepeat(btn, step) { let t1 = 0, t2 = 0; const stop = () => { clearTimeout(t1); clearInterval(t2); };
  btn.onpointerdown = () => { stop(); t1 = setTimeout(() => { t2 = setInterval(step, 90); }, 380); }; btn.onpointerup = btn.onpointerleave = btn.onpointercancel = stop; btn.onclick = step; }
/* 計画：これから働く月を並べ、月を押すとその月の時間を変える（月ごとに予定が違うので、月が単位） */
function planTab() {
  if (!P) { P = JSON.parse(JSON.stringify(S.plan)); P0 = JSON.parse(JSON.stringify(S.plan)); }
  const t = ymd(new Date());
  const rows = S.months.map(mo => {
    const k = wkey(mo.m), st = monthState(mo), ended = PLACES().every(p => periodForPay(p, mo.y, mo.m).end < t);
    if (st !== 'plan' || ended || !P[k]) {                     // 勤務を入れる月（終わった・入れてある・明細あり）
      const jobs = {}; PLACES().forEach(p => { const r = recorded(p, periodForPay(p, mo.y, mo.m)); Object.keys(r).forEach(j => jobs[j] = (jobs[j] || 0) + r[j]); });
      const hrs = Object.values(jobs).reduce((s, v) => s + v, 0), todo = st === 'plan';
      return { m: mo.m, tap: 'month:' + mo.m, cls: st, bar: jobs, sum: hrs, amt: mo.total,
        sub: (mo.m === 1 ? 12 : mo.m - 1) + '月の勤務・' + (st === 'done' ? '明細で確定' : todo ? '<b class="bad">未入力</b>' : Math.abs(mo.total - actAmount(mo)) > 1 ? '入力した分' + man1(actAmount(mo)) + '万＋締め前の予定' : '入力済み') };
    }
    const hrs = hoursOf(k), off = !hrs;
    return { m: mo.m, tap: 'pmonth:' + k, cls: 'plan' + (off ? ' off' : ''), bar: Object.fromEntries(Object.keys(P[k]).map(q => [jobName(q), P[k][q]])), sum: hrs, amt: monthPay(k),
      sub: (mo.m === 1 ? 12 : mo.m - 1) + '月に働く予定・' + (off ? '休み' : hrs + '時間') };
  });
  rows.forEach(r => { r.todo = /未入力/.test(r.sub); });
  const now = new Date(), cwk = now.getFullYear() + '-' + pad2(now.getMonth() + 1);           // 今働いている月
  const focus = rows.find(r => wkey(r.m) === cwk) || rows.find(r => r.tap.startsWith('pmonth')) || rows[rows.length - 1];
  const mx = Math.max(1, ...rows.map(r => r.sum)), used = [];
  rows.forEach(r => Object.keys(r.bar).forEach(j => r.bar[j] > 0 && used.indexOf(j) < 0 && used.push(j)));
  let h = head('見込み', '');
  h += '<section class="phead" id="plan-head">' + planHead() + '</section>';
  if (planDirty()) h += '<div class="unsaved">' + ic('pencil') + '<span>予定の変更をまだ保存していません</span><button type="button" id="plan-undo">元に戻す</button><button type="button" class="save" data-act="saveplan">保存</button></div>';
  h += '<div class="wgrid">';
  // 締め日が過ぎたのに勤務時間を入れていない月があれば、先に出す
  const tdy = ymd(new Date()), miss = [];
  S.months.forEach(mo => PLACES().forEach(p => { const per = periodForPay(p, mo.y, mo.m); if (per.end < tdy && placeSt(mo, p) === 'plan' && !S.pays.some(x => x.place === p && x.ym && x.ym[0] === mo.y && x.ym[1] === mo.m)) miss.push({ mo, p }); }));
  if (miss.length === 1) { const x = miss[0]; h += '<button type="button" class="wg wide sm todo" data-tap="month:' + x.mo.m + '"><span class="wt">' + tile('clock', C.orange) + '<span class="ww"><b>' + workMonth(x.mo.m) + '月の勤務（' + esc(x.p) + '）がまだです</b><span class="ws">締め日が過ぎました。押して入れる</span></span><span class="chev"></span></span></button>'; }
  else if (miss.length > 1) { h += '<button type="button" class="wg wide sm todo" data-tap="allmonths"><span class="wt">' + tile('clock', C.orange) + '<span class="ww"><b>まだ入れていない勤務が ' + miss.length + ' 件</b><span class="ws">押すと月の一覧が開きます</span></span><span class="chev"></span></span></button>'; }
  // 今月
  const nowM = now.getMonth() + 1, fw = focus.m === 1 ? 12 : focus.m - 1, fj = Object.keys(focus.bar).filter(j => focus.bar[j] > 0), isNow = wkey(focus.m) === cwk;
  if (!rows.some(r => wkey(r.m) === cwk) && nowM === 12) {
    h += '<div class="wg wide sm static"><span class="wt">' + tile('calendar', C.indigo) + '<span class="ww"><b>今月：12月に働く分</b><span class="ws">' + (Y() + 1) + '年1月支給なので、' + (Y() + 1) + '年の収入になります</span></span></span></div>';
  } else {
    h += '<button type="button" class="wg wide focus" data-tap="' + focus.tap + '"><span class="wt">' + tile('calendar', C.indigo) + '<span class="ww"><b>' + (isNow ? '今月（' + fw + '月に働く分）' : fw + '月に働く分') + '</b><span class="ws">' + focus.m + '月支給・' + (focus.tap.startsWith('month') ? '押して勤務時間を入れる' : '押して予定を変える') + '</span></span><span class="chev"></span></span>' +
      '<span class="big num">' + (focus.todo ? '<span class="bad">未入力</span>' : focus.amt ? man1(focus.amt) + '<small>万円</small>' : '休み') + '</span>' +
      (fj.length ? '<span class="stk wide">' + fj.map(j => '<i style="flex:' + focus.bar[j] + ';background:' + JC(j) + '"></i>').join('') + '</span><span class="fj">' + fj.map(j => '<span><i style="background:' + JC(j) + '"></i>' + esc(j) + ' <b class="num">' + r2(focus.bar[j]) + '</b>時間</span>').join('') + '</span>' : '') + '</button>';
  }
  // ほかの月：12本の棒。押すとその月を開く
  h += '<section class="wg wide box"><span class="wt">' + tile('chart', C.blue) + '<span class="ww"><b>月ごと（働く月）</b><span class="ws">押すとその月を開く。額はその翌月に支給</span></span></span><span class="mbs">' +
    rows.map(r => '<button type="button" class="mb ' + r.cls.split(' ')[0] + (wkey(r.m) === cwk ? ' cur' : '') + (r.todo ? ' todo' : '') + '" data-tap="' + r.tap + '" aria-label="' + (r.m === 1 ? 12 : r.m - 1) + '月に働く分"><em>' + (r.amt ? man1(r.amt) : '') + '</em><i style="height:' + Math.max(4, Math.round(r.amt / Math.max(1, ...rows.map(x => x.amt)) * 100)) + '%"></i><small>' + (r.m === 1 ? 12 : r.m - 1) + '</small></button>').join('') +
    '</span><span class="lg2"><span><i style="background:#34c759"></i>明細で確定</span><span><i style="background:#ff9500"></i>入力した分</span><span><i style="background:#ff3b30"></i>未入力</span><span><i class="lgp"></i>予定</span><span><i class="lgc"></i>今月</span></span>' +
    '<span class="foot2">' + (Y() - 1) + '年12月〜' + Y() + '年11月に働く分が、' + Y() + '年の収入です</span></section>';
  const jobs = JOBS().length;
  h += '<button type="button" class="wg wide sm" data-tap="rates"><span class="wt">' + tile('tag', C.orange) + '<span class="ww"><b>時給表</b><span class="ws">' + jobs + '業務・時給の追加と変更</span></span><span class="chev"></span></span></button></div>';
  return {
    title: '見込み', html: h,
    right: planDirty() ? '<button type="button" class="icon-btn txt strong" data-act="saveplan">保存</button>' : '',
    bind: () => { $('view').querySelectorAll('[data-act]').forEach(el => el.onclick = () => ACT[el.dataset.act]()); const u = $('plan-undo'); if (u) u.onclick = () => { actionSheet([{ label: '変更を破棄', danger: true, run: () => { P = JSON.parse(JSON.stringify(P0)); render(); toast('元に戻しました'); } }]); $('confirm').querySelector('.cf-group').insertAdjacentHTML('afterbegin', '<p class="cf-msg">保存していない予定の変更をすべて元に戻します</p>'); }; }
  };
}
function planMonthView(k) {
  const m = Number(k.slice(5)), pm = m % 12 + 1, r = { k }, snap = JSON.parse(JSON.stringify(P)); let known = JOBS().slice();
  const later = () => planRows().filter(x => x.k > k && inYear(x.k));
  const body = () => { const shown = shownJobs(k), rest = JOBS().filter(q => shown.indexOf(q) < 0), off = isOff(r);
    return '<section class="phead small" id="pm-head">' + planHead() + '</section>' +
    '<div class="list"><div class="cell"><span class="lbl">この月は働く</span><label class="sw"><input type="checkbox" id="pm-on"' + (off ? '' : ' checked') + '><i></i></label></div></div>' +
    (off ? '' : '<h3 class="sh">' + m + '月に働く時間（' + pm + '月支給）</h3><div class="list">' +
      shown.map(q => hrsRow(q, P[k][q], 'data-q="' + esc(q) + '"', yen(rateAt(jobPlace(q), jobName(q), k + '-15')) + '/時')).join('') +
      '<button type="button" class="cell" id="pm-add"><span class="lbl tint">＋ 業務を足す（TGTなど臨時の業務も）</span></button>' + '</div>' +
      (later().length ? '<div class="list" style="margin-top:12px"><button type="button" class="cell" id="pm-all"><span class="lbl">同じ時間を先の月にも入れる</span><span class="chev"></span></button></div>' : ''));
  };
  const changed = () => JSON.stringify(clean(P)) !== JSON.stringify(clean(snap));
  const view = {
    title: () => m + '月に働く分',
    action: '完了', ready: () => true, dirty: changed,
    revert: () => { P = JSON.parse(JSON.stringify(snap)); },
    body,
    bind: () => {
      const b = $('s-body'), upd = () => { $('pm-head').innerHTML = planHead(); };
      const redraw = () => { b.innerHTML = body(); view.bind(); };
      b.querySelectorAll('.stepper button').forEach(x => holdRepeat(x, () => { const q = x.dataset.q; P[k][q] = Math.max(0, (P[k][q] || 0) + Number(x.dataset.d)); x.closest('.cell').querySelector('input').value = P[k][q] || ''; upd(); }));
      b.querySelectorAll('.hrs input').forEach(el => el.oninput = () => { P[k][el.dataset.q] = Math.max(0, Number(el.value) || 0); upd(); });
      const add = $('pm-add'); if (add) add.onclick = () => actionSheet(JOBS().filter(q => shownJobs(k).indexOf(q) < 0 && activeAt(jobPlace(q), jobName(q), k + '-01')).map(q => ({ label: esc(jobName(q)) + '（' + esc(jobPlace(q)) + '）', run: () => { P[k][q] = 0; redraw(); const i = b.querySelector('input[data-q="' + q + '"]'); i && i.focus(); } }))
        .concat(PLACES().map(p => ({ label: '新しい業務を時給表に追加（' + esc(p) + '）', run: () => { known = JOBS().slice(); push(addView(p, true, k + '-01')); } }))));
      const fresh = JOBS().filter(q => known.indexOf(q) < 0);     // 時給表に足した業務は、この月の行にそのまま出す
      if (fresh.length) { fresh.forEach(q => { P[k][q] = P[k][q] || 0; known.push(q); }); return redraw(); }
      const all = $('pm-all'); if (all) all.onclick = () => {
        // 終わりの月を選ぶ。選ぶ前に、年収がどれだけ変わるかを見せる（この月の業務と時間をそのまま入れる）
        const lt = later(), base = planDelta();
        actionSheet(lt.map((x, i) => { const ks = lt.slice(0, i + 1).map(z => z.k), keep = ks.map(z => P[z]);
          ks.forEach(z => P[z] = Object.assign({}, P[k])); const dd = planDelta() - base; ks.forEach((z, j) => P[z] = keep[j]);
          return { label: (i ? (pm + 1 - 12 * (pm === 12)) + '月〜' + (x.m % 12 + 1) + '月支給' : (x.m % 12 + 1) + '月支給') + 'にも入れる（' + (dd >= 0 ? '+' : '−') + yen(Math.abs(dd)).slice(1) + '）', run: () => { ks.forEach(z => P[z] = Object.assign({}, P[k])); upd(); toast((i ? (pm + 1) + '月〜' + (x.m % 12 + 1) + '月支給' : (x.m % 12 + 1) + '月支給') + 'に入れました'); } }; }));
        $('confirm').querySelector('.cf-group').insertAdjacentHTML('afterbegin', '<p class="cf-msg">' + pm + '月支給の時間（' + shownJobs(k).filter(q => P[k][q] > 0).map(q => esc(jobName(q)) + ' ' + P[k][q] + '時間').join('・') + '）で上書きします。ここに無い業務は0時間になります</p>');
      };
      $('pm-on').onchange = e => { if (e.target.checked) { const prev = OFF[k] || P0[k] || {}; Object.keys(prev).forEach(q => P[k][q] = prev[q]); } else { OFF[k] = Object.assign({}, P[k]); Object.keys(P[k]).forEach(q => P[k][q] = 0); } upd(); redraw(); };
    },
    run: () => { closeSheet(); setTimeout(render, 0); },
    onclose: () => render()
  };
  return view;
}
function savePlan() {
  if (!planDirty()) return;
  // 「予定の時間」に、時間のある業務だけを1行ずつ（勤務月・勤務先・業務・時間）。前より行が減った分は空にする
  const rows = []; Object.keys(P).sort().forEach(k => JOBS().concat(Object.keys(P[k]).filter(q => JOBS().indexOf(q) < 0)).forEach(q => { if (P[k][q] > 0) rows.push([k.replace('-', '/') + '/01', jobPlace(q), jobName(q), P[k][q]]); }));
  const total = Math.max(rows.length, S.planN); while (rows.length < total) rows.push(['', '', '', '']);
  return guard(async () => { await putVals("'予定の時間'!A5:D" + (4 + total), rows); P = null; toast('予定を保存しました'); await load(); });
}
function ratesView() {
  return {
    title: () => '時給表',
    body: () => PLACES().map(p => '<h3 class="sh place">' + placeTile(p) + esc(p) + '<button type="button" class="hbtn" data-addjob="' + esc(p) + '">業務を追加</button></h3><div class="list">' + S.opts[p].map(j => '<button type="button" class="cell" data-rate="' + esc(p) + '|' + esc(j) + '">' + jobTile(j) + '<span class="lbl">' + esc(j) + (stopOf(p, j) ? '<small>' + stopOf(p, j).replace(/-0?/g, '/') + 'からやめた</small>' : nextRate(p, j) ? '<small>' + nextRate(p, j).from.replace(/-0?/g, '/') + 'から ' + yen(nextRate(p, j).rate) + '</small>' : '') + '</span><span class="val num' + (stopOf(p, j) && stopOf(p, j) <= ymd(new Date()) ? ' dimv' : '') + '">' + (rateAt(p, j, ymd(new Date())) ? yen(rateAt(p, j, ymd(new Date()))) : stopOf(p, j) ? 'やめた' : '未設定') + '</span><span class="chev"></span></button>').join('') + '</div>').join(''),
    bind: () => {
      $('s-body').querySelectorAll('[data-rate]').forEach(b => b.onclick = () => { const [p, j] = b.dataset.rate.split('|'); push(rateView(p, j)); });
      $('s-body').querySelectorAll('[data-addjob]').forEach(b => b.onclick = () => push(addView(b.dataset.addjob, true)));
    }
  };
}

/* ================= 下から出るシート ================= */
let stack = [], edit = {}, selM = null;
function openSheet(view) { stack = [view]; drawSheet(); $('sheet').hidden = false; $('scrim').hidden = false; requestAnimationFrame(() => requestAnimationFrame(() => { $('sheet').classList.add('on'); $('scrim').classList.add('on'); })); document.body.classList.add('lock'); }
function closeSheet() { $('sheet').classList.remove('on'); $('scrim').classList.remove('on'); document.body.classList.remove('lock'); setTimeout(() => { $('sheet').hidden = true; $('scrim').hidden = true; }, 300); edit = {}; stack = []; LS.del('pending'); }
function push(view) { stack.push(view); drawSheet(); }
function pop() { stack.pop(); drawSheet(); }
const topV = () => stack[stack.length - 1];
function drawSheet() {
  const v = topV(); if (!v) return;
  const back = stack.length > 1;
  const view = !v.action;                                   // 見るだけのシートは右上に「完了」だけ
  $('s-left').innerHTML = back ? '<span class="chev back" aria-hidden="true"></span>戻る' : view ? '' : 'キャンセル';
  $('s-title').textContent = v.title();
  $('s-right').textContent = view ? (back ? '' : '完了') : v.action;
  $('s-right').hidden = view && back;
  $('s-body').innerHTML = v.body();
  $('s-body').scrollTop = 0;
  v.bind && v.bind();
  refreshButtons();
}
$('s-left').onclick = () => { if (stack.length > 1) return pop(); if (dirty()) return askDiscard(); closeSheet(); };
function askDiscard() { actionSheet([{ label: '変更を破棄', danger: true, run: () => { const v = topV(); v && v.revert && v.revert(); closeSheet(); } }]); $('confirm').querySelector('.cf-group').insertAdjacentHTML('afterbegin', '<p class="cf-msg">保存していない変更があります</p>'); $('confirm').querySelector('.cancel').textContent = '編集を続ける'; }
$('scrim').onclick = () => { if (dirty()) return askDiscard(); const v = topV(), f = v && v.onclose; closeSheet(); f && setTimeout(f, 0); };
$('s-right').onclick = () => { const v = topV(); if (!v) return; if (!v.action) { const f = v.onclose; closeSheet(); f && setTimeout(f, 0); return; } if (v.run && !$('s-right').disabled) v.run(); };
function refreshButtons() { const v = topV(); if (!v || !S) return; if (!v.action) { $('s-right').disabled = false; return; } $('s-right').disabled = busyN > 0 || (v.ready ? !v.ready() : false); }
async function guard(fn) { // 保存の共通処理：ログインが切れていたら、入れた内容を残したままログインし直す
  busy(true);
  try { await fn(); }
  catch (e) {
    if (e && e.code === 'auth') { if ($('sheet') && !$('sheet').hidden) LS.set('pending', { m: selM, edit }); return relogin(); }
    toast(errText(e));
  } finally { busy(false); }
}

/* ---------- 1か月の画面 ---------- */
const curMo = () => monthOf(selM);
function curH(p) { const mo = curMo(); return edit[p] || recorded(p, periodForPay(p, mo.y, mo.m)); }
function setH(p, j, v) { const c = Object.assign({}, curH(p)); c[j] = Math.max(0, r2(v)); edit[p] = c; }
function changedPlaces() {
  const mo = curMo();
  return Object.keys(edit).filter(p => { const rec = recorded(p, periodForPay(p, mo.y, mo.m)), e = edit[p]; return [...new Set(Object.keys(rec).concat(Object.keys(e)))].some(j => (rec[j] || 0) !== (e[j] || 0)); });
}
const dirty = () => { const v = topV(); if (v && v.dirty) return v.dirty(); return !!S && stack.length > 0 && changedPlaces().length > 0; };
function openMonth(m, keep) { selM = m; edit = keep || {}; openSheet(monthView()); }
function monthView() {
  return {
    title: () => workMonth(curMo().m) + '月の勤務（' + curMo().m + '月支給）',
    action: '保存',
    ready: () => dirty(),
    body: () => {
      const mo = curMo();
      let h = '<div class="sum col"><span class="row"><span class="lbl">' + mo.m + '月支給・入力した分</span><b class="num" id="m-amt">' + yen(liveAmt()) + '</b></span>' +
        (Math.abs(mo.total - liveAmt()) > 1 && PLACES().some(p => periodForPay(p, mo.y, mo.m).end >= ymd(new Date())) ? '<small>見込み ' + yen(mo.total) + '（締め日前の分は予定で計算）</small>' : '') + '</div>';
      PLACES().forEach(p => {
        const per = periodForPay(p, mo.y, mo.m), rec = recorded(p, per), c = curH(p), q = esc(p);
        const jobs = S.opts[p].filter(j => activeAt(p, j, per.start) || rec[j]); Object.keys(rec).forEach(j => jobs.indexOf(j) < 0 && jobs.push(j));
        const pay = S.pays.find(x => x.place === p && x.ym && x.ym[0] === mo.y && x.ym[1] === mo.m);
        h += '<h3 class="sh place">' + placeTile(p) + q + '<small class="per">' + md(per.start) + '〜' + md(per.end) + '</small>' + (p === 'ナガセ' ? '<button type="button" class="hbtn" data-go="paste" data-p="' + q + '">勤務表から貼り付け</button>' : '') + '</h3><div class="list">';
        jobs.forEach((j, i) => {
          const v = c[j] || 0, J = esc(j);
          h += '<div class="cell job">' + jobTile(j) + '<span class="lbl">' + J + '<small>' + (rateAt(p, j, per.end) ? yen(rateAt(p, j, per.end)) + '/時' : '時給なし') + '</small></span>' +
            '<label class="hrs"><input type="number" inputmode="decimal" step="0.25" min="0" data-p="' + q + '" data-j="' + J + '" value="' + (v || '') + '" placeholder="0" aria-label="' + J + 'の時間"><span>時間</span></label>' +
            '<span class="stepper"><button type="button" data-p="' + q + '" data-j="' + J + '" data-d="-1" aria-label="' + J + 'を1時間減らす">−</button><i></i><button type="button" data-p="' + q + '" data-j="' + J + '" data-d="1" aria-label="' + J + 'を1時間増やす">＋</button></span></div>';
        });

        h += '</div><p class="foot" id="f-' + q + '">' + footText(p) + '</p>';
      });
      return h;
    },
    bind: () => {
      const b = $('s-body');
      b.querySelectorAll('.stepper button').forEach(x => x.onclick = () => { const { p, j, d } = x.dataset; setH(p, j, (curH(p)[j] || 0) + Number(d)); x.closest('.cell').querySelector('input').value = curH(p)[j] || ''; afterEdit(p); });
      b.querySelectorAll('.hrs input').forEach(i => i.oninput = () => { setH(i.dataset.p, i.dataset.j, Number(i.value) || 0); afterEdit(i.dataset.p); });
      b.querySelectorAll('[data-go]').forEach(x => x.onclick = () => push({ add: addView, paste: pasteView, pay: payView }[x.dataset.go](x.dataset.p)));
    },
    run: saveMonth
  };
}
function footText(p) {
  const c = curH(p), hrs = Object.values(c).reduce((a, v) => a + (v || 0), 0), amt = Object.keys(c).reduce((a, j) => a + (c[j] || 0) * rateOf(p, j), 0);
  const mo = curMo(), extra = mo ? extraOf(mo, p) : 0;
  const ex = mo ? S.extras.filter(x => x.place === p && x.ym[0] === mo.y && x.ym[1] === mo.m) : [];
  const what = ex.length ? ex.map(x => (x.note || '').split('。')[0]).filter(Boolean).join('・') : '';
  return (hrs ? '合計 ' + r2(hrs) + '時間' : '') + (extra > 1 ? '・ほかに ' + yen(extra) + (what ? '（' + what + '）' : '') : '');
}
function afterEdit(p) { const f = $('f-' + p); if (f) f.textContent = footText(p); const m = $('m-amt'); if (m) m.textContent = yen(liveAmt()); refreshButtons(); }
// 入れている時間（未保存を含む）×時給＋明細・その他の見込み
function liveAmt() { const mo = curMo(); return PLACES().reduce((s, p) => { const per = periodForPay(p, mo.y, mo.m), c = curH(p);
  return s + Math.round(Object.keys(c).reduce((t, j) => t + (c[j] || 0) * rateAt(p, j, per.end), 0)) + Math.max(0, extraOf(mo, p)); }, 0); }
function extraOf(mo, p) { if (isMix(mo, p) || placeSt(mo, p) === 'plan') return 0; const per = periodForPay(p, mo.y, mo.m);
  return amountOf(mo, p) - Math.round(Object.entries(recorded(p, per)).reduce((s, [j, h]) => s + h * rateAt(p, j, per.end), 0)); }
function saveMonth() {
  const ch = changedPlaces(); if (!ch.length) return;
  const mo = curMo(), E = JSON.parse(JSON.stringify(edit));
  return guard(async () => {
    const raw = upto(await get("'勤務記録'!A5:D1000")).map(r => [key(r[0]), r[1] || '', r[2] || '', num(r[3])]);
    let rows = raw.slice();
    ch.forEach(p => {
      const per = periodForPay(p, mo.y, mo.m);
      rows = rows.filter(r => !(r[1] === p && r[0] >= per.start && r[0] <= per.end));
      Object.keys(E[p]).forEach(j => { if (E[p][j] > 0) rows.push([per.end, p, j, E[p][j]]); });
    });
    rows.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    const total = Math.max(rows.length, raw.length), vals = rows.map(r => [r[0].replace(/-/g, '/'), r[1], r[2], r[3]]);
    while (vals.length < total) vals.push(['', '', '', '']);
    if (total) await putVals("'勤務記録'!A" + FIRST + ':D' + (FIRST + total - 1), vals);
    closeSheet(); toast(workMonth(mo.m) + '月の勤務を保存しました');
    await load();
  });
}

/* ---------- 業務を追加・時給を変える（設定の時給表に1行足す） ---------- */
async function addRateRow(p, j, rate, from, note) {
  const n = upto(await get("'設定'!A6:A21")).length;
  if (n >= 16) throw { message: '時給表がいっぱいです（16行）。スプレッドシートの「設定」で整理してください' };
  await putVals("'設定'!A" + (6 + n) + ':E' + (6 + n), [[p, j, rate, from.replace(/-/g, '/'), note]]);
}
function addView(p, standalone, fromDay) {
  const from = () => fromDay || (selM && !standalone ? periodForPay(p, curMo().y, curMo().m).start : ymd(new Date()));
  return {
    title: () => '業務を追加',
    action: '追加',
    ready: () => !!($('a-name') && $('a-name').value.trim() && Number($('a-rate').value) > 0 && $('a-from').value),
    body: () => '<h3 class="sh place">' + placeTile(p) + esc(p) + '</h3><div class="list plain">' +
      '<label class="cell field"><span class="lbl">業務名</span><input type="text" id="a-name" placeholder="例：家庭教師" enterkeyhint="next" autocomplete="off"></label>' +
      '<label class="cell field"><span class="lbl">時給</span><input type="number" id="a-rate" inputmode="numeric" placeholder="例：2350"><span class="unit">円</span></label>' +
      '<label class="cell field"><span class="lbl">いつの勤務から</span><input type="date" id="a-from" value="' + from() + '"></label></div>' +
      '',
    bind: () => { ['a-name', 'a-rate', 'a-from'].forEach(id => $(id).oninput = refreshButtons); setTimeout(() => $('a-name').focus(), 350); },
    run: () => {
      const name = $('a-name').value.trim(), rate = Number($('a-rate').value), f = $('a-from').value;
      if ((S.opts[p] || []).indexOf(name) >= 0) return toast('「' + name + '」はもうあります');
      const keep = JSON.parse(JSON.stringify(edit));
      return guard(async () => {
        await addRateRow(p, name, rate, f, 'アプリで追加');
        await load();
        toast('「' + name + '」を追加しました');
        if (standalone && stack.length < 2) closeSheet(); else { if (!standalone) edit = keep; pop(); }
      });
    }
  };
}
function rateView(p, j, fromDay) {
  return {
    title: () => j,
    body: () => {
      const h = (S.hist[p + '|' + j] || []).slice().sort((a, b) => a.from < b.from ? 1 : -1), st = stopOf(p, j);
      return '<h3 class="sh place">' + jobTile(j) + esc(p) + '・' + esc(j) + '</h3>' +
        '<h3 class="sh">これまでの時給（押すと直す・消す）</h3><div class="list">' + h.map(x => '<button type="button" class="cell" data-hist="' + x.row + '"><span class="lbl">' + (x.from ? x.from.replace(/-0?/g, '/') + 'から' : '最初から') + (x.from > ymd(new Date()) ? '<small>これから</small>' : '') + '</span><span class="val num">' + (x.stop ? 'やめた' : yen(x.rate)) + '</span><span class="chev"></span></button>').join('') +
        '<button type="button" class="cell" id="r-new"><span class="lbl tint">＋ 時給が変わった（昇給など）</span></button></div>' +
        '<div class="list" style="margin-top:28px">' + (st ? '' : '<button type="button" class="cell" id="r-stop"><span class="lbl">この業務をやめる<small>これからの入力に出さない。これまでの分は残る</small></span><span class="chev"></span></button>') + '</div>' +
        '<div class="list" style="margin-top:28px"><button type="button" class="cell danger" id="r-drop">時給表から完全に消す</button></div>';
    },
    bind: () => {
      $('s-body').querySelectorAll('[data-hist]').forEach(b => b.onclick = () => { const x = (S.hist[p + '|' + j] || []).find(y => y.row === Number(b.dataset.hist)); x && push(histView(p, j, x)); });
      $('r-new').onclick = () => push(changeView(p, j, fromDay));
      const sb = $('r-stop'); if (sb) sb.onclick = () => push(stopView(p, j));
      $('r-drop').onclick = () => { const hrs = r2(S.works.filter(w => w.place === p && w.job === j).reduce((s, w) => s + w.hours, 0));
        actionSheet([{ label: '完全に消す', danger: true, run: () => dropJob(p, j) }]);
        $('confirm').querySelector('.cf-group').insertAdjacentHTML('afterbegin', '<p class="cf-msg">' + esc(j) + 'の時給をすべて消します。' + (hrs ? esc(j) + 'で入れた勤務（' + hrs + '時間）は0円になります。もうやらないだけなら「この業務をやめる」を使ってください' : '入れた勤務はありません') + '</p>'); };
    }
  };
}
function changeView(p, j, fromDay) {
  return {
    title: () => '時給が変わった',
    action: '追加',
    ready: () => !!($('r-rate') && Number($('r-rate').value) > 0 && $('r-from').value),
    body: () => '<h3 class="sh place">' + jobTile(j) + esc(p) + '・' + esc(j) + '</h3><div class="list plain">' +
      '<label class="cell field"><span class="lbl">新しい時給</span><input type="number" id="r-rate" inputmode="numeric" placeholder="例：' + (rateOf(p, j) + 50) + '"><span class="unit">円</span></label>' +
      '<label class="cell field"><span class="lbl">いつの勤務から</span><input type="date" id="r-from" value="' + (fromDay || ymd(new Date())) + '"></label></div>' +
      '<p class="foot">この日より前の勤務は、今の時給（' + yen(rateOf(p, j)) + '）のまま計算します</p>',
    bind: () => { ['r-rate', 'r-from'].forEach(id => $(id).oninput = refreshButtons); setTimeout(() => $('r-rate').focus(), 350); },
    run: () => guard(async () => { await addRateRow(p, j, Number($('r-rate').value), $('r-from').value, 'アプリで変更'); await load(); pop(); toast(j + 'の時給を足しました'); })
  };
}
function stopView(p, j) {
  const n = new Date(), next = n.getFullYear() + '-' + pad2(n.getMonth() + 2 > 12 ? 1 : n.getMonth() + 2) + '-01';
  return {
    title: () => j + 'をやめる',
    action: 'やめる',
    ready: () => !!($('s-from') && $('s-from').value),
    body: () => '<h3 class="sh place">' + jobTile(j) + esc(p) + '・' + esc(j) + '</h3><div class="list plain">' +
      '<label class="cell field"><span class="lbl">いつの勤務から出さない</span><input type="date" id="s-from" value="' + (n.getMonth() === 11 ? (n.getFullYear() + 1) + '-01-01' : next) + '"></label></div>' +
      '<p class="foot">この日からの勤務と予定の入力に出なくなります。これまでの時給と勤務はそのまま残ります。あとで「やめた」の行を消せば戻せます</p>',
    bind: () => { $('s-from').oninput = refreshButtons; },
    run: () => guard(async () => { await addRateRow(p, j, 0, $('s-from').value, 'やめた'); await load(); pop(); toast(j + 'をやめる日を入れました'); })
  };
}
// 業務の時給をすべて消して、下の行を詰める
function dropJob(p, j) {
  return guard(async () => {
    const rows = (await getRaw("'設定'!A6:E21")).map(r => [0, 1, 2, 3, 4].map(i => r[i] == null ? '' : r[i])).filter(r => r[0] !== '' && !(r[0] === p && r[1] === j));
    while (rows.length < 16) rows.push(['', '', '', '', '']);
    await putVals("'設定'!A6:E21", rows);
    await load(); pop(); toast(j + 'を時給表から消しました');
  });
}
// これまでの時給の1行を直す・消す（勤務記録の金額はスプシがこの表から計算し直す）
function histView(p, j, x) {
  const only = (S.hist[p + '|' + j] || []).filter(y => !y.stop).length === 1 && !x.stop;
  return {
    title: () => x.stop ? 'やめた日' : '時給を直す',
    action: '保存',
    ready: () => !!($('h-rate') && (x.stop || Number($('h-rate').value) > 0) && (Number($('h-rate').value) !== x.rate || $('h-from').value !== (x.from || ''))),
    body: () => '<h3 class="sh place">' + jobTile(j) + esc(p) + '・' + esc(j) + '</h3><div class="list plain">' +
      (x.stop ? '<input type="hidden" id="h-rate" value="0">' : '<label class="cell field"><span class="lbl">時給</span><input type="number" id="h-rate" inputmode="numeric" value="' + x.rate + '"><span class="unit">円</span></label>') +
      '<label class="cell field"><span class="lbl">いつの勤務から</span><input type="date" id="h-from" value="' + (x.from || '') + '"></label></div>' +
      '<p class="foot">直すと、この時給で計算していた勤務の金額も変わります</p>' +
      (only ? '<p class="foot">業務をやめる・消すときは、前の画面から</p>' : '<div class="list" style="margin-top:24px"><button type="button" class="cell danger" id="h-del">' + (x.stop ? 'やめるのを取り消す' : 'この時給を消す') + '</button></div>'),
    bind: () => {
      ['h-rate', 'h-from'].forEach(id => $(id).oninput = refreshButtons);
      const hd = $('h-del'); if (hd) hd.onclick = () => { actionSheet([{ label: only ? '業務ごと消す' : '消す', danger: true, run: () => delRateRow(x.row, j, only) }]);
        $('confirm').querySelector('.cf-group').insertAdjacentHTML('afterbegin', '<p class="cf-msg">' + (only ? esc(j) + 'の時給がなくなり、計画・勤務の入力にも出なくなります' + (S.works.some(w => w.place === p && w.job === j && w.hours > 0) ? '。' + esc(j) + 'で入れた勤務（' + r2(S.works.filter(w => w.place === p && w.job === j).reduce((s, w) => s + w.hours, 0)) + '時間）は0円になります' : '') : (x.from ? x.from.replace(/-/g, '/') + 'からの ' : '') + yen(x.rate) + ' を消します。その期間は前の時給で計算します') + '</p>'); };
    },
    run: () => guard(async () => { await putVals("'設定'!C" + x.row + ':D' + x.row, [[Number($('h-rate').value), $('h-from').value.replace(/-/g, '/')]]); await load(); pop(); toast(j + 'の時給を直しました'); })
  };
}
// 時給表の行を消して、下の行を詰める（スプシの式が参照する範囲 A6:E21 の中だけ）
function delRateRow(row, j, only) {
  return guard(async () => {
    const rows = (await getRaw("'設定'!A6:E21")).map(r => [0, 1, 2, 3, 4].map(i => r[i] == null ? '' : r[i]));
    while (rows.length < 16) rows.push(['', '', '', '', '']);
    rows.splice(row - 6, 1); rows.push(['', '', '', '', '']);
    await putVals("'設定'!A6:E21", rows);
    await load(); pop(); if (only && stack.length > 1) pop(); toast(j + 'の時給を消しました');
  });
}

/* ---------- 勤務表から貼り付け ---------- */
function pasteView(p) {
  return {
    title: () => '勤務表から貼り付け',
    action: '入れる',
    ready: () => !!($('pt') && parseTable(p, $('pt').value).sum),
    body: () => '<div class="list"><label class="cell area"><textarea id="pt" rows="8" placeholder="勤怠の表（日付と業務ごとの時間）をそのまま貼り付け"></textarea></label></div><p class="foot" id="pt-f">業務ごとに合計して入れます</p>',
    bind: () => { $('pt').oninput = () => { const r = parseTable(p, $('pt').value); $('pt-f').textContent = r.msg; $('pt-f').className = 'foot' + (r.sum || !$('pt').value.trim() ? '' : ' bad'); refreshButtons(); }; setTimeout(() => $('pt').focus(), 350); },
    run: () => { const r = parseTable(p, $('pt').value); if (!r.sum) return; selM = r.m; edit = {}; edit[p] = r.sum; stack = [monthView()]; drawSheet(); toast(r.msg); }
  };
}
function parseTable(p, txt) {
  const jobs = S.opts[p] || [], tok = txt.trim().split(/[\s,\t]+/).filter(Boolean), isD = t => /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}$/.test(t), first = tok.findIndex(isD);
  if (!txt.trim()) return { msg: '業務ごとに合計して入れます' };
  if (first < 0) return { msg: '日付（2026-12-01 の形）が見つかりません' };
  const cols = tok.slice(0, first).filter(t => !/^[（(]?時間[）)]?$/.test(t) && t !== '合計').map(h => { const n = h.replace(/^\d+\s*[:：]\s*/, ''); return { raw: n, job: jobs.find(j => j === n) || jobs.find(j => j.indexOf(n) === 0 || n.indexOf(j) === 0) || null }; });
  if (!cols.length) return { msg: '業務名の行が見つかりません' };
  const sum = {}, dates = [];
  for (let i = first; i < tok.length; i++) {
    if (!isD(tok[i])) continue; dates.push(key(tok[i]));
    const v = []; let k = i + 1;
    while (k < tok.length && !isD(tok[k]) && tok[k] !== '合計' && v.length < cols.length) { if (!isNaN(Number(tok[k]))) v.push(Number(tok[k])); k++; }
    cols.forEach((c, ci) => { if (c.job && v[ci] > 0) sum[c.job] = r2((sum[c.job] || 0) + v[ci]); });
  }
  if (!Object.keys(sum).length) return { msg: '取り込める時間がありません' };
  dates.sort();
  const [yy, mm] = payOfDate(p, dates[dates.length - 1]);
  if (!S.months.some(mo => mo.y === yy && mo.m === mm)) return { msg: 'この表は ' + yy + '年' + mm + '月支給の分で、このシートの年ではありません' };
  const skip = cols.filter(c => !c.job).map(c => c.raw);
  return { sum, m: mm, msg: dates.length + '日分 → ' + mm + '月の支給：' + Object.keys(sum).map(j => j + ' ' + sum[j] + '時間').join('・') + (skip.length ? '（' + skip.join('・') + 'は業務にないので除く）' : '') };
}

/* ---------- 明細 ---------- */
function payView(p) {
  // 明細の欄：支給されたもの／引かれたもの。総支給額と差引支給額は計算で出す
  const PAY = [['salary', '給与', '時給で働いた分の給与'], ['fee', '報酬', '明細に「報酬」「業務委託」とあるもの'], ['commute', '交通費・精算', '通勤手当・Claudeの料金など、立て替えて戻ってくるもの。税金とラインの計算には入らない']];
  const DED = [['taxS', '所得税（給与）', ''], ['taxF', '所得税（報酬）', '']];
  const F = PAY.concat(DED), val = k => Number($('p-' + k).value) || 0;
  const gross = () => PAY.reduce((s, [k]) => s + val(k), 0), net = () => gross() - DED.reduce((s, [k]) => s + val(k), 0);
  let guess = false;
  const field = r => ([k, l, hint]) => '<label class="cell field"><span class="lbl">' + l + (hint ? '<small>' + hint + '</small>' : '') + '</span><input type="number" inputmode="numeric" id="p-' + k + '" value="' + (r[k] || '') + '" placeholder="0"><span class="unit">円</span></label>';
  return {
    title: () => '給与明細（' + p + '）',
    action: '保存',
    ready: () => guess || F.some(([k]) => $('p-' + k) && $('p-' + k).value !== ''),
    body: () => {
      const mo = curMo(), saved = S.pays.find(x => x.place === p && x.ym && x.ym[0] === mo.y && x.ym[1] === mo.m);
      // まだ入れていない明細は、勤務時間×時給と前回の交通費・所得税で先に埋めておく（違う所だけ直せばよい）
      const last = S.pays.filter(x => x.place === p).slice(-1)[0] || {};
      const r = saved || { salary: Math.round(recAmount(mo, p)), commute: last.commute || '', taxS: last.taxS || '', taxF: last.taxF || '' };
      guess = !saved;
      return (guess ? '<div class="msg info">' + ic('pencil') + '<span>勤務時間と前回の明細から先に入れてあります。手元の明細と違う所だけ直してください。</span></div>' : '') +
        '<h3 class="sh place">' + placeTile(p) + mo.m + '月支給分</h3>' +
        '<h3 class="sh">支給されたもの</h3><div class="list plain">' + PAY.map(field(r)).join('') + '<div class="cell"><span class="lbl">総支給額</span><span class="val strong num" id="p-gross">' + yen((r.salary || 0) + (r.fee || 0) + (r.commute || 0)) + '</span></div></div>' +
        '<h3 class="sh">引かれたもの</h3><div class="list plain">' + DED.map(field(r)).join('') + '</div>' +
        '<div class="list plain" style="margin-top:16px"><div class="cell"><span class="lbl">差引支給額（振り込まれる額）</span><span class="val strong num" id="p-net">' + yen(r.net != null ? r.net : (+r.salary || 0) + (+r.fee || 0) + (+r.commute || 0) - (+r.taxS || 0) - (+r.taxF || 0)) + '</span></div></div>' +
        (saved ? '<div class="list" style="margin-top:32px"><button type="button" class="cell danger" id="p-del">この明細を消す</button></div>' : '');
    },
    bind: () => {
      F.forEach(([k]) => $('p-' + k).oninput = () => { $('p-gross').textContent = yen(gross()); $('p-net').textContent = yen(net()); refreshButtons(); });
      const d = $('p-del'); if (d) d.onclick = () => { const mo = curMo();
        actionSheet([{ label: '消す', danger: true, run: () => guard(async () => {
          // 行を消して下を詰める（空いた行があると、その下の明細が読まれなくなるため）
          const rows = (await getRaw("'給与明細'!A5:H300")).filter(r => r && r[0] !== '' && r[0] != null), i = rows.findIndex(r => { const q = serialYm(r[0]); return q && q[0] === mo.y && q[1] === mo.m && r[1] === p; });
          if (i < 0) return; const n = rows.length; rows.splice(i, 1); rows.push(['', '', '', '', '', '', '', '']);
          await putVals("'給与明細'!A5:H" + (4 + n), rows.map(r => [0, 1, 2, 3, 4, 5, 6, 7].map(c => r[c] == null ? '' : r[c])));
          await load(); stack.length > 1 ? pop() : closeSheet(); toast(mo.m + '月支給（' + p + '）の明細を消しました');
        }) }]);
        $('confirm').querySelector('.cf-group').insertAdjacentHTML('afterbegin', '<p class="cf-msg">' + mo.m + '月支給（' + esc(p) + '）の明細を消します。その月は勤務時間からの計算に戻ります</p>'); };
    },
    run: () => {
      const mo = curMo(), v = k => $('p-' + k).value === '' ? '' : Number($('p-' + k).value), keep = JSON.parse(JSON.stringify(edit));
      return guard(async () => {
        const a = upto(await get("'給与明細'!A5:B300"));
        const i = a.findIndex(r => { const q = ym(r[0]); return q && q[0] === mo.y && q[1] === mo.m && r[1] === p; });
        const row = FIRST + (i < 0 ? a.length : i);
        await putVals("'給与明細'!A" + row + ':H' + row, [[mo.y + '/' + pad2(mo.m) + '/01', p, v('salary'), v('fee'), v('commute'), v('taxS'), v('taxF'), net()]]);
        const per = periodForPay(p, mo.y, mo.m), rec = recorded(p, per), calc = Object.keys(rec).reduce((s, j) => s + rec[j] * rateOf(p, j), 0), diff = (Number(v('salary')) || 0) + (Number(v('fee')) || 0) - calc;
        await load(); edit = keep; stack.length > 1 ? pop() : closeSheet();
        toast(calc && Math.abs(diff) >= 100 ? '保存しました。勤務×時給より ' + yen(Math.abs(diff)) + (diff > 0 ? ' 多い' : ' 少ない') + 'です' : '給与明細を保存しました');
      });
    }
  };
}

/* ================= 起動 ================= */
function needLogin(text) {
  $('login').hidden = false;
  if (!CFG.clientId || /ここに/.test(CFG.clientId)) { $('login-msg').textContent = 'config.js にクライアントIDがまだ入っていません。設置の手順どおりに入れてください。'; $('login-btn').hidden = true; return; }
  if (text) $('login-msg').textContent = text;
  $('login-btn').onclick = () => signIn(false);
}
(async () => {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  if (window.BAITO_MOCK) { await load(); return; }
  takeRedirect();
  if (!token()) {
    if (LS.get('signed') && !authError) return signIn(true);          // 前にログインしていれば、黙ってログインし直す
    return needLogin(authError && authError !== 'access_denied' ? 'もう一度ログインしてください。' : '');
  }
  const c = LS.get('cache');                                         // まず前回の内容を出してから、最新を読み込む
  if (c && c.raw && c.raw.length === RANGES.length) { try { S = build(c.raw); updated = new Date(c.at); render(); } catch (e) { S = null; } }
  await load();
  const pend = LS.get('pending');                                    // ログインし直す前に入れていた内容を戻す
  if (pend && pend.m && S) { LS.del('pending'); openMonth(pend.m, pend.edit); toast('入れていた内容を戻しました。保存を押してください'); }
  const pp = LS.get('pendingPlan');
  if (pp && S) { LS.del('pendingPlan'); P0 = JSON.parse(JSON.stringify(S.plan)); P = pp; tab = 'plan'; LS.set('tab', tab); render(); toast('計画の変更を戻しました。予定を保存を押してください'); }
})();
addEventListener('online', () => S && load());
// ホーム画面から開き直したとき（アプリは裏で開いたまま）：ログインが切れそうなら、入れかけが無いときだけ先に入り直す
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || window.BAITO_MOCK || !LS.get('signed')) return;
  const editing = ($('sheet') && !$('sheet').hidden) || planDirty();
  if (renewSoon() && !editing) return signIn(true);
  if (S && !editing) load();
});
