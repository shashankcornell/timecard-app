// Totals and pay. Pay is worked out from exact minutes, then rounded once to the cent.
import { minutes } from './rules.js';
export function totals(shifts, rate) {
  const waiting = shifts.filter(s => !s.ok || minutes(s) == null).length;
  const mins = shifts.reduce((t, s) => t + (minutes(s) || 0), 0);
  return { waiting, mins, pay: rate > 0 ? Math.round(mins * Math.round(rate * 100) / 60) / 100 : null };
}
export const hm = m => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
export const clock = t => t == null ? '' : `${(t / 60 | 0) % 12 || 12}:${String(t % 60).padStart(2, '0')} ${t < 720 ? 'AM' : 'PM'}`;
