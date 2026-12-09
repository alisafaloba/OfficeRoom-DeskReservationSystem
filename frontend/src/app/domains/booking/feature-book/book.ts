import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { BookInitialSelection, BookStore } from '@app/booking/data/book-store';
import { DeskBookingStore } from '@app/booking/data/desk-booking-store';
import { MeetingBookingStore } from '@app/booking/data/meeting-booking-store';
import { PlaceDetailsStore } from '@app/booking/data/place-details-store';
import { DeskBookingInput } from '@app/booking/models/desk-booking';
import { MeetingBookingInput } from '@app/booking/models/meeting-booking';
import { ResourceAvailability } from '@app/booking/models/floor-availability';
import { AvailabilityLegend } from '@app/booking/ui/availability-legend/availability-legend';
import { DeskBookingForm } from '@app/booking/ui/desk-booking-form/desk-booking-form';
import { FloorMap } from '@app/booking/ui/floor-map/floor-map';
import { MeetingBookingForm } from '@app/booking/ui/meeting-booking-form/meeting-booking-form';
import { PlaceDetails } from '@app/booking/ui/place-details/place-details';
import { PlaceList } from '@app/booking/ui/place-list/place-list';
import { hoursOn, LocalSlot, zonedNow } from '@app/booking/util/desk-slots';
import { NOW } from '@app/booking/util/now';
import { isMeetingRoom } from '@app/booking/util/places';
import { AuthStore } from '@app/shared/auth/data/auth-store';
import { FloorBackgroundStore } from '@app/spaces/data/floor-background-store';

/** Custom range offered when the day has no opening hours to start from. */
const DEFAULT_RANGE = { start: '09:00', end: '17:00' };

/** Refused because the place changed meanwhile: the map is out of date. */
const STALE_MAP_CODES = new Set(['BOOKING_CONFLICT', 'RESOURCE_UNAVAILABLE']);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

/**
 * Book (E4.T2, E4.T3): pick a building, a floor, a day and a time range, and see the floor's
 * saved plan coloured by what is free in that range. Building and floor start on the user's
 * preferences, the day on today and the range on the whole day. Tapping a place opens its details
 * (capacity, equipment, notes, the day's bookings, the next free slot) and books it for the picked
 * time: a meeting room in the meeting dialog (E5.T4), any other place in the desk booking dialog
 * (E5.T3). After a booking, or when someone else was faster,
 * the map is reloaded. A floor without a plan lists its places.
 */
@Component({
  selector: 'app-book',
  imports: [
    AvailabilityLegend,
    DeskBookingForm,
    FloorMap,
    MeetingBookingForm,
    PlaceDetails,
    PlaceList,
  ],
  providers: [
    BookStore,
    DeskBookingStore,
    FloorBackgroundStore,
    MeetingBookingStore,
    PlaceDetailsStore,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './book.html',
})
export class Book implements OnInit {
  protected readonly store = inject(BookStore);
  protected readonly booking = inject(DeskBookingStore);
  protected readonly meeting = inject(MeetingBookingStore);
  protected readonly auth = inject(AuthStore);
  protected readonly background = inject(FloorBackgroundStore);
  protected readonly details = inject(PlaceDetailsStore);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly clock = inject(NOW);

  /** Resource to highlight once its floor finishes loading from a deep link (e.g. "Show on map"). */
  private pendingHighlight: { readonly floorId: string | null; readonly resourceId: string } | null =
    null;

  /** The place tapped on the map. */
  protected readonly selectedId = signal<string | null>(null);
  /** The place whose desk booking dialog is open. */
  protected readonly bookingFor = signal<ResourceAvailability | null>(null);
  /** The meeting room whose meeting dialog is open. */
  protected readonly meetingFor = signal<ResourceAvailability | null>(null);
  /** "Whole day" is unticked: the map shows the range below. */
  protected readonly custom = signal(false);
  /** The custom range as typed, kept while it is invalid so the user can fix it. */
  protected readonly start = signal(DEFAULT_RANGE.start);
  protected readonly end = signal(DEFAULT_RANGE.end);
  protected readonly rangeInvalid = computed(
    () => !this.start() || !this.end() || !(this.start() < this.end()),
  );

  protected readonly places = computed(() => this.store.availability()?.resources ?? []);
  protected readonly selected = computed(
    () => this.places().find((p) => p.resourceId === this.selectedId()) ?? null,
  );

  /** Opening hours of the picked day; null when the building is closed. */
  protected readonly hours = computed(() => {
    const building = this.store.building();
    const date = this.store.date();
    return building && date ? hoursOn(building, date) : null;
  });

  /** On today, no free slot is offered before the next step mark from now. */
  protected readonly earliest = computed(() => {
    const building = this.store.building();
    if (!building) return '00:00';
    const step = this.booking.settings()?.stepMinutes ?? 1;
    const now = zonedNow(building.timeZone, step, this.clock());
    return now.date === this.store.date() ? now.earliestStart : '00:00';
  });

  /** The details panel; on a phone it sits below the map, possibly below the fold. */
  private readonly panel = viewChild('panel', { read: ElementRef });

  constructor() {
    // Another floor: its own background image, and nothing picked on it yet (unless deep-linked).
    effect(() => {
      const floorId = this.store.floorId();
      untracked(() => {
        if (floorId && this.pendingHighlight) {
          const highlight = this.pendingHighlight;
          this.pendingHighlight = null;
          this.selectedId.set(
            !highlight.floorId || highlight.floorId === floorId ? highlight.resourceId : null,
          );
        } else {
          this.selectedId.set(null);
        }
        if (floorId) void this.background.load(floorId);
      });
    });

    // The picked place's details, for the picked day.
    effect(() => {
      const resourceId = this.selectedId();
      const floorId = this.store.floorId();
      const date = this.store.date();
      const building = this.store.building();
      untracked(() => {
        if (!resourceId || !floorId || !date || !building) {
          this.details.clear();
          return;
        }
        void this.details.load({ floorId, resourceId, date, timeZone: building.timeZone });
      });
    });

    // The panel opens for a tapped place: scroll it into view, if it is not already in view.
    effect(() => {
      const panel = this.panel()?.nativeElement as HTMLElement | undefined;
      panel?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  ngOnInit(): void {
    const initial = this.readDeepLink();
    void this.store.load(initial);
    void this.booking.loadSettings();
  }

  private readDeepLink(): BookInitialSelection | undefined {
    const params = this.route?.snapshot.queryParamMap;
    if (!params) return undefined;
    const buildingId = params.get('buildingId');
    const floorId = params.get('floorId');
    const resourceId = params.get('resourceId');
    const rawDate = params.get('date');
    const date = rawDate && DATE_RE.test(rawDate) ? rawDate : null;
    const rawStart = params.get('start');
    const rawEnd = params.get('end');
    const range: LocalSlot | null =
      rawStart && rawEnd && TIME_RE.test(rawStart) && TIME_RE.test(rawEnd) && rawStart < rawEnd
        ? { start: rawStart, end: rawEnd }
        : null;

    if (range) {
      this.custom.set(true);
      this.start.set(range.start);
      this.end.set(range.end);
    }
    if (resourceId) {
      this.pendingHighlight = { floorId, resourceId };
    }
    if (!buildingId && !floorId && !date && !range) return undefined;
    return { buildingId, floorId, date, range };
  }

  protected onBuilding(event: Event): void {
    void this.store.selectBuilding((event.target as HTMLSelectElement).value);
  }

  protected onFloor(event: Event): void {
    void this.store.selectFloor((event.target as HTMLSelectElement).value);
  }

  protected onDate(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (value) void this.store.selectDate(value);
  }

  /** Unticking "Whole day" starts from the day's opening hours, if the building has any. */
  protected onWholeDay(event: Event): void {
    if ((event.target as HTMLInputElement).checked) {
      this.custom.set(false);
      void this.store.selectRange(null);
      return;
    }
    this.useRange(this.hours() ?? DEFAULT_RANGE);
  }

  protected onStart(event: Event): void {
    this.start.set((event.target as HTMLInputElement).value);
    this.applyRange();
  }

  protected onEnd(event: Event): void {
    this.end.set((event.target as HTMLInputElement).value);
    this.applyRange();
  }

  protected onTapped(resourceId: string | null): void {
    this.selectedId.set(resourceId);
  }

  /** A custom time, e.g. the next free slot from the panel: the map follows. */
  protected useRange(slot: LocalSlot): void {
    this.custom.set(true);
    this.start.set(slot.start);
    this.end.set(slot.end);
    this.applyRange();
  }

  protected open(place: ResourceAvailability): void {
    if (isMeetingRoom(place)) {
      const floorId = this.store.floorId();
      if (!floorId) return;
      this.meetingFor.set(place);
      void this.meeting.open(floorId, place.resourceId);
      return;
    }
    this.booking.reset();
    this.bookingFor.set(place);
  }

  /**
   * Booked: the panel closes and the map shows the place as booked by me. Refused because the
   * map was out of date (someone else was faster): the map and the panel are reloaded, and the
   * dialog says what happened.
   */
  protected async book(input: DeskBookingInput): Promise<void> {
    if (await this.booking.book(input)) {
      this.selectedId.set(null);
      await this.store.refresh();
    } else if (STALE_MAP_CODES.has(this.booking.errorCode() ?? '')) {
      await Promise.all([this.store.refresh(), this.reloadDetails()]);
    }
  }

  /** Booked: as for a desk, the panel closes and the map reloads; a stale map reloads too. */
  protected async bookMeeting(input: MeetingBookingInput): Promise<void> {
    if (await this.meeting.book(input)) {
      this.selectedId.set(null);
      await this.store.refresh();
    } else if (STALE_MAP_CODES.has(this.meeting.errorCode() ?? '')) {
      await Promise.all([this.store.refresh(), this.reloadDetails()]);
    }
  }

  protected close(): void {
    this.bookingFor.set(null);
    this.booking.reset();
  }

  protected closeMeeting(): void {
    this.meetingFor.set(null);
    this.meeting.close();
  }

  protected reloadDetails(): Promise<void> {
    const resourceId = this.selectedId();
    const floorId = this.store.floorId();
    const date = this.store.date();
    const building = this.store.building();
    if (!resourceId || !floorId || !date || !building) return Promise.resolve();
    return this.details.load({ floorId, resourceId, date, timeZone: building.timeZone }, true);
  }

  private applyRange(): void {
    if (this.rangeInvalid()) return;
    void this.store.selectRange({ start: this.start(), end: this.end() });
  }
}
