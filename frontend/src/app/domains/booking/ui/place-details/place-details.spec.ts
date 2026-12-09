import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BookingSummary, ResourceAvailability } from '@app/booking/models/floor-availability';
import { LocalSlot } from '@app/booking/util/desk-slots';
import { Resource } from '@app/spaces/models/resource';
import { PlaceDetails } from './place-details';

const DATE = '2026-12-07';
/** Bucharest is UTC+2 in December. */
const at = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, 7, h - 2, m)).toISOString();
};
const booking = (
  start: string,
  end: string,
  extra: Partial<BookingSummary> = {},
): BookingSummary => ({
  startsAt: at(start),
  endsAt: at(end),
  title: null,
  bookedBy: 'Ana Pop',
  mine: false,
  ...extra,
});

const place = (extra: Partial<ResourceAvailability> = {}): ResourceAvailability => ({
  resourceId: 'r1',
  name: 'Birou B-3-04',
  type: 'DESK',
  bookable: true,
  status: 'FREE',
  bookings: [],
  ...extra,
});

const resource: Resource = {
  id: 'r1',
  floorId: 'f1',
  name: 'Birou B-3-04',
  type: 'DESK',
  capacity: 1,
  notes: 'By the window',
  status: 'AVAILABLE',
  statusReason: null,
  bookable: true,
  equipment: [
    { id: 'e1', name: 'Monitor 27"' },
    { id: 'e2', name: 'Docking station' },
  ],
  createdAt: '',
};

describe('PlaceDetails', () => {
  let fixture: ComponentFixture<PlaceDetails>;
  let booked: number;
  let used: LocalSlot[];

  const el = () => fixture.nativeElement as HTMLElement;
  const byTestId = (id: string) => el().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const bookButton = () => byTestId('details-book') as HTMLButtonElement | null;

  function create(inputs: {
    place?: ResourceAvailability;
    bookings?: BookingSummary[] | null;
    range?: LocalSlot | null;
    resource?: Resource | null;
    earliest?: string;
  }): void {
    fixture = TestBed.createComponent(PlaceDetails);
    const set = fixture.componentRef.setInput.bind(fixture.componentRef);
    set('place', inputs.place ?? place());
    set('resource', inputs.resource === undefined ? resource : inputs.resource);
    set('bookings', inputs.bookings === undefined ? [] : inputs.bookings);
    set('date', DATE);
    set('timeZone', 'Europe/Bucharest');
    set('hours', { start: '08:00', end: '18:00' });
    set('range', inputs.range ?? null);
    set('earliest', inputs.earliest ?? '00:00');
    set('stepMinutes', 15);
    booked = 0;
    used = [];
    fixture.componentInstance.book.subscribe(() => booked++);
    fixture.componentInstance.useSlot.subscribe((slot) => used.push(slot));
    fixture.detectChanges();
  }

  it('shows the type, capacity, equipment and notes, and books a free place', () => {
    create({});

    expect(el().textContent).toContain('Birou B-3-04');
    expect(el().textContent).toContain('Desk');
    expect(byTestId('place-status')!.textContent).toContain('Free');
    expect(byTestId('place-status')!.textContent).toContain('whole day');
    expect(byTestId('capacity')!.textContent).toBe('1');
    expect(byTestId('equipment')!.textContent).toContain('Monitor 27"');
    expect(byTestId('equipment')!.textContent).toContain('Docking station');
    expect(byTestId('notes')!.textContent).toContain('By the window');
    expect(el().textContent).toContain('No bookings on this day.');

    bookButton()!.click();
    expect(booked).toBe(1);
  });

  it('says who booked a taken place and when, and offers the next free slot instead of Book', () => {
    const bookings = [
      booking('08:00', '13:00'),
      booking('15:00', '16:00', { bookedBy: 'Ion Rus' }),
    ];
    create({
      place: place({ status: 'BOOKED', bookings: bookings.slice(0, 1) }),
      bookings,
      range: { start: '09:00', end: '12:00' },
    });

    expect(bookButton()!.disabled).toBe(true);
    expect(byTestId('taken')!.textContent).toContain('08:00–13:00');
    expect(byTestId('taken')!.textContent).toContain('Ana Pop');
    expect(byTestId('taken')!.textContent).not.toContain('Ion Rus');
    expect(byTestId('next-free')!.textContent).toContain('13:00–15:00');

    byTestId('next-free')!.querySelector('button')!.click();
    expect(used).toEqual([{ start: '13:00', end: '15:00' }]);
  });

  it('puts every booking of the day on the timeline, with the picked time outlined', () => {
    create({
      place: place({ status: 'BOOKED' }),
      bookings: [booking('08:00', '13:00'), booking('15:00', '16:00', { mine: true })],
      range: { start: '13:00', end: '18:00' },
    });

    const bars = byTestId('timeline')!.querySelectorAll<HTMLElement>('div:not([data-testid])');
    expect(bars).toHaveLength(2);
    expect(bars[0].style.left).toBe('0%');
    expect(bars[0].style.width).toBe('50%');
    expect(bars[1].className).toContain('bg-indigo-400');
    expect(byTestId('timeline-picked')!.style.left).toBe('50%');
    expect(byTestId('schedule')!.textContent).toContain('15:00–16:00');
    expect(byTestId('schedule')!.textContent).toContain('you');
  });

  it('offers no free slot that has already started today', () => {
    create({
      place: place({ status: 'BOOKED' }),
      bookings: [booking('08:00', '10:00')],
      earliest: '14:30',
    });

    expect(byTestId('next-free')!.textContent).toContain('14:30–18:00');
  });

  it('says when no free time is left', () => {
    create({ place: place({ status: 'BOOKED' }), bookings: [booking('07:00', '19:00')] });

    expect(byTestId('next-free')!.textContent).toContain('No free time is left on this day.');
  });

  it('gives the reason a place is out of service and offers no slot', () => {
    create({
      place: place({ status: 'UNAVAILABLE' }),
      resource: { ...resource, status: 'MAINTENANCE', statusReason: 'Monitor defect' },
    });

    expect(bookButton()!.disabled).toBe(true);
    expect(el().textContent).toContain('cannot be booked at this time');
    expect(el().textContent).toContain('Monitor defect');
    expect(byTestId('next-free')).toBeNull();
  });

  it('offers to book a free meeting room, and shows a break room without any status', () => {
    create({ place: place({ type: 'MEETING_ROOM', name: 'Sala Napoca' }) });
    expect(bookButton()!.disabled).toBe(false);
    expect(bookButton()!.textContent).toContain('Book this room');
    bookButton()!.click();
    expect(booked).toBe(1);

    create({ place: place({ type: 'MEETING_ROOM', status: 'BOOKED' }) });
    expect(bookButton()!.disabled).toBe(true);

    create({ place: place({ type: 'BREAK_ROOM', bookable: false }) });
    expect(bookButton()).toBeNull();
    expect(byTestId('place-status')).toBeNull();
  });

  it('says it is loading until the details arrive', () => {
    create({ resource: null, bookings: null });
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();

    expect(el().textContent).toContain('Loading the details…');
    expect(el().textContent).toContain('Loading the bookings…');
  });
});
