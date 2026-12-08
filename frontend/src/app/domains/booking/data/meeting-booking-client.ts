import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  Colleague,
  MeetingBooking,
  MeetingBookingInput,
} from '@app/booking/models/meeting-booking';
import { APP_CONFIG } from '@app/shared/config/util/app-config';

/**
 * Thin HTTP layer for meeting room booking (E5.T4): `POST /api/v1/bookings/meeting-room` and the
 * colleague search behind the attendee picker, `GET /api/v1/users/search`.
 */
@Injectable({ providedIn: 'root' })
export class MeetingBookingClient {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).baseUrl;

  book(input: MeetingBookingInput): Observable<MeetingBooking> {
    return this.http.post<MeetingBooking>(`${this.baseUrl}/api/v1/bookings/meeting-room`, input);
  }

  /** Active colleagues whose name or e-mail contains `query`; the server needs 2+ characters. */
  searchColleagues(query: string, limit = 8): Observable<Colleague[]> {
    const params = new HttpParams().set('q', query).set('limit', limit);
    return this.http.get<Colleague[]>(`${this.baseUrl}/api/v1/users/search`, { params });
  }
}
