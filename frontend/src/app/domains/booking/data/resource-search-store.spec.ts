import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { provideTestBackend } from '@app-testing/test-backend';
import { ResourceSearchResult } from '@app/booking/models/resource-search';
import { ResourceSearchStore } from './resource-search-store';

const sampleResult = (id: string, name: string): ResourceSearchResult => ({
  id,
  name,
  type: 'DESK',
  capacity: 1,
  notes: null,
  buildingId: 'b1',
  buildingName: 'HQ',
  buildingTimeZone: 'Europe/Bucharest',
  floorId: 'f1',
  floorName: 'Ground',
  floorNumber: 0,
  equipment: [{ id: 'eq1', name: 'Monitor' }],
});

describe('ResourceSearchStore', () => {
  let store: ResourceSearchStore;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ResourceSearchStore, ...provideTestBackend()],
    });
    store = TestBed.inject(ResourceSearchStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('loads buildings and equipment catalogues for filters', async () => {
    const load = store.loadFilters();
    http.expectOne('/api/v1/buildings').flush([
      {
        id: 'b1',
        name: 'HQ',
        address: '1 Main St',
        timeZone: 'Europe/Bucharest',
        openingHours: [],
        floorCount: 1,
        createdAt: '2026-11-01T00:00:00Z',
      },
    ]);
    http.expectOne('/api/v1/equipment').flush([{ id: 'eq1', name: 'Monitor' }]);
    await load;

    expect(store.buildings()).toHaveLength(1);
    expect(store.equipment()).toHaveLength(1);
    expect(store.buildingById('b1')?.name).toBe('HQ');
  });

  it('sends all active filters including multiple equipmentIds and paginates', async () => {
    const first = store.search({
      from: '2026-12-10T07:00:00.000Z',
      to: '2026-12-10T15:00:00.000Z',
      type: 'MEETING_ROOM',
      minCapacity: 6,
      equipmentIds: ['eq1', 'eq2'],
      buildingId: 'b1',
      floorId: 'f1',
    });

    const req0 = http.expectOne((r) => r.url === '/api/v1/resources/search');
    expect(req0.request.params.get('from')).toBe('2026-12-10T07:00:00.000Z');
    expect(req0.request.params.get('to')).toBe('2026-12-10T15:00:00.000Z');
    expect(req0.request.params.get('type')).toBe('MEETING_ROOM');
    expect(req0.request.params.get('minCapacity')).toBe('6');
    expect(req0.request.params.getAll('equipmentIds')).toEqual(['eq1', 'eq2']);
    expect(req0.request.params.get('buildingId')).toBe('b1');
    expect(req0.request.params.get('floorId')).toBe('f1');
    expect(req0.request.params.get('page')).toBe('0');
    expect(req0.request.params.get('size')).toBe('20');

    req0.flush({
      content: [sampleResult('r1', 'Room A')],
      page: { size: 20, number: 0, totalElements: 25, totalPages: 2 },
    });
    await first;

    expect(store.results()).toHaveLength(1);
    expect(store.hasPrevious()).toBe(false);
    expect(store.hasNext()).toBe(true);

    const next = store.nextPage();
    const req1 = http.expectOne((r) => r.url === '/api/v1/resources/search');
    expect(req1.request.params.get('page')).toBe('1');
    req1.flush({
      content: [sampleResult('r2', 'Room B')],
      page: { size: 20, number: 1, totalElements: 25, totalPages: 2 },
    });
    await next;

    expect(store.results()[0].name).toBe('Room B');
    expect(store.hasPrevious()).toBe(true);
    expect(store.hasNext()).toBe(false);
  });

  it('drops stale responses when a newer search finishes first', async () => {
    const first = store.search({
      from: '2026-12-10T07:00:00.000Z',
      to: '2026-12-10T15:00:00.000Z',
    });
    const req1 = http.expectOne((r) => r.url === '/api/v1/resources/search');

    const second = store.search({
      from: '2026-12-11T07:00:00.000Z',
      to: '2026-12-11T15:00:00.000Z',
    });
    const req2 = http.expectOne((r) => r.url === '/api/v1/resources/search');

    req2.flush({
      content: [sampleResult('r2', 'Newer')],
      page: { size: 20, number: 0, totalElements: 1, totalPages: 1 },
    });
    req1.flush({
      content: [sampleResult('r1', 'Older')],
      page: { size: 20, number: 0, totalElements: 1, totalPages: 1 },
    });
    await Promise.all([first, second]);

    expect(store.results().map((r) => r.name)).toEqual(['Newer']);
  });
});
