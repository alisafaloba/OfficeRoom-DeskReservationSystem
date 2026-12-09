import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { DeskBookingStore } from '@app/booking/data/desk-booking-store';
import { MeetingBookingStore } from '@app/booking/data/meeting-booking-store';
import { ResourceSearchStore } from '@app/booking/data/resource-search-store';
import { DeskBookingInput } from '@app/booking/models/desk-booking';
import { MeetingBookingInput } from '@app/booking/models/meeting-booking';
import {
  ResourceSearchResult,
  SEARCHABLE_RESOURCE_TYPES,
  SearchableResourceType,
} from '@app/booking/models/resource-search';
import { DeskBookingForm } from '@app/booking/ui/desk-booking-form/desk-booking-form';
import { MeetingBookingForm } from '@app/booking/ui/meeting-booking-form/meeting-booking-form';
import { LocalSlot, localTimeIn, todayIn, zonedToUtc } from '@app/booking/util/desk-slots';
import { NOW } from '@app/booking/util/now';
import { placeTypeLabel } from '@app/booking/util/places';
import { AuthStore } from '@app/shared/auth/data/auth-store';

const DEFAULT_START = '09:00';
const DEFAULT_END = '17:00';
const STALE_RESULT_CODES = new Set(['BOOKING_CONFLICT', 'RESOURCE_UNAVAILABLE']);

/**
 * Search for free resources across buildings and floors without browsing floor by floor.
 *
 * Filters by date, time range, type, minimum capacity, equipment (must have all selected items),
 * building and floor. Results are paginated and sorted by building, floor and name. "Show on map"
 * deep-links to `/book` on that floor with the resource highlighted; "Book" opens the booking
 * dialog (desk or meeting room) with the resource and searched time pre-filled.
 */
@Component({
  selector: 'app-search',
  imports: [DeskBookingForm, MeetingBookingForm],
  providers: [ResourceSearchStore, DeskBookingStore, MeetingBookingStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './search.html',
})
export class Search implements OnInit {
  protected readonly store = inject(ResourceSearchStore);
  protected readonly booking = inject(DeskBookingStore);
  protected readonly meeting = inject(MeetingBookingStore);
  protected readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly clock = inject(NOW);

  protected readonly resourceTypes = SEARCHABLE_RESOURCE_TYPES;
  protected readonly typeLabel = placeTypeLabel;

  // Filter form state
  protected readonly date = signal('');
  protected readonly start = signal(DEFAULT_START);
  protected readonly end = signal(DEFAULT_END);
  protected readonly type = signal<SearchableResourceType | ''>('');
  protected readonly minCapacity = signal('');
  protected readonly buildingId = signal('');
  protected readonly floorId = signal('');
  protected readonly selectedEquipment = signal<readonly string[]>([]);

  // Active searched range (kept in sync with displayed results for "Show on map" and "Book")
  private readonly activeFrom = signal<string | null>(null);
  private readonly activeTo = signal<string | null>(null);
  private readonly activeDate = signal<string | null>(null);
  private readonly activeSlot = signal<LocalSlot | null>(null);
  private readonly activeTimeZone = signal<string>('UTC');

  /** The desk-like resource whose booking dialog is currently open. */
  protected readonly bookingFor = signal<ResourceSearchResult | null>(null);

  /** The meeting room whose booking dialog is currently open. */
  protected readonly meetingFor = signal<ResourceSearchResult | null>(null);

  /** Building entity for the currently open desk booking dialog. */
  protected readonly bookingBuilding = computed(() => {
    const target = this.bookingFor();
    return target ? this.store.buildingById(target.buildingId) : null;
  });

  /** Building entity for the currently open meeting booking dialog. */
  protected readonly meetingBuilding = computed(() => {
    const target = this.meetingFor();
    return target ? this.store.buildingById(target.buildingId) : null;
  });

  /** Time zone used to interpret the date & time range filter. */
  protected readonly filterTimeZone = computed(() => {
    const picked = this.buildingId();
    if (picked) {
      const b = this.store.buildingById(picked);
      if (b) return b.timeZone;
    }
    const preferred = this.auth.user()?.preferences?.defaultBuildingId;
    if (preferred) {
      const b = this.store.buildingById(preferred);
      if (b) return b.timeZone;
    }
    const first = this.store.buildings()[0];
    if (first) return first.timeZone;
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  });

  protected readonly rangeInvalid = computed(
    () => !this.date() || !this.start() || !this.end() || !(this.start() < this.end()),
  );

  protected readonly capacityInvalid = computed(() => {
    const raw = this.minCapacity().trim();
    if (raw === '') return false;
    const n = Number(raw);
    return !Number.isInteger(n) || n < 1;
  });

  protected readonly canSearch = computed(
    () => !this.rangeInvalid() && !this.capacityInvalid() && !this.store.loading(),
  );

  /** Initial date for the open desk booking dialog in that resource's building time zone. */
  protected readonly bookingInitialDate = computed(() => {
    const target = this.bookingFor();
    return target ? this.slotForResource(target).date : this.activeDate();
  });

  /** Initial slot for the open desk booking dialog in that resource's building time zone. */
  protected readonly bookingInitialSlot = computed(() => {
    const target = this.bookingFor();
    return target ? this.slotForResource(target).slot : this.activeSlot();
  });

  /** Initial date for the open meeting booking dialog in that room's building time zone. */
  protected readonly meetingInitialDate = computed(() => {
    const target = this.meetingFor();
    return target ? this.slotForResource(target).date : this.activeDate();
  });

  /** Initial slot for the open meeting booking dialog in that room's building time zone. */
  protected readonly meetingInitialSlot = computed(() => {
    const target = this.meetingFor();
    return target ? this.slotForResource(target).slot : this.activeSlot();
  });

  ngOnInit(): void {
    void this.init();
  }

  private async init(): Promise<void> {
    await Promise.all([this.store.loadFilters(), this.booking.loadSettings()]);
    const zone = this.filterTimeZone();
    if (!this.date()) {
      this.date.set(todayIn(zone, this.clock()));
    }
    if (!this.rangeInvalid()) {
      await this.runSearch();
    }
  }

  protected onDate(event: Event): void {
    this.date.set((event.target as HTMLInputElement).value);
  }

  protected onStart(event: Event): void {
    this.start.set((event.target as HTMLInputElement).value);
  }

  protected onEnd(event: Event): void {
    this.end.set((event.target as HTMLInputElement).value);
  }

  protected onType(event: Event): void {
    this.type.set((event.target as HTMLSelectElement).value as SearchableResourceType | '');
  }

  protected onMinCapacity(event: Event): void {
    this.minCapacity.set((event.target as HTMLInputElement).value);
  }

  protected onBuilding(event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    this.buildingId.set(id);
    this.floorId.set('');
    void this.store.loadFloors(id || null);
  }

  protected onFloor(event: Event): void {
    this.floorId.set((event.target as HTMLSelectElement).value);
  }

  protected isEquipmentSelected(id: string): boolean {
    return this.selectedEquipment().includes(id);
  }

  protected toggleEquipment(id: string): void {
    this.selectedEquipment.update((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    void this.runSearch();
  }

  protected resetFilters(): void {
    this.date.set(todayIn(this.filterTimeZone(), this.clock()));
    this.start.set(DEFAULT_START);
    this.end.set(DEFAULT_END);
    this.type.set('');
    this.minCapacity.set('');
    this.buildingId.set('');
    this.floorId.set('');
    this.selectedEquipment.set([]);
    void this.store.loadFloors(null);
    void this.runSearch();
  }

  protected async runSearch(): Promise<void> {
    if (this.rangeInvalid() || this.capacityInvalid()) return;
    const zone = this.filterTimeZone();
    const date = this.date();
    const start = this.start();
    const end = this.end();
    const from = zonedToUtc(date, start, zone).toISOString();
    const to = zonedToUtc(date, end, zone).toISOString();

    this.activeFrom.set(from);
    this.activeTo.set(to);
    this.activeDate.set(date);
    this.activeSlot.set({ start, end });
    this.activeTimeZone.set(zone);

    const rawCap = this.minCapacity().trim();
    await this.store.search({
      from,
      to,
      type: this.type() || null,
      minCapacity: rawCap === '' ? null : Number(rawCap),
      equipmentIds: this.selectedEquipment(),
      buildingId: this.buildingId() || null,
      floorId: this.floorId() || null,
    });
  }

  protected showOnMap(item: ResourceSearchResult): void {
    const { date, slot } = this.slotForResource(item);
    void this.router.navigate(['/book'], {
      queryParams: {
        buildingId: item.buildingId,
        floorId: item.floorId,
        resourceId: item.id,
        date,
        start: slot?.start ?? null,
        end: slot?.end ?? null,
      },
    });
  }

  protected openBooking(item: ResourceSearchResult): void {
    if (item.type === 'MEETING_ROOM') {
      this.meetingFor.set(item);
      void this.meeting.open(item.floorId, item.id);
      return;
    }
    this.booking.reset();
    this.bookingFor.set(item);
  }

  protected async submitDeskBooking(input: DeskBookingInput): Promise<void> {
    if (await this.booking.book(input)) {
      await this.store.refresh();
    } else if (STALE_RESULT_CODES.has(this.booking.errorCode() ?? '')) {
      await this.store.refresh();
    }
  }

  protected async submitMeetingBooking(input: MeetingBookingInput): Promise<void> {
    if (await this.meeting.book(input)) {
      await this.store.refresh();
    } else if (STALE_RESULT_CODES.has(this.meeting.errorCode() ?? '')) {
      await this.store.refresh();
    }
  }

  protected closeBooking(): void {
    this.bookingFor.set(null);
    this.booking.reset();
  }

  protected closeMeetingBooking(): void {
    this.meetingFor.set(null);
    this.meeting.close();
  }

  /**
   * Converts the active searched range into the resource's building time zone so the floor viewer
   * and booking form open on the exact wall-clock time of that building.
   */
  private slotForResource(item: ResourceSearchResult): {
    readonly date: string | null;
    readonly slot: LocalSlot | null;
  } {
    const date = this.activeDate();
    const slot = this.activeSlot();
    const from = this.activeFrom();
    const to = this.activeTo();
    if (!date || !slot || !from || !to) return { date, slot };
    if (item.buildingTimeZone === this.activeTimeZone()) {
      return { date, slot };
    }
    const localDate = todayIn(item.buildingTimeZone, new Date(from));
    const localStart = localTimeIn(from, item.buildingTimeZone);
    const localEnd = localTimeIn(to, item.buildingTimeZone);
    return {
      date: localDate,
      slot: localStart < localEnd ? { start: localStart, end: localEnd } : null,
    };
  }
}
