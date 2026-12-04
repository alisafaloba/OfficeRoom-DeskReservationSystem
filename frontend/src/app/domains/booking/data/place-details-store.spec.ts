import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { provideTestBackend } from '@app-testing/test-backend';
import { PlaceDetailsStore } from './place-details-store';

const query = (resourceId: string) => ({
  floorId: 'f1',
  resourceId,
  date: '2026-12-07',
  timeZone: 'Europe/Bucharest',
});

const resource = (id: string) => ({ id, name: id, capacity: 1, equipment: [] });

const day = {
  floorId: 'f1',
  from: '',
  to: '',
  resources: [
    {
      resourceId: 'r1',
      name: 'Desk 1',
      type: 'DESK',
      bookable: true,
      status: 'BOOKED',
      bookings: [
        {
          startsAt: '2026-12-07T06:00:00Z',
          endsAt: '2026-12-07T08:00:00Z',
          title: null,
          bookedBy: 'Ana',
          mine: false,
        },
      ],
    },
  ],
};

describe('PlaceDetailsStore', () => {
  let store: PlaceDetailsStore;
  let http: HttpTestingController;

  const availability = () => http.expectOne((r) => r.url === '/api/v1/floors/f1/availability');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...provideTestBackend(), PlaceDetailsStore] });
    store = TestBed.inject(PlaceDetailsStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it("loads the resource and its bookings over the whole day on the building's clock", async () => {
    const done = store.load(query('r1'));
    http.expectOne('/api/v1/floors/f1/resources/r1').flush(resource('r1'));
    const req = availability();
    expect(req.request.params.get('from')).toBe('2026-12-06T22:00:00.000Z');
    expect(req.request.params.get('to')).toBe('2026-12-07T22:00:00.000Z');
    req.flush(day);
    await done;

    expect(store.resource()?.id).toBe('r1');
    expect(store.dayBookings()).toHaveLength(1);
    expect(store.loading()).toBe(false);
  });

  it('keeps only the latest pick when an older answer arrives later', async () => {
    const first = store.load(query('r1'));
    const [oldResource, oldDay] = [
      http.expectOne('/api/v1/floors/f1/resources/r1'),
      availability(),
    ];
    const second = store.load(query('r2'));
    http.expectOne('/api/v1/floors/f1/resources/r2').flush(resource('r2'));
    availability().flush(day);
    await second;
    oldResource.flush(resource('r1'));
    oldDay.flush(day);
    await first;

    expect(store.resource()?.id).toBe('r2');
    expect(store.dayBookings()).toEqual([]);
  });

  it('keeps what it shows while refreshing the same place', async () => {
    const first = store.load(query('r1'));
    http.expectOne('/api/v1/floors/f1/resources/r1').flush(resource('r1'));
    availability().flush(day);
    await first;

    const refresh = store.load(query('r1'), true);
    expect(store.resource()?.id).toBe('r1');
    http.expectOne('/api/v1/floors/f1/resources/r1').flush(resource('r1'));
    availability().flush(day);
    await refresh;
  });

  it('says when the place is gone', async () => {
    const done = store.load(query('r1'));
    http
      .expectOne('/api/v1/floors/f1/resources/r1')
      .flush(null, { status: 404, statusText: 'Not Found' });
    availability().flush(day);
    await done;

    expect(store.error()).toBe('This place no longer exists.');
  });
});
