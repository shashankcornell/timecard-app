// Totals and pay. Each pay line is worked out from exact minutes and rounded to the cent, so the lines add up.
import { minutes } from './rules.js';
export const OVER_AFTER = 40 * 60, OVER_TIMES = 1.5;

// overtime: pay 1.5 times the rate past 40 hours on the card. tax: a percentage taken off, or null for none.
export function totals(shifts, rate, { overtime = false, tax = null } = {}) {
  const waiting = shifts.filter(s => !s.ok || minutes(s) == null).length;
  const mins = shifts.reduce((t, s) => t + (minutes(s) || 0), 0);
  const over = overtime ? Math.max(0, mins - OVER_AFTER) : 0, t = { waiting, mins, over, pay: null };
  if (!(rate > 0)) return t;
  const cents = Math.round(rate * 100);
  const regular = Math.round((mins - over) * cents / 60), extra = Math.round(over * cents * OVER_TIMES / 60);
  const gross = regular + extra, taken = tax == null ? 0 : Math.round(gross * tax / 100 + 1e-7);
  return { ...t, regular: regular / 100, extra: extra / 100, gross: gross / 100, taken: taken / 100, pay: (gross - taken) / 100 };
}
export const hm = m => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
export const clock = t => t == null ? '' : `${(t / 60 | 0) % 12 || 12}:${String(t % 60).padStart(2, '0')} ${t < 720 ? 'AM' : 'PM'}`;
