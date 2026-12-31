// iPhoneの標準アイコン（SF Symbols）に似せた線のアイコン。24×24
const ICON = {
  house: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  yen: '<circle cx="12" cy="12" r="9"/><path d="m8.5 6.5 3.5 5.5 3.5-5.5M12 12v5.5M8.8 12.5h6.4M8.8 15h6.4"/>',
  gear: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  refresh: '<path d="M20 11.5a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  building: '<path d="M2.5 21h19"/><path d="M4.5 21V5.5L12 3v18"/><path d="M12 9l7.5 2.5V21"/><path d="M7.5 8h1.5M7.5 12h1.5M7.5 16h1.5M15 14.5h1.5M15 18h1.5"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12.5h18"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 11h6M9 15h4"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cap: '<path d="M2 9.5 12 5l10 4.5-10 4.5z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5M22 9.5V15"/>',
  idcard: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16a3.4 3.4 0 0 1 6.4 0M14 10h4M14 13.5h4"/>',
  receipt: '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  hall: '<path d="M3 21h18M4 10h16M12 3 3.5 8h17z"/><path d="M6 10v8M10 10v8M14 10v8M18 10v8"/>',
  cross: '<path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z"/>',
  wallet: '<path d="M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6"/><circle cx="16.5" cy="14" r="1" fill="currentColor"/>',
  back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 15h18M9.5 4v16"/>',
  account: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/><path d="M6.7 18.3a6 6 0 0 1 10.6 0"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 16l-4-4 4-4M5 12h11"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.3" fill="currentColor"/>',
  warn: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.3v.2"/>',
  more: '<circle cx="12" cy="12" r="9.5"/><circle cx="7.5" cy="12" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="16.5" cy="12" r="1.1" fill="currentColor"/>',
  wifi: '<path d="M2 8.5a15 15 0 0 1 20 0M5.5 12.3a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19.3" r=".8" fill="currentColor"/><path d="M3 3l18 18"/>'
};
function ic(name, cls) {
  return '<svg class="' + (cls || 'i') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[name] || ICON.briefcase) + '</svg>';
}
// 設定アプリと同じ「色つきの角丸に白いアイコン」
function tile(name, color) { return '<span class="tile" style="background:' + color + '">' + ic(name) + '</span>'; }

const C = { blue: '#007aff', green: '#34c759', orange: '#ff9500', red: '#ff3b30', purple: '#af52de', indigo: '#5856d6', teal: '#30b0c7', pink: '#ff2d55', gray: '#8e8e93', yellow: '#f5b400', brown: '#a2845e' };
// 勤務先・業務・判定ラインの名前からアイコンを選ぶ（新しい業務も自動で決まる）
function placeTile(p) { return tile('building', /ナガセ|東進/.test(p) ? C.orange : C.blue); }
function jobTile(j) {
  const m = [[/担任/, 'person', C.blue], [/助手/, 'people', C.teal], [/総研/, 'chart', C.indigo], [/模試/, 'doc', C.green], [/TGT|演習/, 'target', C.pink]].find(x => x[0].test(j));
  if (m) return tile(m[1], m[2]);
  const pal = [C.purple, C.brown, C.yellow, C.red, C.teal]; let h = 0; for (const ch of j) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return tile('briefcase', pal[h % pal.length]);
}
function lineShort(n) {
  const m = [[/所得税/, '所得税'], [/健康保険/, '健康保険の扶養'], [/親|特定親族/, '親の扶養控除'], [/JASSO/, 'JASSO（大学院）'], [/勤労学生/, '勤労学生控除']].find(x => x[0].test(n));
  return m ? m[1] : n;
}
function lineTile(n) {
  const m = [[/所得税/, 'receipt', C.red], [/健康保険/, 'cross', C.teal], [/親|扶養|特定親族/, 'people', C.orange], [/JASSO|奨学/, 'cap', C.indigo], [/勤労学生/, 'idcard', C.green]].find(x => x[0].test(n));
  return m ? tile(m[1], m[2]) : tile('warn', C.gray);
}
