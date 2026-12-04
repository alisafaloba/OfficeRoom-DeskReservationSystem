import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { BookingSummary, ResourceAvailability } from '@app/booking/models/floor-availability';
import { statusLabel } from '@app/booking/ui/availability-look';
import { StatusIcon } from '@app/booking/ui/status-icon/status-icon';
import { DayBooking, dayBookings, nextFreeSlot } from '@app/booking/util/day-schedule';
import { LocalSlot, minutes } from '@app/booking/util/desk-slots';
import { bookableAsDesk, placeTypeLabel } from '@app/booking/util/places';
import { Resource } from '@app/spaces/models/resource';

/** A stretch of the timeline, as a share of the day shown. */
interface Segment {
  readonly left: number;
  readonly width: number;
}

/** What the panel says instead of offering Book. */
type Reason = 'MEETING_ROOM' | 'NOT_BOOKABLE' | 'UNAVAILABLE' | 'BOOKED' | 'BOOKED_BY_ME' | null;

/**
 * The details of a place picked on the map (E4.T3): name, type, capacity, equipment, notes, its
 * status in the picked time and the whole day's bookings on a timeline. Book is offered only when
 * the place is free in the picked time; otherwise the panel says who booked it and when, and
 * offers the next free slot of the day, which the page can turn into the picked time.
 */
@Component({
  selector: 'app-place-details',
  imports: [StatusIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './place-details.html',
})
export class PlaceDetails {
  /** The place with its status and bookings in the picked time. */
  readonly place = input.required<ResourceAvailability>();
  /** Capacity, equipment, notes; null while loading. */
  readonly resource = input<Resource | null>(null);
  /** The place's bookings over the whole day; null while loading. */
  readonly bookings = input<readonly BookingSummary[] | null>(null);
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  /** `YYYY-MM-DD` and zone of the day shown. */
  readonly date = input.required<string>();
  readonly timeZone = input.required<string>();
  /** Opening hours that day; null when the building is closed. */
  readonly hours = input<LocalSlot | null>(null);
  /** The time picked on the map; null for the whole day. */
  readonly range = input<LocalSlot | null>(null);
  /** No free slot is offered before this (`HH:mm`), e.g. now on today. */
  readonly earliest = input('00:00');
  /** The server's time grid; null until the booking settings are loaded. */
  readonly stepMinutes = input<number | null>(null);

  readonly book = output<void>();
  /** Make this the picked time on the map. */
  readonly useSlot = output<LocalSlot>();
  readonly closed = output<void>();
  readonly retry = output<void>();

  protected readonly statusLabel = statusLabel;
  protected readonly typeLabel = placeTypeLabel;

  protected readonly schedule = computed<readonly DayBooking[] | null>(() => {
    const bookings = this.bookings();
    return bookings ? dayBookings(bookings, this.date(), this.timeZone()) : null;
  });

  protected readonly reason = computed<Reason>(() => {
    const place = this.place();
    if (!place.bookable) return 'NOT_BOOKABLE';
    if (place.type === 'MEETING_ROOM') return 'MEETING_ROOM';
    if (!bookableAsDesk(place)) return 'NOT_BOOKABLE';
    return place.status === 'FREE' ? null : place.status;
  });

  protected readonly canBook = computed(
    () => this.reason() === null && this.stepMinutes() !== null,
  );

  /** Offered while the place is taken in the picked time, from the picked start onwards. */
  protected readonly nextFree = computed(() => {
    const reason = this.reason();
    const schedule = this.schedule();
    const step = this.stepMinutes();
    if ((reason !== 'BOOKED' && reason !== 'BOOKED_BY_ME') || !schedule || !step) return null;
    const pickedStart = this.range()?.start ?? '00:00';
    const from = pickedStart > this.earliest() ? pickedStart : this.earliest();
    return nextFreeSlot(schedule, this.hours(), from, step);
  });

  /** The bookings that make the place taken in the picked time: who and when. */
  protected readonly taken = computed(() => {
    const range = this.range();
    const all = this.schedule() ?? [];
    return range ? all.filter((b) => b.start < range.end && b.end > range.start) : all;
  });

  /** The day the timeline spans: the opening hours, or the whole day when closed. */
  private readonly span = computed(() => this.hours() ?? { start: '00:00', end: '24:00' });

  protected readonly segments = computed(() =>
    (this.schedule() ?? []).map((b) => ({ ...this.segment(b), mine: b.booking.mine })),
  );

  protected readonly picked = computed(() => {
    const range = this.range();
    return range ? this.segment(range) : null;
  });

  protected time(slot: LocalSlot): string {
    return `${slot.start}–${slot.end}`;
  }

  /** Clipped to the span; a booking outside the opening hours shows as a sliver at the edge. */
  private segment(slot: LocalSlot): Segment {
    const span = this.span();
    const from = minutes(span.start);
    const length = Math.max(minutes(span.end) - from, 1);
    const clip = (m: number) => Math.min(Math.max(m - from, 0), length);
    const left = clip(minutes(slot.start));
    const right = clip(minutes(slot.end));
    return { left: (left / length) * 100, width: (Math.max(right - left, 0) / length) * 100 };
  }
}
