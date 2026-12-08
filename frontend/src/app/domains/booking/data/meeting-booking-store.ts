import { HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MeetingBooking, MeetingBookingInput } from '@app/booking/models/meeting-booking';
import { ResourcesClient } from '@app/spaces/data/resources-client';
import { Resource } from '@app/spaces/models/resource';
import { MeetingBookingClient } from './meeting-booking-client';

/**
 * State of one meeting room booking dialog (E5.T4): the room itself (for its capacity) and the
 * booking. Provided by the page that opens the dialog, so every dialog starts clean.
 */
@Injectable()
export class MeetingBookingStore {
  private readonly client = inject(MeetingBookingClient);
  private readonly resources = inject(ResourcesClient);

  private readonly _room = signal<Resource | null>(null);
  private readonly _roomError = signal<string | null>(null);
  private readonly _saving = signal(false);
  private readonly _error = signal<string | null>(null);
  private readonly _errorCode = signal<string | null>(null);
  private readonly _confirmation = signal<MeetingBooking | null>(null);
  private run = 0;

  /** The room with its capacity; null while it loads. */
  readonly room = this._room.asReadonly();
  readonly roomError = this._roomError.asReadonly();
  readonly saving = this._saving.asReadonly();
  readonly error = this._error.asReadonly();
  /** The server's error code behind `error`, e.g. BOOKING_CONFLICT; null for other failures. */
  readonly errorCode = this._errorCode.asReadonly();
  /** The stored meeting once the server accepted it. */
  readonly confirmation = this._confirmation.asReadonly();

  /** Starts a new dialog for the room: forgets the last one and loads the room's capacity. */
  async open(floorId: string, resourceId: string): Promise<void> {
    const run = ++this.run;
    this.reset();
    this._room.set(null);
    this._roomError.set(null);
    try {
      const room = await firstValueFrom(this.resources.get(floorId, resourceId));
      if (run === this.run) this._room.set(room);
    } catch (error) {
      if (run === this.run) this._roomError.set(describe(error));
    }
  }

  /** Resolves to the meeting, or `null` when the server refused it (see `error`). */
  async book(input: MeetingBookingInput): Promise<MeetingBooking | null> {
    this._saving.set(true);
    this._error.set(null);
    this._errorCode.set(null);
    try {
      const booking = await firstValueFrom(this.client.book(input));
      this._confirmation.set(booking);
      return booking;
    } catch (error) {
      this._error.set(describe(error));
      this._errorCode.set(codeOf(error) ?? null);
      return null;
    } finally {
      this._saving.set(false);
    }
  }

  /** Forgets the last result, for another try in the same dialog. */
  reset(): void {
    this._error.set(null);
    this._errorCode.set(null);
    this._confirmation.set(null);
  }

  /** The dialog is gone: answers still on their way are ignored. */
  close(): void {
    this.run++;
    this.reset();
    this._room.set(null);
    this._roomError.set(null);
  }
}

function codeOf(error: unknown): string | undefined {
  return error instanceof HttpErrorResponse
    ? (error.error as { code?: string } | null)?.code
    : undefined;
}

/** The server's message where it names something the user can fix, e.g. who is deactivated. */
function detailOf(error: unknown): string | null {
  return error instanceof HttpErrorResponse
    ? ((error.error as { detail?: string } | null)?.detail ?? null)
    : null;
}

function describe(error: unknown): string {
  switch (codeOf(error)) {
    case 'BOOKING_CONFLICT':
      return $localize`:@@meetingBooking.err.conflict:This room is already booked for that time. The map now shows the latest bookings: pick another time or room.`;
    case 'ROOM_CAPACITY_EXCEEDED':
      return $localize`:@@meetingBooking.err.capacity:The room does not have enough seats for everyone. Invite fewer people or pick a bigger room.`;
    case 'ATTENDEE_INACTIVE': {
      const detail = detailOf(error);
      const who = detail?.includes(':') ? detail.slice(detail.indexOf(':') + 1).trim() : '';
      return who
        ? $localize`:@@meetingBooking.err.inactiveNamed:These people can no longer be invited: ${who}:who:. Remove them and try again.`
        : $localize`:@@meetingBooking.err.inactive:Someone on the list can no longer be invited. Remove them and try again.`;
    }
    case 'ATTENDEE_NOT_FOUND':
      return $localize`:@@meetingBooking.err.attendeeNotFound:Someone on the list no longer exists. Remove them and try again.`;
    case 'RESOURCE_UNAVAILABLE':
      return $localize`:@@meetingBooking.err.unavailable:This room is not available at that time.`;
    case 'OUTSIDE_OPENING_HOURS':
      return $localize`:@@meetingBooking.err.outsideHours:The building is closed at this time.`;
    case 'BOOKING_IN_PAST':
      return $localize`:@@meetingBooking.err.inPast:This time has already passed.`;
    case 'BOOKING_TOO_FAR_AHEAD':
      return $localize`:@@meetingBooking.err.tooFarAhead:This date is too far ahead to book.`;
    case 'INVALID_TIME_RANGE':
      return $localize`:@@meetingBooking.err.range:The start time must be before the end time.`;
    case 'RESOURCE_NOT_BOOKABLE':
      return $localize`:@@meetingBooking.err.notBookable:This room cannot be booked.`;
    case 'RESOURCE_NOT_FOUND':
      return $localize`:@@meetingBooking.err.notFound:This room no longer exists.`;
    case 'VALIDATION_FAILED':
      return $localize`:@@meetingBooking.err.validation:Please check your input.`;
  }
  if (error instanceof HttpErrorResponse && error.status === 0) {
    return $localize`:@@meetingBooking.err.unreachable:The server is not reachable.`;
  }
  return $localize`:@@meetingBooking.err.generic:Something went wrong. Please try again.`;
}
