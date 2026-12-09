import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideTestBackend } from '@app-testing/test-backend';
import { FloorAvailability, ResourceAvailability } from '@app/booking/models/floor-availability';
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

/** A Monday one to two weeks ahead, so the tests never depend on the time of day. */
function upcomingMonday(): string {
  let date = addDays(todayIn('Europe/Bucharest'), 7);
  while (weekdayOf(date) !== 'MONDAY') date = addDays(date, 1);
  return date;
}

const MONDAY = upcomingMonday();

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
          startsAt: `${MONDAY}T06:00:00Z`,
          endsAt: `${MONDAY}T11:00:00Z`,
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

/** The floor's availability with one place in another status (and no bookings once free). */
const withStatus = (
  resourceId: string,
  status: ResourceAvailability['status'],
): FloorAvailability => ({
  ...floorAvailability,
  resources: floorAvailability.resources.map((r) =>
    r.resourceId === resourceId
      ? { ...r, status, bookings: status === 'FREE' ? [] : r.bookings }
      : r,
  ),
});

const deskDetails = {
  id: 'r',
  floorId: 'f1',
  name: 'Desk',
  type: 'DESK',
  capacity: 1,
  notes: null,
  status: 'AVAILABLE',
  statusReason: null,
  bookable: true,
  equipment: [{ id: 'e1', name: 'Monitor 27"' }],
  createdAt: '',
};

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

  /** Picks MONDAY on the date filter. */
  async function pickUpcomingMonday(): Promise<string> {
    const date = MONDAY;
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

    it('offers Book only for places free in the picked time, meeting rooms included', () => {
      expect(bookButton('Desk 1')!.disabled).toBe(false);
      expect(bookButton('Desk 2')!.disabled).toBe(true);
      expect(bookButton('Desk 3')!.disabled).toBe(true);
      expect(bookButton('Kitchen')).toBeNull();
      expect(bookButton('Boardroom')!.disabled).toBe(false);
    });

    describe('a meeting room', () => {
      const dialog = () => el().querySelector<HTMLDialogElement>('dialog')!;
      const type = (selector: string, value: string) => {
        const field = dialog().querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
        field.value = value;
        field.dispatchEvent(new Event('input'));
      };

      /** Opens the meeting dialog for the Boardroom (6 seats) on MONDAY. */
      async function openBoardroom(capacity = 6): Promise<void> {
        await pickUpcomingMonday();
        bookButton('Boardroom')!.click();
        fixture.detectChanges();
        http
          .expectOne('/api/v1/floors/f1/resources/r5')
          .flush({ ...deskDetails, id: 'r5', name: 'Boardroom', type: 'MEETING_ROOM', capacity });
        await settle();
      }

      /** Types in the attendee field and answers the colleague search. */
      async function invite(query: string, colleague: object): Promise<void> {
        type('#meeting-attendees', query);
        await new Promise((resolve) => setTimeout(resolve, 300));
        http
          .expectOne((r) => r.url === '/api/v1/users/search' && r.params.get('q') === query)
          .flush([colleague]);
        await settle();
        dialog().querySelector<HTMLElement>('[role="option"]')!.click();
        fixture.detectChanges();
      }

      it("opens the meeting dialog instead of the desk dialog, with the room's seats", async () => {
        await openBoardroom();

        expect(dialog().textContent).toContain('Book Boardroom');
        expect(dialog().querySelector('#meeting-title')).not.toBeNull();
        expect(dialog().querySelector('[data-testid="meeting-seats"]')!.textContent).toContain(
          '1 of 6 seats',
        );
      });

      it('books a meeting with attendees, shows who is invited and reloads the map', async () => {
        await openBoardroom();
        type('#meeting-title', ' Sprint planning ');
        type('#meeting-description', 'Bring estimates');
        await invite('ana', { id: 'u2', firstName: 'Ana', lastName: 'Pop', email: 'ana@x.ro' });
        expect(dialog().querySelector('[data-testid="meeting-seats"]')!.textContent).toContain(
          '2 of 6 seats',
        );

        dialog().querySelector('form')!.dispatchEvent(new Event('submit'));
        const post = http.expectOne('/api/v1/bookings/meeting-room');
        expect(post.request.body).toEqual({
          resourceId: 'r5',
          date: MONDAY,
          startTime: '08:00',
          endTime: '09:00',
          title: 'Sprint planning',
          description: 'Bring estimates',
          attendeeIds: ['u2'],
        });
        post.flush({
          booking: { id: 'm1', title: 'Sprint planning' },
          timeZone: 'Europe/Bucharest',
          date: MONDAY,
          startTime: '08:00:00',
          endTime: '09:00:00',
          attendees: [{ id: 'u2', firstName: 'Ana', lastName: 'Pop', email: 'ana@x.ro' }],
          role: 'ORGANISER',
        });
        await tick();
        flushAvailability();
        await settle();

        expect(dialog().textContent).toContain('Your meeting is booked.');
        expect(
          dialog().querySelector('[data-testid="meeting-confirmed-attendees"]')!.textContent,
        ).toContain('Ana Pop');

        dialog().querySelector<HTMLButtonElement>('button')!.click();
        fixture.detectChanges();
        expect(el().querySelector('dialog')).toBeNull();
      });

      it('says when the room was taken meanwhile, and reloads the places', async () => {
        await openBoardroom();
        type('#meeting-title', 'Retro');

        dialog().querySelector('form')!.dispatchEvent(new Event('submit'));
        http
          .expectOne('/api/v1/bookings/meeting-room')
          .flush({ code: 'BOOKING_CONFLICT' }, { status: 409, statusText: 'Conflict' });
        await tick();
        availabilityRequests().forEach((r) => r.flush(withStatus('r5', 'BOOKED')));
        await settle();

        expect(dialog().querySelector('[role="alert"]')?.textContent).toContain(
          'This room is already booked for that time.',
        );
        expect(row('Boardroom').textContent).toContain('Booked');
      });

      it('never sends a meeting that does not fit the room', async () => {
        await openBoardroom(1);
        type('#meeting-title', 'Pairing');
        await invite('ion', { id: 'u3', firstName: 'Ion', lastName: 'Rus', email: 'ion@x.ro' });

        expect(dialog().textContent).toContain('Boardroom seats 1.');
        const submit = dialog().querySelector<HTMLButtonElement>('button[type="submit"]')!;
        expect(submit.disabled).toBe(true);
        dialog().querySelector('form')!.dispatchEvent(new Event('submit'));
        http.expectNone('/api/v1/bookings/meeting-room');
      });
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

    it('says when someone else was faster, and reloads the places', async () => {
      await pickUpcomingMonday();
      bookButton('Desk 1')!.click();
      fixture.detectChanges();

      el().querySelector('dialog form')!.dispatchEvent(new Event('submit'));
      http
        .expectOne('/api/v1/bookings/desk')
        .flush({ code: 'BOOKING_CONFLICT' }, { status: 409, statusText: 'Conflict' });
      await tick();
      availabilityRequests().forEach((r) => r.flush(withStatus('r1', 'BOOKED')));
      await settle();

      expect(el().querySelector('dialog [role="alert"]')?.textContent).toContain(
        'Someone else has just booked this place',
      );
      expect(row('Desk 1').textContent).toContain('Booked');
    });
  });

  describe('on a floor with a plan', () => {
    const map = () => el().querySelector<SVGSVGElement>('[data-testid="floor-map"]')!;
    const place = (resourceId: string) =>
      map().querySelector<SVGGElement>(`[data-resource-id="${resourceId}"]`)!;
    const panel = () => el().querySelector<HTMLElement>('[data-testid="place-details"]');
    const detailsBook = () => el().querySelector<HTMLButtonElement>('[data-testid="details-book"]');

    /** Taps a place with the keyboard and answers its details requests. */
    async function tap(resourceId: string): Promise<void> {
      place(resourceId).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      fixture.detectChanges();
      http.expectOne(`/api/v1/floors/f1/resources/${resourceId}`).flush(deskDetails);
      flushAvailability();
      await tick();
      await settle();
    }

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

    it('opens the details of a tapped place and closes them with ×', async () => {
      await pickUpcomingMonday();
      await tap('r2');

      expect(panel()!.textContent).toContain('Desk 2');
      expect(panel()!.querySelector('[data-testid="capacity"]')!.textContent).toBe('1');
      expect(panel()!.querySelector('[data-testid="equipment"]')!.textContent).toContain('Monitor');
      expect(panel()!.querySelector('[data-testid="taken"]')!.textContent).toContain('Ana Pop');
      expect(map().querySelectorAll('[data-selected]')).toHaveLength(1);

      panel()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
      fixture.detectChanges();
      expect(panel()).toBeNull();
      expect(map().querySelectorAll('[data-selected]')).toHaveLength(0);
    });

    it('books a free place from its details, then closes them and shows it as booked by me', async () => {
      const date = await pickUpcomingMonday();
      await tap('r1');

      detailsBook()!.click();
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
      availabilityRequests().forEach((r) => r.flush(withStatus('r1', 'BOOKED_BY_ME')));
      await settle();

      expect(panel()).toBeNull();
      expect(place('r1').getAttribute('data-status')).toBe('BOOKED_BY_ME');
    });

    it('turns the next free slot of a booked place into the picked time and books it for that time', async () => {
      const date = await pickUpcomingMonday();
      await tap('r2');
      expect(detailsBook()!.disabled).toBe(true);
      expect(panel()!.querySelector('[data-testid="next-free"]')!.textContent).toContain(
        '13:00–18:00',
      );

      panel()!.querySelector<HTMLButtonElement>('[data-testid="next-free"] button')!.click();
      fixture.detectChanges();
      const [req] = availabilityRequests();
      expect(req.request.params.get('from')).toBe(`${date}T11:00:00.000Z`);
      expect(req.request.params.get('to')).toBe(`${date}T16:00:00.000Z`);
      req.flush(withStatus('r2', 'FREE'));
      await settle();
      expect(el().querySelector<HTMLInputElement>('#book-whole-day')!.checked).toBe(false);
      expect(el().querySelector<HTMLInputElement>('#book-start')!.value).toBe('13:00');

      detailsBook()!.click();
      fixture.detectChanges();
      el().querySelector('dialog form')!.dispatchEvent(new Event('submit'));
      const post = http.expectOne('/api/v1/bookings/desk');
      expect(post.request.body).toEqual({ resourceId: 'r2', date, mode: 'AFTERNOON' });
      post.flush({ code: 'BOOKING_CONFLICT' }, { status: 409, statusText: 'Conflict' });
      await tick();
      // Someone else was faster: the map and the details are asked for again.
      http.expectOne('/api/v1/floors/f1/resources/r2').flush(deskDetails);
      availabilityRequests().forEach((r) => r.flush(withStatus('r2', 'BOOKED')));
      await settle();

      expect(el().querySelector('dialog [role="alert"]')?.textContent).toContain(
        'Someone else has just booked this place',
      );
      expect(place('r2').getAttribute('data-status')).toBe('BOOKED');
      expect(detailsBook()!.disabled).toBe(true);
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
      await tap('r1');
      expect(panel()).not.toBeNull();

      const floor = select('#book-floor');
      floor.value = 'f0';
      floor.dispatchEvent(new Event('change'));
      await openFloor('f0', savedPlan('f0'));

      expect(panel()).toBeNull();
      expect(place('r1')).not.toBeNull();
    });
  });

  describe('deep-link from Search ("Show on map")', () => {
    it('opens the requested building, floor, date, time range and highlights the resource', async () => {
      TestBed.resetTestingModule();
      const deepUser = signal<User | null>({
        id: 'u1',
        email: 'u@example.com',
        role: 'USER',
        twoFactorEnabled: false,
        createdAt: '2026-11-01T00:00:00Z',
        preferences: { defaultBuildingId: 'b1', defaultFloorId: 'f0' },
      });
      TestBed.configureTestingModule({
        providers: [
          ...provideTestBackend(),
          { provide: AuthStore, useValue: { user: deepUser.asReadonly() } },
          {
            provide: ActivatedRoute,
            useValue: {
              snapshot: {
                queryParamMap: convertToParamMap({
                  buildingId: 'b2',
                  floorId: 'f1',
                  resourceId: 'r1',
                  date: MONDAY,
                  start: '10:00',
                  end: '12:00',
                }),
              },
            },
          },
        ],
      });
      http = TestBed.inject(HttpTestingController);
      fixture = TestBed.createComponent(Book);
      fixture.detectChanges();

      http.expectOne('/api/v1/bookings/desk/settings').flush({
        halfDaySplit: '13:00:00',
        maxDaysAhead: 90,
        stepMinutes: 15,
      });
      http.expectOne('/api/v1/buildings').flush([building('b1', 'Main'), building('b2', 'Annex')]);
      await tick();
      http.expectOne('/api/v1/buildings/b2/floors').flush([
        { id: 'f0', buildingId: 'b2', name: 'Ground', number: 0, sortOrder: 0, createdAt: '' },
        { id: 'f1', buildingId: 'b2', name: 'First', number: 1, sortOrder: 1, createdAt: '' },
      ]);
      await tick();
      http.expectOne('/api/v1/floors/f1/plan').flush(savedPlan('f1'));
      flushAvailability('f1');
      await settle();
      http
        .expectOne('/api/v1/floors/f1/background')
        .flush({ code: 'FLOOR_BACKGROUND_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
      http.expectOne('/api/v1/floors/f1/resources/r1').flush({ ...deskDetails, id: 'r1', name: 'Desk 1' });
      flushAvailability('f1');
      await settle();

      expect(select('#book-building').value).toBe('b2');
      expect(select('#book-floor').value).toBe('f1');
      expect(el().querySelector<HTMLInputElement>('#book-date')!.value).toBe(MONDAY);
      expect(el().querySelector<HTMLInputElement>('#book-start')!.value).toBe('10:00');
      expect(el().querySelector<HTMLInputElement>('#book-end')!.value).toBe('12:00');
      expect(el().querySelector('[data-selected]')).not.toBeNull();
      expect(el().querySelector('[data-testid="place-details"]')?.textContent).toContain('Desk 1');
    });
  });
});
