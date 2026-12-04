import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { provideTestBackend } from '@app-testing/test-backend';
import { FloorAvailability } from '@app/booking/models/floor-availability';
import { addDays, todayIn, zonedToUtc } from '@app/booking/util/desk-slots';
import { AuthStore } from '@app/shared/auth/data/auth-store';
import { User, UserPreferences } from '@app/shared/auth/models/auth';
import { Building, WEEKDAYS } from '@app/spaces/models/building';
import { Floor } from '@app/spaces/models/floor';
import { FloorPlanDocument } from '@app/spaces/models/floor-plan';
import { BookStore } from './book-store';

const building = (id: string, timeZone = 'Europe/Bucharest'): Building => ({
  id,
  name: `Building ${id}`,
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

const floor = (id: string, buildingId = 'b1'): Floor => ({
  id,
  buildingId,
  name: `Floor ${id}`,
  number: 0,
  sortOrder: 0,
  createdAt: '2026-11-10T00:00:00Z',
});

const availability = (floorId: string): FloorAvailability => ({
  floorId,
  from: '',
  to: '',
  resources: [],
});

const plan = (floorId: string, saved = true): FloorPlanDocument => ({
  floorId,
  version: saved ? 1 : null,
  schemaVersion: 1,
  elements: saved
    ? [{ id: 'd1', type: 'DESK', position: { x: 0, y: 0 }, width: 140, height: 70, rotation: 0 }]
    : [],
  updatedAt: null,
  updatedBy: null,
});

const tick = () => new Promise((resolve) => setTimeout(resolve));

describe('BookStore', () => {
  let store: BookStore;
  let http: HttpTestingController;
  const user = signal<User | null>(null);

  const signedInWith = (preferences: UserPreferences | null) =>
    user.set({
      id: 'u1',
      email: 'a@b.c',
      role: 'USER',
      twoFactorEnabled: false,
      createdAt: '2026-10-29T00:00:00Z',
      preferences,
    });

  const availabilityRequest = (floorId: string): TestRequest =>
    http.expectOne((r) => r.url === `/api/v1/floors/${floorId}/availability`);
  const planRequest = (floorId: string): TestRequest =>
    http.expectOne(`/api/v1/floors/${floorId}/plan`);

  /** Answers the floor's plan and availability requests. */
  function flushFloor(floorId: string, saved = true): void {
    planRequest(floorId).flush(plan(floorId, saved));
    availabilityRequest(floorId).flush(availability(floorId));
  }

  async function load(buildings: Building[], floors: Record<string, Floor[]>): Promise<string> {
    const done = store.load();
    http.expectOne('/api/v1/buildings').flush(buildings);
    await tick();
    const open = http.expectOne((r) => r.url.endsWith('/floors'));
    const buildingId = open.request.url.split('/')[4];
    open.flush(floors[buildingId]);
    await tick();
    const floorId = store.floorId()!;
    flushFloor(floorId);
    await done;
    return floorId;
  }

  beforeEach(() => {
    signedInWith(null);
    TestBed.configureTestingModule({
      providers: [...provideTestBackend(), BookStore, { provide: AuthStore, useValue: { user } }],
    });
    store = TestBed.inject(BookStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it("opens the user's default building and floor on today's date, midnight to midnight", async () => {
    signedInWith({ defaultBuildingId: 'b2', defaultFloorId: 'f22' });
    const done = store.load();
    http.expectOne('/api/v1/buildings').flush([building('b1'), building('b2', 'America/New_York')]);
    await tick();
    http.expectOne('/api/v1/buildings/b2/floors').flush([floor('f21', 'b2'), floor('f22', 'b2')]);
    await tick();

    const today = todayIn('America/New_York');
    const req = availabilityRequest('f22');
    expect(req.request.params.get('from')).toBe(
      zonedToUtc(today, '00:00', 'America/New_York').toISOString(),
    );
    expect(req.request.params.get('to')).toBe(
      zonedToUtc(addDays(today, 1), '00:00', 'America/New_York').toISOString(),
    );
    req.flush(availability('f22'));
    planRequest('f22').flush(plan('f22'));
    await done;

    expect(store.building()?.id).toBe('b2');
    expect(store.floorId()).toBe('f22');
    expect(store.date()).toBe(today);
    expect(store.range()).toBeNull();
    expect(store.hasPlan()).toBe(true);
    expect(store.availability()?.floorId).toBe('f22');
    expect(store.loading()).toBe(false);
  });

  it('falls back to the first building and floor when there are no preferences', async () => {
    const floorId = await load([building('b1'), building('b2')], {
      b1: [floor('f1'), floor('f2')],
    });

    expect(store.building()?.id).toBe('b1');
    expect(floorId).toBe('f1');
  });

  it('falls back to the first building and floor when the preferred ones are gone', async () => {
    signedInWith({ defaultBuildingId: 'deleted', defaultFloorId: 'deleted' });
    const floorId = await load([building('b1')], { b1: [floor('f1'), floor('f2')] });

    expect(store.building()?.id).toBe('b1');
    expect(floorId).toBe('f1');
  });

  it('opens another building on its first floor, keeping the day, and the default floor again on the way back', async () => {
    signedInWith({ defaultBuildingId: 'b1', defaultFloorId: 'f2' });
    await load([building('b1'), building('b2')], { b1: [floor('f1'), floor('f2')] });
    const dated = store.selectDate('2026-12-07');
    availabilityRequest('f2').flush(availability('f2'));
    await dated;

    const other = store.selectBuilding('b2');
    http.expectOne('/api/v1/buildings/b2/floors').flush([floor('f21', 'b2')]);
    await tick();
    flushFloor('f21');
    await other;
    expect(store.floorId()).toBe('f21');
    expect(store.date()).toBe('2026-12-07');

    const back = store.selectBuilding('b1');
    http.expectOne('/api/v1/buildings/b1/floors').flush([floor('f1'), floor('f2')]);
    await tick();
    flushFloor('f2');
    await back;
    expect(store.floorId()).toBe('f2');
  });

  it('asks only for the availability of the picked time range, keeping the plan and the old colours meanwhile', async () => {
    await load([building('b1')], { b1: [floor('f1')] });
    const loadedPlan = store.plan();
    const dated = store.selectDate('2026-12-07');
    availabilityRequest('f1').flush(availability('f1'));
    await dated;

    const done = store.selectRange({ start: '09:30', end: '12:00' });
    const req = availabilityRequest('f1');
    expect(req.request.params.get('from')).toBe('2026-12-07T07:30:00.000Z');
    expect(req.request.params.get('to')).toBe('2026-12-07T10:00:00.000Z');
    expect(store.availability()).not.toBeNull();
    expect(store.loading()).toBe(true);
    req.flush(availability('f1'));
    await done;

    expect(store.range()).toEqual({ start: '09:30', end: '12:00' });
    expect(store.plan()).toBe(loadedPlan);
    expect(store.loading()).toBe(false);
  });

  it('goes back to the whole day and ignores a range that ends before it starts', async () => {
    await load([building('b1')], { b1: [floor('f1')] });

    await store.selectRange({ start: '12:00', end: '09:00' });
    expect(store.range()).toBeNull();

    const ranged = store.selectRange({ start: '09:00', end: '10:00' });
    availabilityRequest('f1').flush(availability('f1'));
    await ranged;
    const whole = store.selectRange(null);
    const req = availabilityRequest('f1');
    const today = store.date()!;
    expect(req.request.params.get('from')).toBe(
      zonedToUtc(today, '00:00', 'Europe/Bucharest').toISOString(),
    );
    req.flush(availability('f1'));
    await whole;
    expect(store.range()).toBeNull();
  });

  it('treats a floor that was never saved as one without a plan', async () => {
    const done = store.load();
    http.expectOne('/api/v1/buildings').flush([building('b1')]);
    await tick();
    http.expectOne('/api/v1/buildings/b1/floors').flush([floor('f1')]);
    await tick();
    flushFloor('f1', false);
    await done;

    expect(store.planLoaded()).toBe(true);
    expect(store.hasPlan()).toBe(false);
  });

  it('keeps only the answers to the latest floor when an older one arrives later', async () => {
    await load([building('b1')], { b1: [floor('f1'), floor('f2')] });

    const first = store.selectFloor('f1');
    const second = store.selectFloor('f2');
    const [olderPlan, olderAvailability] = [planRequest('f1'), availabilityRequest('f1')];
    flushFloor('f2');
    await second;
    olderPlan.flush(plan('f1'));
    olderAvailability.flush(availability('f1'));
    await first;

    expect(store.floorId()).toBe('f2');
    expect(store.plan()?.floorId).toBe('f2');
    expect(store.availability()?.floorId).toBe('f2');
  });

  it('still shows the new floor plan when the day changes while it loads', async () => {
    await load([building('b1')], { b1: [floor('f1'), floor('f2')] });

    const floorDone = store.selectFloor('f2');
    const dateDone = store.selectDate('2026-12-08');
    const [stale, fresh] = http.match((r) => r.url === '/api/v1/floors/f2/availability');
    expect(fresh.request.params.get('from')).toBe('2026-12-07T22:00:00.000Z');
    fresh.flush(availability('f2'));
    stale.flush({ ...availability('f2'), from: 'stale' });
    planRequest('f2').flush(plan('f2'));
    await Promise.all([floorDone, dateDone]);

    expect(store.plan()?.floorId).toBe('f2');
    expect(store.availability()?.from).toBe('');
  });

  it('loads the same floor, day and range again on refresh', async () => {
    await load([building('b1')], { b1: [floor('f1')] });
    const dated = store.selectDate('2026-12-07');
    availabilityRequest('f1').flush(availability('f1'));
    await dated;

    const done = store.refresh();
    const req = availabilityRequest('f1');
    expect(req.request.params.get('from')).toBe('2026-12-06T22:00:00.000Z');
    expect(req.request.params.get('to')).toBe('2026-12-07T22:00:00.000Z');
    req.flush(availability('f1'));
    await done;
  });

  it('says so when the server cannot be reached', async () => {
    const done = store.load();
    http.expectOne('/api/v1/buildings').error(new ProgressEvent('error'), { status: 0 });
    await done;

    expect(store.error()).toContain('not reachable');
    expect(store.loading()).toBe(false);
  });

  it('shows a message when the plan cannot be loaded', async () => {
    const done = store.load();
    http.expectOne('/api/v1/buildings').flush([building('b1')]);
    await tick();
    http.expectOne('/api/v1/buildings/b1/floors').flush([floor('f1')]);
    await tick();
    planRequest('f1').flush(null, { status: 500, statusText: 'Error' });
    availabilityRequest('f1').flush(availability('f1'));
    await done;

    expect(store.error()).toContain('could not be loaded');
    expect(store.loading()).toBe(false);
  });
});
