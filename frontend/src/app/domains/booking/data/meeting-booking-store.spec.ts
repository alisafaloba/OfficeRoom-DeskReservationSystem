import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { provideTestBackend } from '@app-testing/test-backend';
import { MeetingBooking, MeetingBookingInput } from '@app/booking/models/meeting-booking';
import { MeetingBookingStore } from './meeting-booking-store';

const URL = '/api/v1/bookings/meeting-room';

const input: MeetingBookingInput = {
  resourceId: 'r5',
  date: '2026-12-14',
  startTime: '10:00',
  endTime: '11:00',
  title: 'Retro',
  description: null,
  attendeeIds: ['u2'],
};

const stored: MeetingBooking = {
  booking: {
    id: 'm1',
    resourceId: 'r5',
    userId: 'u1',
    type: 'MEETING_ROOM',
    title: 'Retro',
    description: null,
    startsAt: '2026-12-14T08:00:00Z',
    endsAt: '2026-12-14T09:00:00Z',
    status: 'CONFIRMED',
    cancelReason: null,
    attendeeIds: ['u2'],
    createdAt: '2026-12-08T00:00:00Z',
    updatedAt: '2026-12-08T00:00:00Z',
  },
  timeZone: 'Europe/Bucharest',
  date: '2026-12-14',
  startTime: '10:00:00',
  endTime: '11:00:00',
  attendees: [{ id: 'u2', firstName: 'Ana', lastName: 'Pop', email: 'ana@x.ro' }],
  role: 'ORGANISER',
};

const room = { id: 'r5', floorId: 'f1', name: 'Sala Napoca', type: 'MEETING_ROOM', capacity: 8 };

describe('MeetingBookingStore', () => {
  let store: MeetingBookingStore;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...provideTestBackend(), MeetingBookingStore] });
    store = TestBed.inject(MeetingBookingStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function refused(code: string, status: number, detail?: string): Promise<void> {
    const result = store.book(input);
    http.expectOne(URL).flush({ code, detail }, { status, statusText: 'Error' });
    expect(await result).toBeNull();
  }

  it('loads the room for its capacity when a dialog opens', async () => {
    const opening = store.open('f1', 'r5');
    expect(store.room()).toBeNull();
    http.expectOne('/api/v1/floors/f1/resources/r5').flush(room);
    await opening;

    expect(store.room()?.capacity).toBe(8);
  });

  it('keeps only the latest room when dialogs open quickly one after the other', async () => {
    const first = store.open('f1', 'r5');
    const second = store.open('f1', 'r6');
    http.expectOne('/api/v1/floors/f1/resources/r6').flush({ ...room, id: 'r6', capacity: 4 });
    await second;
    http.expectOne('/api/v1/floors/f1/resources/r5').flush(room);
    await first;

    expect(store.room()?.id).toBe('r6');
  });

  it('says when the room could not be loaded, and forgets everything on close', async () => {
    const opening = store.open('f1', 'r5');
    http
      .expectOne('/api/v1/floors/f1/resources/r5')
      .flush({ code: 'RESOURCE_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    await opening;
    expect(store.roomError()).toBe('This room no longer exists.');

    store.close();
    expect(store.roomError()).toBeNull();
    expect(store.room()).toBeNull();
  });

  it('posts the input and keeps the confirmation', async () => {
    const result = store.book(input);
    expect(store.saving()).toBe(true);
    const post = http.expectOne(URL);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual(input);
    post.flush(stored);

    expect(await result).toEqual(stored);
    expect(store.saving()).toBe(false);
    expect(store.confirmation()).toEqual(stored);
    expect(store.error()).toBeNull();
  });

  it('explains a conflict and keeps its code, so the page can reload the map', async () => {
    await refused('BOOKING_CONFLICT', 409);

    expect(store.error()).toContain('This room is already booked for that time.');
    expect(store.errorCode()).toBe('BOOKING_CONFLICT');
    expect(store.confirmation()).toBeNull();
  });

  it('explains a full room', async () => {
    await refused('ROOM_CAPACITY_EXCEEDED', 400);

    expect(store.error()).toContain('does not have enough seats');
  });

  it('names the deactivated attendees the server reports', async () => {
    await refused(
      'ATTENDEE_INACTIVE',
      400,
      'Deactivated users cannot be invited: gone@x.ro, left@x.ro',
    );

    expect(store.error()).toBe(
      'These people can no longer be invited: gone@x.ro, left@x.ro. Remove them and try again.',
    );
  });

  it('falls back to a general message for a deactivated attendee without details', async () => {
    await refused('ATTENDEE_INACTIVE', 400);

    expect(store.error()).toContain('Someone on the list can no longer be invited');
  });

  it('says when the server is not reachable', async () => {
    const result = store.book(input);
    http.expectOne(URL).error(new ProgressEvent('error'), { status: 0 });
    await result;

    expect(store.error()).toBe('The server is not reachable.');
    expect(store.errorCode()).toBeNull();
  });

  it('forgets the last result on reset', async () => {
    await refused('BOOKING_IN_PAST', 400);
    store.reset();

    expect(store.error()).toBeNull();
    expect(store.errorCode()).toBeNull();
  });
});
