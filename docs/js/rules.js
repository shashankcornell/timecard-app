// Turns the raw text of each punch into dates and times, pairs them into shifts
// and marks everything a person has to check.
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAY = 864e5;
const day = (y, m, d) => Date.UTC(y, m, d);           // dates are handled as whole UTC days, so no time zone can shift them
export const iso = t => new Date(t).toISOString().slice(0, 10);
export const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return day(y, m - 1, d); };
export const weekdayOf = t => (new Date(t).getUTCDay() + 6) % 7; // Monday = 0

export function parse(raw) {
  let t = raw.toUpperCase().replace(/[^A-Z0-9:.]/g, ''), date = null;
  // a stamped date looks like 26DEC21; forgive one misread letter in the month
  let best = null;
  for (let i = 0; i + 5 <= t.length && i <= 5; i++) {
    const mon = t.slice(i, i + 3), dd = t.slice(i + 3, i + 5).replace(/O/g, '0').replace(/[IL]/g, '1');
    if (!/^\d\d$/.test(dd) || +dd < 1 || +dd > 31) continue;
    MONTHS.forEach((M, m) => {
      const hit = [...M].filter((c, k) => c === mon[k]).length;
      if (hit >= 2 && (!best || hit > best.hit)) best = { hit, m, d: +dd, end: i + 5, yy: t.slice(0, i).match(/\d\d$/)?.[0] };
    });
  }
  // two months one letter apart (JUN/JUL, MAR/MAY) are only trusted when all three letters match
  if (best) { date = { m: best.m, d: best.d, sure: best.hit === 3, yy: best.yy }; t = t.slice(best.end); }
  const k = t.replace(/\./g, ':').match(/(?:^|\D)(1[0-2]|[1-9]):{1,2}([0-5O][\dO])([AP0D])[MNH0]?/);
  const time = k ? ((+k[1] % 12) + (k[3] === 'A' ? 0 : 12)) * 60 + +k[2].replace(/O/g, '0') : null;
  // digits readable but AM/PM not: remember them so the likely half of the day can be suggested
  const h = !k && t.replace(/\./g, ':').match(/(?:^|\D)(1[0-2]|[1-9]):{1,2}([0-5]\d)/);
  return { date, time, half: h ? (+h[1] % 12) * 60 + +h[2] : null };
}

// 1 when both readings give the same full date and time, down to 0 when there is nothing usable.
export function judge(texts) {
  if (texts.some(t => /^\W*[O0]FF\W*$/i.test(t))) return 1;
  const [a, b] = texts.map(parse), same = a.time != null && a.time === b.time;
  const dated = a.date?.sure && b.date?.sure && a.date.d === b.date.d && a.date.m === b.date.m;
  if (same && dated) return 1;
  if (dated && a.half != null && a.half === b.half) return 0.8; // only AM/PM is missing: a person settles that
  return (same ? 0.5 : a.time != null || b.time != null ? 0.3 : 0) + (a.date || b.date ? 0.2 : 0);
}

// readings: [{slot, texts:[clean, untouched], crop}] in the order they appear on the card
export function buildCard(readings, today = Date.now()) {
  const punches = [], off = new Set(), votes = {};
  for (const r of readings) {
    const row = r.slot >> 2;
    if (r.texts.some(t => /^\W*[O0]FF\W*$/i.test(t))) { off.add(row); continue; }
    const [a, b] = r.texts.map(parse), why = [];
    const time = a.time ?? b.time, date = a.date?.sure ? a.date : b.date?.sure ? b.date : a.date || b.date;
    const half = time == null ? a.half ?? b.half : null;
    if (half != null) why.push('AM or PM is unclear');
    else if (time == null) why.push('Could not read this time');
    else if (a.time !== b.time) why.push('Two readings disagreed');
    if (!date) why.push(time == null ? 'No printed date' : 'Handwritten, or no printed date');
    else if (a.date && b.date && (a.date.d !== b.date.d || a.date.m !== b.date.m)) why.push('The date is unclear');
    punches.push({ row, slot: r.slot, time, half, date, why, crop: r.crop });
  }
  // Which week is this? Every stamped date votes for the week it falls in. The rows are not
  // trusted here, so a card lined up on the wrong day shows up below as dates that do not match.
  const yNow = new Date(today).getUTCFullYear(), printed = {};
  for (const p of punches) if (p.date?.yy && Math.abs(2000 + +p.date.yy - yNow) <= 5) printed[p.date.yy] = (printed[p.date.yy] || 0) + 1;
  const yy = Object.entries(printed).sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const p of punches) if (p.date) {
    // a card can run over New Year, so only the week's bulk has to match the printed year
    const near = y => day(y, p.date.m, p.date.d);
    const t = yy && punches.filter(q => q.date?.m === p.date.m).length * 2 >= punches.filter(q => q.date).length ? near(2000 + +yy)
      : [yNow - 1, yNow, yNow + 1].map(near).sort((a, b) => Math.abs(a - today) - Math.abs(b - today))[0];
    const mon = t - weekdayOf(t) * DAY;
    votes[mon] = (votes[mon] || 0) + (p.date.sure ? 1 : 0.5);
  }
  const top = Object.entries(votes).sort((a, b) => b[1] - a[1])[0], week = top ? +top[0] : null;
  // The printed date decides the day. People often stamp a row or so too low or too high,
  // so that alone is fine; anything further out has to be checked.
  for (const p of punches) {
    p.day = p.row;
    if (!p.date || week == null) continue;
    const gap = [-1, 0, 1].map(k => Math.round((day(new Date(week).getUTCFullYear() + k, p.date.m, p.date.d) - week) / DAY)).sort((a, b) => Math.abs(a - 3) - Math.abs(b - 3))[0];
    if (gap < 0 || gap > 7) { p.why.push('The stamped date is not in this week'); continue; }
    p.day = gap;
    const above = gap * 4 - p.slot, below = p.slot - (gap * 4 + 3); // rows outside its own day
    const morningAfter = p.row === gap - 1 && p.time != null && p.time < 720;
    if ((above > 1 || below > 1) && !morningAfter) p.why.push('The stamped date does not match its place on the card');
  }
  return { week, off: [...off], shifts: pair(punches) };
}

const MAXGAP = 16 * 60;
function pair(list) {
  // Stamps run down the card in time order. One that breaks the order was probably misread.
  const at = p => p.time == null ? null : p.day * 1440 + p.time;
  let last = null;
  for (const p of list) if (at(p) != null) { if (last != null && at(p) < last) p.why.push('Out of order with the punch above'); last = Math.max(last ?? 0, at(p)); }

  // Choose the pairing that leaves the fewest punches alone, preferring same-day shifts.
  const cost = (a, b) => {
    if (a.time == null || b.time == null) return a.day === b.day ? 1 : 99;
    const m = at(b) - at(a);
    if (m < 0 || m > MAXGAP) return a.day === b.day && m < 0 ? 5 : 99;
    return a.day === b.day ? m / 1e5 : a.time >= 720 && b.time < 720 ? 1 + m / 1e5 : 99;
  };
  const best = [{ c: 0 }];
  for (let i = 1; i <= list.length; i++) {
    best[i] = { c: best[i - 1].c + 10, from: i - 1 };
    if (i > 1) { const c = best[i - 2].c + cost(list[i - 2], list[i - 1]); if (c < best[i].c) best[i] = { c, from: i - 2 }; }
  }
  const groups = [];
  for (let i = list.length; i > 0; i = best[i].from) groups.unshift(list.slice(best[i].from, i));

  return groups.map(([a, b]) => {
    // unclear AM/PM: suggest whichever makes the shorter shift
    const near = (h, ref, sign) => [h, h + 720].sort((p, q) => ((sign * (p - ref)) % 1440 + 1440) % 1440 - ((sign * (q - ref)) % 1440 + 1440) % 1440)[0];
    if (b && b.time == null && b.half != null && a.time != null) b.time = near(b.half, a.time, 1);
    if (b && a.time == null && a.half != null && b.time != null) a.time = near(a.half, b.time, -1);
    const why = [...a.why.map(w => (b ? 'In: ' : '') + w), ...(b ? b.why.map(w => 'Out: ' + w) : ['Only one punch found'])];
    const s = { day: Math.min(6, a.day), start: a.time, end: b ? b.time : null, crops: [a.crop, b?.crop], why }, m = minutes(s);
    if (m > MAXGAP) why.push('Longer than 16 hours');
    if (m === 0) why.push('In and out are the same');
    return { ...s, ok: why.length === 0 };
  });
}

// Minutes worked. An "out" at or before "in" belongs to the next morning.
export function minutes({ start, end }) {
  if (start == null || end == null) return null;
  return end < start ? end + 1440 - start : end - start;
}
