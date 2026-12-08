import { HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BookingSummary } from '@app/booking/models/floor-availability';
import { addDays, zonedToUtc } from '@app/booking/util/desk-slots';
import { ResourcesClient } from '@app/spaces/data/resources-client';
import { Resource } from '@app/spaces/models/resource';
import { FloorAvailabilityClient } from './floor-availability-client';

/** Which place's details to show, on which day. */
export interface PlaceDetailsQuery {
  readonly floorId: string;
  readonly resourceId: string;
  /** `YYYY-MM-DD` on the building's clock. */
  readonly date: string;
  readonly timeZone: string;
}

/**
 * The details of the place picked on the map (E4.T3): the resource itself (capacity, equipment,
 * notes, status reason) and its bookings over the whole day, for the timeline, whatever time
 * range the map shows. Provided by the Book page. Only the latest pick's answers are kept.
 */
@Injectable()
export class PlaceDetailsStore {
  private readonly resources = inject(ResourcesClient);
  private readonly availability = inject(FloorAvailabilityClient);

  private readonly _resource = signal<Resource | null>(null);
  private readonly _dayBookings = signal<readonly BookingSummary[] | null>(null);
  private readonly _loading = signal(false);
  private readonly _error = signal<string | null>(null);
  private run = 0;

  readonly resource = this._resource.asReadonly();
  /** The place's bookings from midnight to midnight, null while they load. */
  readonly dayBookings = this._dayBookings.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();

  /** `keep` refreshes the same place without blanking what is shown meanwhile. */
  async load(query: PlaceDetailsQuery, keep = false): Promise<void> {
    const run = ++this.run;
    if (!keep) {
      this._resource.set(null);
      this._dayBookings.set(null);
    }
    this._error.set(null);
    this._loading.set(true);
    const { floorId, resourceId, date, timeZone } = query;
    const from = zonedToUtc(date, '00:00', timeZone).toISOString();
    const to = zonedToUtc(addDays(date, 1), '00:00', timeZone).toISOString();
    try {
      const [resource, day] = await Promise.all([
        firstValueFrom(this.resources.get(floorId, resourceId)),
        firstValueFrom(this.availability.forFloor(floorId, from, to)),
      ]);
      if (run !== this.run) return;
      this._resource.set(resource);
      this._dayBookings.set(day.resources.find((r) => r.resourceId === resourceId)?.bookings ?? []);
    } catch (error) {
      if (run === this.run) this._error.set(describe(error));
    } finally {
      if (run === this.run) this._loading.set(false);
    }
  }

  clear(): void {
    this.run++;
    this._resource.set(null);
    this._dayBookings.set(null);
    this._loading.set(false);
    this._error.set(null);
  }
}

function describe(error: unknown): string {
  if (error instanceof HttpErrorResponse && error.status === 404) {
    return $localize`:@@placeDetails.err.gone:This place no longer exists.`;
  }
  if (error instanceof HttpErrorResponse && error.status === 0) {
    return $localize`:@@placeDetails.err.unreachable:The server is not reachable.`;
  }
  return $localize`:@@placeDetails.err.generic:The details could not be loaded. Please try again.`;
}
