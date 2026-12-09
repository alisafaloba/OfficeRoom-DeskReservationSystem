import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { provideTestBackend } from '@app-testing/test-backend';
import { ResourceSearchResult } from '@app/booking/models/resource-search';
import { addDays, todayIn, weekdayOf } from '@app/booking/util/desk-slots';
import { NOW } from '@app/booking/util/now';
import { AuthStore } from '@app/shared/auth/data/auth-store';
import { User } from '@app/shared/auth/models/auth';
import { Building, WEEKDAYS } from '@app/spaces/models/building';
import { Search } from './search';

const building = (id: string, name: string, timeZone = 'Europe/Bucharest'): Building => ({
  id,
  name,
  address: '1 Main Street',
  timeZone,
  openingHours: WEEKDAYS.map((dayOfWeek) => ({
    dayOfWeek,
    opensAt: '08:00:00',
    closesAt: '18:00:00',
  })),
  floorCount: 2,
  createdAt: '2026-11-02T00:00:00Z',
});

function upcomingMonday(): string {
  let date = addDays(todayIn('Europe/Bucharest'), 7);
  while (weekdayOf(date) !== 'MONDAY') date = addDays(date, 1);
  return date;
}

const MONDAY = upcomingMonday();

const deskResult: ResourceSearchResult = {
  id: 'r1',
  name: 'Desk 1',
  type: 'DESK',
  capacity: 1,
  notes: 'Window seat',
  buildingId: 'b1',
  buildingName: 'HQ',
  buildingTimeZone: 'Europe/Bucharest',
  floorId: 'f1',
  floorName: 'Ground',
  floorNumber: 0,
  equipment: [
    { id: 'eq1', name: 'Monitor' },
    { id: 'eq2', name: 'Dock' },
  ],
};

const roomResult: ResourceSearchResult = {
  id: 'r2',
  name: 'Boardroom',
  type: 'MEETING_ROOM',
  capacity: 8,
  notes: null,
  buildingId: 'b1',
  buildingName: 'HQ',
  buildingTimeZone: 'Europe/Bucharest',
  floorId: 'f2',
  floorName: 'First',
  floorNumber: 1,
  equipment: [{ id: 'eq1', name: 'Monitor' }],
};

const tick = () => new Promise((resolve) => setTimeout(resolve));

describe('Search page', () => {
  let fixture: ComponentFixture<Search>;
  let http: HttpTestingController;
  let router: Router;
  const sampleUser: User = {
    id: 'u1',
    email: 'u@example.com',
    role: 'USER',
    twoFactorEnabled: false,
    createdAt: '2026-11-01T00:00:00Z',
  };
  const user = signal<User | null>(sampleUser);

  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    user.set(sampleUser);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideTestBackend(),
        { provide: AuthStore, useValue: { user: user.asReadonly() } },
        { provide: NOW, useValue: () => new Date(`${MONDAY}T07:00:00Z`) },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(Search);
  });

  afterEach(() => http.verify());

  async function initPage(
    results: readonly ResourceSearchResult[] = [deskResult, roomResult],
    totalElements = results.length,
    totalPages = results.length > 0 ? 1 : 0,
  ): Promise<void> {
    fixture.detectChanges();
    http.expectOne('/api/v1/buildings').flush([building('b1', 'HQ')]);
    http.expectOne('/api/v1/equipment').flush([
      { id: 'eq1', name: 'Monitor' },
      { id: 'eq2', name: 'Dock' },
    ]);
    http.expectOne('/api/v1/bookings/desk/settings').flush({
      halfDaySplit: '13:00:00',
      maxDaysAhead: 90,
      stepMinutes: 15,
    });
    await tick();
    http.expectOne((r) => r.url === '/api/v1/resources/search').flush({
      content: results,
      page: { size: 20, number: 0, totalElements, totalPages },
    });
    await tick();
    fixture.detectChanges();
  }

  it('renders free results with location, capacity and equipment', async () => {
    await initPage();

    const rows = el().querySelectorAll('[data-testid="search-results"] > li');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Desk 1');
    expect(rows[0].textContent).toContain('HQ · Ground');
    expect(rows[0].textContent).toContain('Capacity: 1');
    expect(rows[0].textContent).toContain('Monitor');
    expect(rows[0].textContent).toContain('Dock');
    expect(rows[1].textContent).toContain('Boardroom');
    expect(rows[1].textContent).toContain('Capacity: 8');
  });

  it('shows a helpful empty-result message when no resources match', async () => {
    await initPage([]);

    const empty = el().querySelector('[data-testid="search-empty"]');
    expect(empty?.textContent).toContain('No free resources match your filters');
    expect(empty?.textContent).toContain('wider time range');
  });

  it('applies filters (type, minCapacity, equipment, building, floor) on submit', async () => {
    await initPage();

    // Pick building -> loads floors
    const buildingSelect = el().querySelector('#search-building') as HTMLSelectElement;
    buildingSelect.value = 'b1';
    buildingSelect.dispatchEvent(new Event('change'));
    http.expectOne('/api/v1/buildings/b1/floors').flush([
      { id: 'f1', buildingId: 'b1', name: 'Ground', number: 0, sortOrder: 0, createdAt: '' },
      { id: 'f2', buildingId: 'b1', name: 'First', number: 1, sortOrder: 1, createdAt: '' },
    ]);
    await tick();
    fixture.detectChanges();

    // Pick floor, type, minCapacity and both equipment checkboxes
    const floorSelect = el().querySelector('#search-floor') as HTMLSelectElement;
    floorSelect.value = 'f2';
    floorSelect.dispatchEvent(new Event('change'));

    const typeSelect = el().querySelector('#search-type') as HTMLSelectElement;
    typeSelect.value = 'MEETING_ROOM';
    typeSelect.dispatchEvent(new Event('change'));

    const capInput = el().querySelector('#search-capacity') as HTMLInputElement;
    capInput.value = '6';
    capInput.dispatchEvent(new Event('input'));

    const eqBoxes = el().querySelectorAll<HTMLInputElement>(
      '[data-testid="equipment-filters"] input[type="checkbox"]',
    );
    eqBoxes[0].dispatchEvent(new Event('change'));
    eqBoxes[1].dispatchEvent(new Event('change'));
    fixture.detectChanges();

    // Submit search
    const form = el().querySelector('[data-testid="search-filters"]') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));

    const req = http.expectOne((r) => r.url === '/api/v1/resources/search');
    expect(req.request.params.get('type')).toBe('MEETING_ROOM');
    expect(req.request.params.get('minCapacity')).toBe('6');
    expect(req.request.params.get('buildingId')).toBe('b1');
    expect(req.request.params.get('floorId')).toBe('f2');
    expect(req.request.params.getAll('equipmentIds')).toEqual(['eq1', 'eq2']);
    req.flush({
      content: [roomResult],
      page: { size: 20, number: 0, totalElements: 1, totalPages: 1 },
    });
    await tick();
    fixture.detectChanges();

    expect(el().querySelectorAll('[data-testid="search-results"] > li')).toHaveLength(1);
  });

  it('navigates to /book with building, floor, resource, date and time when clicking Show on map', async () => {
    await initPage([deskResult]);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const btn = el().querySelector('[data-testid="show-on-map"]') as HTMLButtonElement;
    btn.click();

    expect(navigateSpy).toHaveBeenCalledWith(['/book'], {
      queryParams: {
        buildingId: 'b1',
        floorId: 'f1',
        resourceId: 'r1',
        date: MONDAY,
        start: '09:00',
        end: '17:00',
      },
    });
  });

  it('opens the desk booking dialog pre-filled with the resource and searched time, and refreshes after booking', async () => {
    await initPage([deskResult]);

    const bookBtn = el().querySelector('[data-testid="search-book"]') as HTMLButtonElement;
    bookBtn.click();
    fixture.detectChanges();

    const dialog = el().querySelector('app-desk-booking-form');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('Desk 1');

    // Submit the pre-filled booking form
    const submitBtn = dialog?.querySelector('button[type="submit"]') as HTMLButtonElement;
    submitBtn.click();

    const post = http.expectOne((r) => r.method === 'POST' && r.url === '/api/v1/bookings/desk');
    expect(post.request.body).toEqual({
      resourceId: 'r1',
      date: MONDAY,
      mode: 'CUSTOM',
      startTime: '09:00',
      endTime: '17:00',
    });
    post.flush({
      booking: {
        id: 'bk1',
        resourceId: 'r1',
        userId: 'u1',
        type: 'DESK',
        startsAt: `${MONDAY}T07:00:00Z`,
        endsAt: `${MONDAY}T15:00:00Z`,
        status: 'CONFIRMED',
      },
      timeZone: 'Europe/Bucharest',
      date: MONDAY,
      startTime: '09:00:00',
      endTime: '17:00:00',
    });
    await tick();

    // Results refresh so the booked desk is no longer shown as free
    http.expectOne((r) => r.url === '/api/v1/resources/search').flush({
      content: [],
      page: { size: 20, number: 0, totalElements: 0, totalPages: 0 },
    });
    await tick();
    fixture.detectChanges();

    expect(el().querySelector('[data-testid="search-empty"]')).not.toBeNull();
  });

  it('opens the meeting booking dialog pre-filled for a meeting room and refreshes after booking', async () => {
    await initPage([roomResult]);

    const bookBtn = el().querySelector('[data-testid="search-book"]') as HTMLButtonElement;
    bookBtn.click();
    fixture.detectChanges();

    http.expectOne('/api/v1/floors/f2/resources/r2').flush({
      id: 'r2',
      floorId: 'f2',
      name: 'Boardroom',
      type: 'MEETING_ROOM',
      status: 'AVAILABLE',
      statusReason: null,
      capacity: 8,
      notes: null,
      equipments: [{ id: 'eq1', name: 'Monitor' }],
      createdAt: '2026-11-01T00:00:00Z',
    });
    await tick();
    fixture.detectChanges();

    const dialog = el().querySelector('app-meeting-booking-form');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('Boardroom');

    const titleInput = dialog?.querySelector('#meeting-title') as HTMLInputElement;
    titleInput.value = 'Architecture review';
    titleInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = dialog?.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));

    const post = http.expectOne(
      (r) => r.method === 'POST' && r.url === '/api/v1/bookings/meeting-room',
    );
    expect(post.request.body).toEqual({
      resourceId: 'r2',
      date: MONDAY,
      startTime: '09:00',
      endTime: '17:00',
      title: 'Architecture review',
      description: null,
      attendeeIds: [],
    });
    post.flush({
      booking: {
        id: 'bk2',
        resourceId: 'r2',
        userId: 'u1',
        type: 'MEETING_ROOM',
        startsAt: `${MONDAY}T07:00:00Z`,
        endsAt: `${MONDAY}T15:00:00Z`,
        status: 'CONFIRMED',
      },
      title: 'Architecture review',
      description: null,
      attendees: [],
      timeZone: 'Europe/Bucharest',
      date: MONDAY,
      startTime: '09:00:00',
      endTime: '17:00:00',
    });
    await tick();

    // Results refresh so the booked room is no longer shown as free
    http.expectOne((r) => r.url === '/api/v1/resources/search').flush({
      content: [],
      page: { size: 20, number: 0, totalElements: 0, totalPages: 0 },
    });
    await tick();
    fixture.detectChanges();

    expect(el().querySelector('[data-testid="search-empty"]')).not.toBeNull();
  });

  it('paginates when there are multiple pages', async () => {
    await initPage([deskResult], 25, 2);

    expect(el().querySelector('[data-testid="search-page-info"]')?.textContent?.trim()).toBe(
      '1 / 2',
    );
    const nextBtn = el().querySelector('[data-testid="search-next"]') as HTMLButtonElement;
    nextBtn.click();

    const req = http.expectOne((r) => r.url === '/api/v1/resources/search');
    expect(req.request.params.get('page')).toBe('1');
    req.flush({
      content: [roomResult],
      page: { size: 20, number: 1, totalElements: 25, totalPages: 2 },
    });
    await tick();
    fixture.detectChanges();

    expect(el().querySelector('[data-testid="search-page-info"]')?.textContent?.trim()).toBe(
      '2 / 2',
    );
  });
});
