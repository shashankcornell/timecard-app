// Saved cards stay in this browser on this phone.
const KEY = 'timecards.v1';
export const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
export const store = list => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };

export function csv(cards, { clock, dateOf, minutes }, sep = ',') {
  // a leading = + - @ would run as a formula when the file is opened in a spreadsheet
  const q = v => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return /[",\t\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['Name', 'Week starting', 'Date', 'In', 'Out', 'Hours', 'Pay per hour', 'Card total hours', 'Card total pay']];
  for (const c of cards) c.shifts.forEach((s, i) => rows.push([c.name, c.week, dateOf(c.week, s.day), clock(s.start), clock(s.end), (minutes(s) / 60).toFixed(2),
    c.rate || '', i ? '' : (c.mins / 60).toFixed(2), i || c.pay == null ? '' : c.pay.toFixed(2)]));
  return '\ufeff' + rows.map(r => r.map(q).join(sep)).join('\r\n');
}
