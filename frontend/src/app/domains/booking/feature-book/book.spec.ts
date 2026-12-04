import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { provideTestBackend } from '@app-testing/test-backend';
import { FloorAvailability } from '@app/booking/models/floor-availability';
import { addDays, todayIn, weekdayOf } from '@app/booking/util/desk-slots';
import { AuthStore } from '@app/shared/auth/data/auth-store';
import { User } from '@app/shared/auth/models/auth';
import { Building, WEEKDAYS } from '@app/spaces/models/building';
import { FloorPlanDocument, PlanElement } from '@app/spaces/models/floor-plan';
import { Book } from './book';

const building = (id: string, name: string): Building => ({
  id,
  name,
  address: '1 Main Street',
  timeZone: 'Europe/Bucharest',
  openingHours: WEEKDAYS.map((dayOfWeek) => ({
    dayOfWeek,
    opensAt: '08:00:00',
    closesAt: '18:00:00',
  })),
  floorCount: 2,
  createdAt: '2026-11-02T00:00:00Z',
});

const floorAvailability: FloorAvailability = {
  floorId: 'f1',
  from: '',
  to: '',
  resources: [
    {
      resourceId: 'r1',
      name: 'Desk 1',
      type: 'DESK',
      bookable: true,
      status: 'FREE',
      bookings: [],
    },
    {
      resourceId: 'r2',
      name: 'Desk 2',
      type: 'DESK',
      bookable: true,
      status: 'BOOKED',
      bookings: [
        {
          startsAt: '2026-12-07T06:00:00Z',
          endsAt: '2026-12-07T11:00:00Z',
          title: null,
          bookedBy: 'Ana Pop',
          mine: false,
        },
      ],
    },
    {
      resourceId: 'r3',
      name: 'Desk 3',
      type: 'DESK',
      bookable: true,
      status: 'UNAVAILABLE',
      bookings: [],
    },
    {
      resourceId: 'r5',
      name: 'Boardroom',
      type: 'MEETING_ROOM',
      bookable: true,
      status: 'FREE',
      bookings: [],
    },
    {
      resourceId: 'r4',
      name: 'Kitchen',
      type: 'BREAK_ROOM',
      bookable: false,
      status: 'FREE',
      bookings: [],
    },
  ],
};

const desk = (id: string, x: number, resourceId: string): PlanElement => ({
  id,
  type: 'DESK',
  position: { x, y: 100 },
  width: 140,
  height: 70,
  rotation: 0,
  resourceId,
});

const savedPlan = (floorId: string): FloorPlanDocument => ({
  floorId,
  version: 3,
  schemaVersion: 1,
  elements: [desk('d1', 200, 'r1'), desk('d2', 500, 'r2'), desk('d3', 800, 'r3')],
  updatedAt: '2026-12-01T10:00:00Z',
  updatedBy: 'admin@example.com',
});

const emptyPlan = (floorId: string): FloorPlanDocument => ({
  floorId,
  version: null,
  schemaVersion: 1,
  elements: [],
  updatedAt: null,
  updatedBy: null,
});

const tick = () => new Promise((resolve) => setTimeout(resolve));

describe('Book', () => {
  let fixture: ComponentFixture<Book>;
  let http: HttpTestingController;
  const user = signal<User | null>(null);

  const el = () => fixture.nativeElement as HTMLElement;
  const row = (name: string) => el().querySelector<HTMLElement>(`[data-resource="${name}"]`)!;
  const bookButton = (name: string) => row(name).querySelector<HTMLButtonElement>('button');
  const select = (id: string) => el().querySelector<HTMLSelectElement>(id)!;
  const availabilityRequests = (floorId = 'f1') =>
    http.match((r) => r.url === `/api/v1/floors/${floorId}/availability`);
  const flushAvailability = (floorId = 'f1') =>
    availabilityRequests(floorId).forEach((r) => r.flush({ ...floorAvailability, floorId }));

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Answers what the page asks for when a floor opens: its plan, availability and background. */
  async function openFloor(floorId: string, plan: FloorPlanDocument): Promise<void> {
    http.expectOne(`/api/v1/floors/${floorId}/plan`).flush(plan);
    flushAvailability(floorId);
    await settle();
    http
      .expectOne(`/api/v1/floors/${floorId}/background`)
      .flush({ code: 'FLOOR_BACKGROUND_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    await settle();
  }

  async function setup(plan: (floorId: string) => FloorPlanDocument): Promise<void> {
    fixture = TestBed.createComponent(Book);
    fixture.detectChanges();
    http
      .expectOne('/api/v1/bookings/desk/settings')
      .flush({ halfDaySplit: '13:00:00', maxDaysAhead: 90, stepMinutes: 15 });
    http.expectOne('/api/v1/buildings').flush([building('b1', 'HQ'), building('b2', 'Annex')]);
    await tick();
    http.expectOne('/api/v1/buildings/b2/floors').flush([
      { id: 'f0', buildingId: 'b2', name: 'Ground', number: 0, sortOrder: 0, createdAt: '' },
      { id: 'f1', buildingId: 'b2', name: 'First', number: 1, sortOrder: 1, createdAt: '' },
    ]);
    await tick();
    await openFloor('f1', plan('f1'));
  }

  /** A Monday one to two weeks ahead, so the test never depends on the time of day. */
  async function pickUpcomingMonday(): Promise<string> {
    let date = addDays(todayIn('Europe/Bucharest'), 7);
    while (weekdayOf(date) !== 'MONDAY') date = addDays(date, 1);
    const dateInput = el().querySelector<HTMLInputElement>('#book-date')!;
    dateInput.value = date;
    dateInput.dispatchEvent(new Event('change'));
    flushAvailability();
    await settle();
    return date;
  }

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });

  beforeEach(() => {
    // The user's default building and floor are the second ones, so the defaults visibly apply.
    user.set({
      id: 'u1',
      email: 'a@b.c',
      role: 'USER',
      twoFactorEnabled: false,
      createdAt: '2026-10-29T00:00:00Z',
      preferences: { defaultBuildingId: 'b2', defaultFloorId: 'f1' },
    });
    TestBed.configureTestingModule({
      providers: [...provideTestBackend(), { provide: AuthStore, useValue: { user } }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  describe('on a floor without a plan', () => {
    beforeEach(() => setup(emptyPlan));

    it("opens on the user's default building and floor, today, for the whole day", () => {
      expect(select('#book-building').value).toBe('b2');
      expect(select('#book-floor').value).toBe('f1');
      expect(el().querySelector<HTMLInputElement>('#book-date')!.value).toBe(
        todayIn('Europe/Bucharest'),
      );
      expect(el().querySelector<HTMLInputElement>('#book-whole-day')!.checked).toBe(true);
      expect(el().querySelector('#book-start')).toBeNull();
    });

    it("says there is no plan and lists the places with their status and the day's bookings", () => {
      expect(el().querySelector('[data-testid="no-plan"]')?.textContent).toContain(
        'This floor has no plan yet',
      );
      expect(el().querySelector('app-floor-map')).toBeNull();
      expect(row('Desk 1').textContent).toContain('Free');
      expect(row('Desk 2').textContent).toContain('Booked');
      expect(row('Desk 2').textContent).toContain('08:00–13:00');
      expect(row('Desk 2').textContent).toContain('Ana Pop');
      expect(row('Desk 3').textContent).toContain('Unavailable');
      expect(row('Desk 3').querySelector('[data-status-icon="UNAVAILABLE"]')).not.toBeNull();
      expect(row('Boardroom').textContent).toContain('Meeting room');
      expect(row('Kitchen').querySelector('[data-status]')).toBeNull();
      expect(el().textContent).toContain('Times in Europe/Bucharest');
    });

    it('offers Book for bookable places that are not out of service, never for meeting rooms', () => {
      expect(bookButton('Desk 1')!.disabled).toBe(false);
      expect(bookButton('Desk 2')!.disabled).toBe(false);
      expect(bookButton('Desk 3')!.disabled).toBe(true);
      expect(bookButton('Kitchen')).toBeNull();
      expect(bookButton('Boardroom')).toBeNull();
    });

    it('books a place in the dialog, shows the confirmation and reloads the availability', async () => {
      const date = await pickUpcomingMonday();

      bookButton('Desk 1')!.click();
      fixture.detectChanges();
      expect(el().querySelector('dialog')?.textContent).toContain('Book Desk 1');

      el().querySelector('dialog form')!.dispatchEvent(new Event('submit'));
      const post = http.expectOne('/api/v1/bookings/desk');
      expect(post.request.body).toEqual({ resourceId: 'r1', date, mode: 'FULL_DAY' });
      post.flush({
        booking: { id: 'bk1' },
        timeZone: 'Europe/Bucharest',
        date,
        startTime: '08:00:00',
        endTime: '18:00:00',
      });
      await tick();
      flushAvailability();
      await settle();

      expect(el().querySelector('[role="status"]')?.textContent).toContain('Desk 1 on');
      expect(el().querySelector('[role="status"]')?.textContent).toContain('08:00–18:00');
    });

    it('shows the reason when the server refuses the booking', async () => {
      await pickUpcomingMonday();
      bookButton('Desk 2')!.click();
      fixture.detectChanges();

      el().querySelector('dialog form')!.dispatchEvent(new Event('submit'));
      http
        .expectOne('/api/v1/bookings/desk')
        .flush({ code: 'BOOKING_CONFLICT' }, { status: 409, statusText: 'Conflict' });
      await settle();

      expect(el().querySelector('dialog [role="alert"]')?.textContent).toContain('already booked');
    });
  });

  describe('on a floor with a plan', () => {
    const map = () => el().querySelector<SVGSVGElement>('[data-testid="floor-map"]')!;
    const place = (resourceId: string) =>
      map().querySelector<SVGGElement>(`[data-resource-id="${resourceId}"]`)!;
    const card = () => el().querySelector<HTMLElement>('[data-testid="selected-place"]');

    beforeEach(() => setup(savedPlan));

    it('shows the plan coloured by availability under a legend, with the list folded away', () => {
      expect(el().querySelectorAll('[data-legend]')).toHaveLength(4);
      expect(place('r1').getAttribute('data-status')).toBe('FREE');
      expect(place('r2').getAttribute('data-status')).toBe('BOOKED');
      expect(place('r3').getAttribute('data-status')).toBe('UNAVAILABLE');
      expect(el().querySelector('[data-testid="no-plan"]')).toBeNull();
      expect(el().querySelector('details')!.open).toBe(false);
      expect(el().querySelector('details [data-resource="Desk 1"]')).not.toBeNull();
    });

    it('shows a tapped place with its bookings, books it, and closes it with ×', async () => {
      await pickUpcomingMonday();
      place('r2').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      fixture.detectChanges();

      expect(card()!.textContent).toContain('Desk 2');
      expect(card()!.textContent).toContain('Booked');
      expect(card()!.textContent!.replace(/\s+/g, ' ')).toContain('08:00–13:00 (Ana Pop)');
      expect(map().querySelectorAll('[data-selected]')).toHaveLength(1);

      card()!.querySelector<HTMLButtonElement>('button:not([aria-label])')!.click();
      fixture.detectChanges();
      expect(el().querySelector('dialog')?.textContent).toContain('Book Desk 2');
      el().querySelector<HTMLButtonElement>('dialog button[type="button"]')!.click();
      fixture.detectChanges();

      card()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
      fixture.detectChanges();
      expect(card()).toBeNull();
    });

    it('asks for the availability of the picked time, starting from the opening hours', async () => {
      await pickUpcomingMonday();
      const wholeDay = el().querySelector<HTMLInputElement>('#book-whole-day')!;
      wholeDay.checked = false;
      wholeDay.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      expect(el().querySelector<HTMLInputElement>('#book-start')!.value).toBe('08:00');
      expect(el().querySelector<HTMLInputElement>('#book-end')!.value).toBe('18:00');
      const [req] = availabilityRequests();
      expect(new Date(req.request.params.get('from')!).getUTCHours()).toBe(6);
      expect(new Date(req.request.params.get('to')!).getUTCHours()).toBe(16);
      expect(el().querySelector('[data-testid="map-updating"]')).not.toBeNull();
      req.flush(floorAvailability);
      await settle();
      expect(el().querySelector('[data-testid="map-updating"]')).toBeNull();

      const end = el().querySelector<HTMLInputElement>('#book-end')!;
      end.value = '07:00';
      end.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(availabilityRequests()).toHaveLength(0);
      expect(el().querySelector('[role="alert"]')?.textContent).toContain(
        'The end time must be after the start time',
      );

      wholeDay.checked = true;
      wholeDay.dispatchEvent(new Event('change'));
      flushAvailability();
      await settle();
      expect(el().querySelector('#book-start')).toBeNull();
      expect(el().querySelector('[role="alert"]')).toBeNull();
    });

    it('loads the plan of another floor and drops the place picked on the old one', async () => {
      place('r1').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      fixture.detectChanges();
      expect(card()).not.toBeNull();

      const floor = select('#book-floor');
      floor.value = 'f0';
      floor.dispatchEvent(new Event('change'));
      await openFloor('f0', savedPlan('f0'));

      expect(card()).toBeNull();
      expect(place('r1')).not.toBeNull();
    });
  });
});
