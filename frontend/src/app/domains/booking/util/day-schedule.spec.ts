import { BookingSummary } from '@app/booking/models/floor-availability';
import { dayBookings, nextFreeSlot } from './day-schedule';

const booking = (startsAt: string, endsAt: string, bookedBy = 'Ana Pop'): BookingSummary => ({
  startsAt,
  endsAt,
  title: null,
  bookedBy,
  mine: false,
});

const HOURS = { start: '08:00', end: '18:00' };

describe('day schedule', () => {
  it("puts the day's bookings on the building's clock, earliest first", () => {
    const day = dayBookings(
      [
        booking('2026-12-07T12:00:00Z', '2026-12-07T14:00:00Z'),
        booking('2026-12-07T06:30:00Z', '2026-12-07T09:00:00Z'),
      ],
      '2026-12-07',
      'Europe/Bucharest',
    );

    expect(day.map(({ start, end }) => `${start}–${end}`)).toEqual(['08:30–11:00', '14:00–16:00']);
    expect(day[0].booking.startsAt).toBe('2026-12-07T06:30:00Z');
  });

  it('cuts a booking that crosses midnight to the day asked for', () => {
    const overnight = [booking('2026-12-06T20:00:00Z', '2026-12-07T23:00:00Z')];

    expect(dayBookings(overnight, '2026-12-07', 'Europe/Bucharest')).toMatchObject([
      { start: '00:00', end: '24:00' },
    ]);
  });

  it('leaves out bookings of other days, including one that ends at midnight', () => {
    const others = [
      booking('2026-12-06T08:00:00Z', '2026-12-06T10:00:00Z'),
      booking('2026-12-06T20:00:00Z', '2026-12-06T22:00:00Z'),
      booking('2026-12-08T08:00:00Z', '2026-12-08T10:00:00Z'),
    ];

    expect(dayBookings(others, '2026-12-07', 'Europe/Bucharest')).toEqual([]);
  });

  it('finds the free time up to the next booking', () => {
    const busy = [
      { start: '08:00', end: '10:00' },
      { start: '12:00', end: '13:00' },
    ];

    expect(nextFreeSlot(busy, HOURS, '08:00', 15)).toEqual({ start: '10:00', end: '12:00' });
    expect(nextFreeSlot(busy, HOURS, '12:30', 15)).toEqual({ start: '13:00', end: '18:00' });
  });

  it('starts no earlier than opening time and on the time grid', () => {
    expect(nextFreeSlot([], HOURS, '06:00', 15)).toEqual(HOURS);
    expect(nextFreeSlot([], HOURS, '09:07', 15)).toEqual({ start: '09:15', end: '18:00' });
  });

  it('skips gaps shorter than one step and back-to-back bookings', () => {
    const busy = [
      { start: '08:00', end: '09:00' },
      { start: '09:00', end: '10:50' },
      { start: '11:00', end: '17:50' },
    ];

    expect(nextFreeSlot(busy, HOURS, '08:00', 15)).toBeNull();
    expect(nextFreeSlot(busy, HOURS, '08:00', 10)).toEqual({ start: '10:50', end: '11:00' });
  });

  it('has nothing on a closed day or once the day is booked to the end', () => {
    expect(nextFreeSlot([], null, '08:00', 15)).toBeNull();
    expect(nextFreeSlot([{ start: '07:00', end: '19:00' }], HOURS, '08:00', 15)).toBeNull();
    expect(nextFreeSlot([], HOURS, '18:00', 15)).toBeNull();
  });
});
