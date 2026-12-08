import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { provideTestBackend } from '@app-testing/test-backend';
import { DeskBookingSettings } from '@app/booking/models/desk-booking';
import {
  Colleague,
  MeetingBooking,
  MeetingBookingInput,
} from '@app/booking/models/meeting-booking';
import { addDays, todayIn, weekdayOf } from '@app/booking/util/desk-slots';
import { NOW } from '@app/booking/util/now';
import { Building, WEEKDAYS } from '@app/spaces/models/building';
import { MeetingBookingForm } from './meeting-booking-form';

/** A Monday one to two weeks ahead, inside the 90-day horizon whatever today is. */
function upcomingMonday(): string {
  let date = addDays(todayIn('Europe/Bucharest'), 7);
  while (weekdayOf(date) !== 'MONDAY') date = addDays(date, 1);
  return date;
}

const MONDAY = upcomingMonday();
const SATURDAY = addDays(MONDAY, 5);

const settings: DeskBookingSettings = {
  halfDaySplit: '13:00:00',
  maxDaysAhead: 90,
  stepMinutes: 15,
};

const building: Building = {
  id: 'b1',
  name: 'HQ',
  address: '1 Main Street',
  timeZone: 'Europe/Bucharest',
  openingHours: WEEKDAYS.map((dayOfWeek) =>
    dayOfWeek === 'SATURDAY' || dayOfWeek === 'SUNDAY'
      ? { dayOfWeek, opensAt: null, closesAt: null }
      : { dayOfWeek, opensAt: '08:00:00', closesAt: '18:00:00' },
  ),
  floorCount: 1,
  createdAt: '2026-11-02T00:00:00Z',
};

const ana: Colleague = { id: 'u2', firstName: 'Ana', lastName: 'Pop', email: 'ana@x.ro' };
const ion: Colleague = { id: 'u3', firstName: 'Ion', lastName: 'Rus', email: 'ion@x.ro' };

describe('MeetingBookingForm', () => {
  let fixture: ComponentFixture<MeetingBookingForm>;
  let http: HttpTestingController;
  let submitted: MeetingBookingInput[];
  let closed: number;

  const el = () => fixture.nativeElement as HTMLElement;
  const query = <T extends HTMLElement>(selector: string) => el().querySelector<T>(selector)!;
  const bookButton = () => query<HTMLButtonElement>('button[type="submit"]');
  const seats = () => query('[data-testid="meeting-seats"]').textContent?.trim();
  const type = (selector: string, value: string) => {
    const field = query<HTMLInputElement | HTMLTextAreaElement>(selector);
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const change = (selector: string, value: string) => {
    const field = query<HTMLInputElement | HTMLSelectElement>(selector);
    field.value = value;
    field.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
  const submit = () => {
    query('form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  };
  const options = (selector: string) =>
    [...el().querySelectorAll<HTMLOptionElement>(`${selector} option`)].map((o) => o.value);

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });

  function create(
    options: {
      date?: string | null;
      now?: Date;
      slot?: { start: string; end: string } | null;
      capacity?: number | null;
    } = {},
  ): void {
    const providers: unknown[] = [...provideTestBackend()];
    if (options.now) providers.push({ provide: NOW, useValue: () => options.now });
    TestBed.configureTestingModule({ providers: providers as never[] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MeetingBookingForm);
    const ref = fixture.componentRef;
    ref.setInput('resourceId', 'r5');
    ref.setInput('roomName', 'Sala Napoca');
    ref.setInput('capacity', options.capacity === undefined ? 4 : options.capacity);
    ref.setInput('building', building);
    ref.setInput('settings', settings);
    ref.setInput('organiserId', 'u1');
    ref.setInput('initialDate', options.date === undefined ? MONDAY : options.date);
    ref.setInput('initialSlot', options.slot ?? null);
    submitted = [];
    closed = 0;
    fixture.componentInstance.submitted.subscribe((v) => submitted.push(v));
    fixture.componentInstance.closed.subscribe(() => closed++);
    fixture.detectChanges();
  }

  /** Adds attendees the way the picker does, without going through the search. */
  function invite(...colleagues: Colleague[]): void {
    for (const c of colleagues) {
      fixture.debugElement
        .query((d) => d.name === 'app-attendee-picker')
        .componentInstance.added.emit(c);
    }
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('opens on the given day, an hour from opening time, with only the organiser counted', () => {
    create();

    expect(query<HTMLInputElement>('#meeting-date').value).toBe(MONDAY);
    expect(query<HTMLSelectElement>('#meeting-start').value).toBe('08:00');
    expect(query<HTMLSelectElement>('#meeting-end').value).toBe('09:00');
    expect(seats()).toBe('1 of 4 seats, you included');
    expect(el().textContent).toContain('All times are in Europe/Bucharest.');
  });

  it('starts on the time picked on the map, snapped to the grid', () => {
    create({ slot: { start: '10:10', end: '11:50' } });

    expect(query<HTMLSelectElement>('#meeting-start').value).toBe('10:15');
    expect(query<HTMLSelectElement>('#meeting-end').value).toBe('11:45');
  });

  it('offers start times up to the last step before closing, and ends after the start', () => {
    create();

    expect(options('#meeting-start').at(0)).toBe('08:00');
    expect(options('#meeting-start').at(-1)).toBe('17:45');
    change('#meeting-start', '17:00');
    expect(options('#meeting-end')).toEqual(['17:15', '17:30', '17:45', '18:00']);
    expect(query<HTMLSelectElement>('#meeting-end').value).toBe('18:00');
  });

  it('emits the trimmed title, the description and the attendees', () => {
    create();
    type('#meeting-title', '  Sprint planning  ');
    type('#meeting-description', '  Bring estimates ');
    invite(ana, ion);
    change('#meeting-start', '10:00');
    change('#meeting-end', '11:30');

    submit();

    expect(submitted).toEqual([
      {
        resourceId: 'r5',
        date: MONDAY,
        startTime: '10:00',
        endTime: '11:30',
        title: 'Sprint planning',
        description: 'Bring estimates',
        attendeeIds: ['u2', 'u3'],
      },
    ]);
  });

  it('sends no description when it is left blank', () => {
    create();
    type('#meeting-title', 'Retro');
    type('#meeting-description', '   ');
    submit();

    expect(submitted[0].description).toBeNull();
    expect(submitted[0].attendeeIds).toEqual([]);
  });

  it('asks for a title instead of sending without one', () => {
    create();
    submit();

    expect(submitted).toEqual([]);
    expect(el().textContent).toContain('Enter a title.');
    expect(query('#meeting-title').getAttribute('aria-invalid')).toBe('true');

    type('#meeting-title', 'Retro');
    expect(el().textContent).not.toContain('Enter a title.');
  });

  it('keeps the title to 120 characters and the description to 2,000', () => {
    create();
    type('#meeting-title', 'x'.repeat(121));
    expect(el().textContent).toContain('Keep the title to 120 characters.');
    expect(bookButton().disabled).toBe(true);
    type('#meeting-title', 'x'.repeat(120));
    expect(bookButton().disabled).toBe(false);
    expect(el().textContent).toContain('120/120');

    type('#meeting-description', 'd'.repeat(2001));
    expect(el().textContent).toContain('Keep the description to 2000 characters.');
    expect(bookButton().disabled).toBe(true);
  });

  it('counts the attendees plus the organiser against the seats and stops at the capacity', () => {
    create({ capacity: 2 });
    type('#meeting-title', 'Pairing');
    invite(ana);
    expect(seats()).toBe('2 of 2 seats, you included');
    expect(bookButton().disabled).toBe(false);

    invite(ion);
    expect(seats()).toBe('3 of 2 seats, you included');
    expect(el().textContent).toContain('Sala Napoca seats 2. Invite fewer people');
    expect(bookButton().disabled).toBe(true);
    submit();
    expect(submitted).toEqual([]);
  });

  it('counts an attendee added twice once, and frees the seat when one is removed', () => {
    create();
    invite(ana, ana, ion);
    expect(seats()).toBe('3 of 4 seats, you included');

    el().querySelector<HTMLButtonElement>('[aria-label="Remove Ana Pop"]')!.click();
    fixture.detectChanges();
    expect(seats()).toBe('2 of 4 seats, you included');
  });

  it('waits for the room before it books', () => {
    create({ capacity: null });
    type('#meeting-title', 'Retro');

    expect(seats()).toBe('Checking the seats…');
    expect(bookButton().disabled).toBe(true);
  });

  it('says when the building is closed, and books nothing', () => {
    create({ date: SATURDAY });
    type('#meeting-title', 'Retro');

    expect(el().textContent).toContain('The building is closed on this day.');
    expect(el().querySelector('#meeting-start')).toBeNull();
    expect(bookButton().disabled).toBe(true);
  });

  it('starts today at the next free step and says when nothing is left', () => {
    // 09:05 in Bucharest (UTC+2 in winter) on MONDAY.
    const nineOFive = new Date(`${MONDAY}T07:05:00Z`);
    create({ date: MONDAY, now: nineOFive });
    expect(query<HTMLSelectElement>('#meeting-start').value).toBe('09:15');
    expect(query<HTMLSelectElement>('#meeting-end').value).toBe('10:15');
  });

  it('says there is no time left late in the day', () => {
    create({ date: MONDAY, now: new Date(`${MONDAY}T15:50:00Z`) });

    expect(el().textContent).toContain('There is no time left to book today.');
    expect(bookButton().disabled).toBe(true);
  });

  it('shows the server error and the confirmation with who is invited', () => {
    create();
    fixture.componentRef.setInput('error', 'This room is not available at that time.');
    fixture.detectChanges();
    expect(query('[role="alert"]').textContent).toContain('This room is not available');

    const done: MeetingBooking = {
      booking: { title: 'Retro' } as MeetingBooking['booking'],
      timeZone: 'Europe/Bucharest',
      date: MONDAY,
      startTime: '10:00:00',
      endTime: '11:00:00',
      attendees: [ana, ion],
      role: 'ORGANISER',
    };
    fixture.componentRef.setInput('confirmation', done);
    fixture.detectChanges();

    expect(el().textContent).toContain('Your meeting is booked.');
    expect(query('[data-testid="meeting-confirmed-slot"]').textContent).toContain(
      `Retro in Sala Napoca on ${MONDAY}`,
    );
    expect(query('[data-testid="meeting-confirmed-slot"]').textContent).toContain('10:00–11:00');
    expect(
      query('[data-testid="meeting-confirmed-attendees"]').textContent?.replace(/\s+/g, ' '),
    ).toContain('Ana Pop, Ion Rus');
    el().querySelector<HTMLButtonElement>('button')!.click();
    expect(closed).toBe(1);
  });

  it('closes on Cancel', () => {
    create();
    [...el().querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.trim() === 'Cancel')!
      .click();

    expect(closed).toBe(1);
  });
});
