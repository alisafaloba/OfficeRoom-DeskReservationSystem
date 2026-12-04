import { BookingSummary } from '@app/booking/models/floor-availability';
import { clock, LocalSlot, minutes } from './desk-slots';

/** A booking as the building's clock shows it on one day, cut to that day. */
export interface DayBooking extends LocalSlot {
  readonly booking: BookingSummary;
}

/** `YYYY-MM-DD` and `HH:mm` of an instant on the wall clock of an IANA zone. */
function wallClock(instant: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  };
}

/**
 * The bookings of `date` on the building's clock, earliest first. A booking that starts the day
 * before starts at `00:00`; one that runs into the next day ends at `24:00`.
 */
export function dayBookings(
  bookings: readonly BookingSummary[],
  date: string,
  timeZone: string,
): DayBooking[] {
  return bookings
    .map((booking) => ({
      booking,
      start: wallClock(booking.startsAt, timeZone),
      end: wallClock(booking.endsAt, timeZone),
    }))
    .filter(({ start, end }) => start.date <= date && end.date >= date)
    .map(({ booking, start, end }) => ({
      booking,
      start: start.date < date ? '00:00' : start.time,
      end: end.date > date ? '24:00' : end.time,
    }))
    .filter((b) => b.start < b.end)
    .sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * The first free stretch of at least one step, from `from` (or the opening time, if later) to the
 * next booking or the closing time, on the server's time grid. `null` when the building is closed
 * (`hours` null) or nothing is left that day.
 */
export function nextFreeSlot(
  busy: readonly LocalSlot[],
  hours: LocalSlot | null,
  from: string,
  stepMinutes: number,
): LocalSlot | null {
  if (!hours) return null;
  const close = minutes(hours.end);
  const snap = (m: number) => Math.ceil(m / stepMinutes) * stepMinutes;
  let cursor = snap(Math.max(minutes(from), minutes(hours.start)));
  const sorted = [...busy].sort((a, b) => minutes(a.start) - minutes(b.start));
  for (const slot of sorted) {
    const start = minutes(slot.start);
    const end = minutes(slot.end);
    if (end <= cursor) continue;
    const freeUntil = Math.min(start, close);
    if (freeUntil - cursor >= stepMinutes) return { start: clock(cursor), end: clock(freeUntil) };
    cursor = snap(Math.max(cursor, end));
  }
  return close - cursor >= stepMinutes ? { start: clock(cursor), end: clock(close) } : null;
}
