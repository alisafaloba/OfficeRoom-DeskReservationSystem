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
import { BookStore } from '@app/booking/data/book-store';
import { DeskBookingStore } from '@app/booking/data/desk-booking-store';
import { DeskBookingInput } from '@app/booking/models/desk-booking';
import { ResourceAvailability } from '@app/booking/models/floor-availability';
import { statusLabel } from '@app/booking/ui/availability-look';
import { AvailabilityLegend } from '@app/booking/ui/availability-legend/availability-legend';
import { DeskBookingForm } from '@app/booking/ui/desk-booking-form/desk-booking-form';
import { FloorMap } from '@app/booking/ui/floor-map/floor-map';
import { PlaceList } from '@app/booking/ui/place-list/place-list';
import { StatusIcon } from '@app/booking/ui/status-icon/status-icon';
import { hoursOn, localTimeIn } from '@app/booking/util/desk-slots';
import { bookableAsDesk, canBookAsDesk, placeTypeLabel } from '@app/booking/util/places';
import { FloorBackgroundStore } from '@app/spaces/data/floor-background-store';

/** Custom range offered when the day has no opening hours to start from. */
const DEFAULT_RANGE = { start: '09:00', end: '17:00' };

/**
 * Book (E4.T2): pick a building, a floor, a day and a time range, and see the floor's saved plan
 * coloured by what is free in that range. Building and floor start on the user's preferences,
 * the day on today and the range on the whole day. Tapping a place shows its status and bookings
 * and books it in the desk booking dialog (E5.T3). A floor without a plan lists its places.
 */
@Component({
  selector: 'app-book',
  imports: [AvailabilityLegend, DeskBookingForm, FloorMap, PlaceList, StatusIcon],
  providers: [BookStore, DeskBookingStore, FloorBackgroundStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './book.html',
})
export class Book implements OnInit {
  protected readonly store = inject(BookStore);
  protected readonly booking = inject(DeskBookingStore);
  protected readonly background = inject(FloorBackgroundStore);

  /** The place tapped on the map. */
  protected readonly selectedId = signal<string | null>(null);
  /** The place whose booking dialog is open. */
  protected readonly bookingFor = signal<ResourceAvailability | null>(null);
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

  /** The tapped place's card; on a phone it can sit below the fold. */
  private readonly card = viewChild<ElementRef<HTMLElement>>('card');

  protected readonly statusLabel = statusLabel;
  protected readonly typeLabel = placeTypeLabel;
  protected readonly bookableAsDesk = bookableAsDesk;
  protected readonly canBook = canBookAsDesk;

  constructor() {
    // Another floor: its own background image, and nothing picked on it yet.
    effect(() => {
      const floorId = this.store.floorId();
      untracked(() => {
        this.selectedId.set(null);
        if (floorId) void this.background.load(floorId);
      });
    });

    // The card opens for a tapped place: scroll it into view, if it is not already in view.
    effect(() => {
      this.card()?.nativeElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  ngOnInit(): void {
    void this.store.load();
    void this.booking.loadSettings();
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
    const wholeDay = (event.target as HTMLInputElement).checked;
    this.custom.set(!wholeDay);
    if (wholeDay) {
      void this.store.selectRange(null);
      return;
    }
    const building = this.store.building();
    const date = this.store.date();
    const hours = building && date ? hoursOn(building, date) : null;
    this.start.set(hours?.start ?? DEFAULT_RANGE.start);
    this.end.set(hours?.end ?? DEFAULT_RANGE.end);
    this.applyRange();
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

  protected open(place: ResourceAvailability): void {
    this.booking.reset();
    this.bookingFor.set(place);
  }

  protected async book(input: DeskBookingInput): Promise<void> {
    if (await this.booking.book(input)) await this.store.refresh();
  }

  protected close(): void {
    this.bookingFor.set(null);
    this.booking.reset();
  }

  /** `HH:mm` on the building's clock. */
  protected time(instant: string): string {
    const building = this.store.building();
    return building ? localTimeIn(instant, building.timeZone) : '';
  }

  private applyRange(): void {
    if (this.rangeInvalid()) return;
    void this.store.selectRange({ start: this.start(), end: this.end() });
  }
}
