import { Booking } from './desk-booking';

/** A colleague as the user search answers it (`GET /api/v1/users/search`): no account data. */
export interface Colleague {
  readonly id: string;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly email: string;
}

/** Limits the server enforces on a meeting (E5.T4); the form checks them first. */
export const MEETING_TITLE_MAX = 120;
export const MEETING_DESCRIPTION_MAX = 2000;

/** The date and times are wall-clock values in the building's time zone. */
export interface MeetingBookingInput {
  readonly resourceId: string;
  /** `YYYY-MM-DD` */
  readonly date: string;
  /** `HH:mm` */
  readonly startTime: string;
  /** `HH:mm` */
  readonly endTime: string;
  readonly title: string;
  readonly description: string | null;
  readonly attendeeIds: readonly string[];
}

/** How the user takes part in a booking. */
export type BookingRole = 'ORGANISER' | 'INVITED';

/** The stored meeting, its times in the building's zone (`HH:mm:ss`) and who is invited. */
export interface MeetingBooking {
  readonly booking: Booking;
  readonly timeZone: string;
  readonly date: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly attendees: readonly Colleague[];
  readonly role: BookingRole;
}

/** "Ana Albu", or the e-mail for a colleague without a name. */
export function colleagueName(c: Colleague): string {
  const name = [c.firstName, c.lastName].filter((part) => !!part?.trim()).join(' ');
  return name || c.email;
}
