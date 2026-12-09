import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FloorAvailability } from '@app/booking/models/floor-availability';
import { addDays, LocalSlot, todayIn, zonedToUtc } from '@app/booking/util/desk-slots';
import { AuthStore } from '@app/shared/auth/data/auth-store';
import { BuildingsClient } from '@app/spaces/data/buildings-client';
import { FloorPlanClient } from '@app/spaces/data/floor-plan-client';
import { FloorsClient } from '@app/spaces/data/floors-client';
import { Building } from '@app/spaces/models/building';
import { Floor } from '@app/spaces/models/floor';
import { FloorPlanDocument } from '@app/spaces/models/floor-plan';
import { FloorAvailabilityClient } from './floor-availability-client';

export interface BookInitialSelection {
  readonly buildingId?: string | null;
  readonly floorId?: string | null;
  readonly date?: string | null;
  readonly range?: LocalSlot | null;
}

/**
 * State of the Book page (E4.T2): the picked building, floor, day and time range, the floor's
 * saved plan and what is free on it in that range (E4.T1). Provided by the page, so each visit
 * starts clean.
 *
 * The plan is loaded once per floor; a new day or time range only asks for the availability
 * again, and the map keeps its old colours until the new ones arrive. Every load answers only
 * the latest pick: a slower answer to an older pick is dropped, so switching quickly never
 * shows the wrong floor or day.
 */
@Injectable()
export class BookStore {
  private readonly buildingsClient = inject(BuildingsClient);
  private readonly floorsClient = inject(FloorsClient);
  private readonly planClient = inject(FloorPlanClient);
  private readonly availabilityClient = inject(FloorAvailabilityClient);
  private readonly auth = inject(AuthStore);

  private readonly _buildings = signal<readonly Building[]>([]);
  private readonly _building = signal<Building | null>(null);
  private readonly _floors = signal<readonly Floor[]>([]);
  private readonly _floorId = signal<string | null>(null);
  private readonly _date = signal<string | null>(null);
  private readonly _range = signal<LocalSlot | null>(null);
  private readonly _plan = signal<FloorPlanDocument | null>(null);
  private readonly _availability = signal<FloorAvailability | null>(null);
  private readonly _selecting = signal(false);
  private readonly _planLoading = signal(false);
  private readonly _availabilityLoading = signal(false);
  private readonly _error = signal<string | null>(null);

  // One counter per kind of load: a new day must not drop the plan the new floor is loading.
  private selectionRun = 0;
  private planRun = 0;
  private availabilityRun = 0;

  readonly buildings = this._buildings.asReadonly();
  readonly building = this._building.asReadonly();
  readonly floors = this._floors.asReadonly();
  readonly floorId = this._floorId.asReadonly();
  /** `YYYY-MM-DD` in the building's time zone. */
  readonly date = this._date.asReadonly();
  /** `HH:mm` on the building's clock; null for the whole day. */
  readonly range = this._range.asReadonly();
  /** The saved plan of the floor, null while it loads. */
  readonly plan = this._plan.asReadonly();
  readonly availability = this._availability.asReadonly();
  readonly error = this._error.asReadonly();
  readonly loading = computed(
    () => this._selecting() || this._planLoading() || this._availabilityLoading(),
  );

  /** The plan is loaded and has something drawn on it; a floor never saved has no elements. */
  readonly hasPlan = computed(() => (this._plan()?.elements.length ?? 0) > 0);
  readonly planLoaded = computed(() => this._plan() !== null);

  /**
   * Opens the requested building/floor/day/range when deep-linked (e.g. from Search), otherwise
   * the user's default building and floor (profile preferences), else the first ones.
   */
  async load(initial?: BookInitialSelection): Promise<void> {
    if (initial?.date) this._date.set(initial.date);
    if (initial?.range && initial.range.start < initial.range.end) {
      this._range.set(initial.range);
    }
    const run = ++this.selectionRun;
    await this.track(run, async () => {
      const buildings = await firstValueFrom(this.buildingsClient.list());
      if (run !== this.selectionRun) return;
      this._buildings.set(buildings);
      const requested = initial?.buildingId
        ? buildings.find((b) => b.id === initial.buildingId)
        : undefined;
      const preferred = this.preferences()?.defaultBuildingId;
      const building = requested ?? buildings.find((b) => b.id === preferred) ?? buildings[0];
      if (building) {
        const requestedFloor = requested ? initial?.floorId : null;
        await this.openBuilding(building, run, requestedFloor);
      }
    });
  }

  /** Opens the building on its first floor, or on the user's default floor when it is there. */
  async selectBuilding(buildingId: string): Promise<void> {
    const building = this._buildings().find((b) => b.id === buildingId);
    if (!building) return;
    const run = ++this.selectionRun;
    await this.track(run, () => this.openBuilding(building, run));
  }

  async selectFloor(floorId: string): Promise<void> {
    if (!this._floors().some((f) => f.id === floorId)) return;
    this.selectionRun++;
    this._selecting.set(false);
    this._floorId.set(floorId);
    await this.loadFloor();
  }

  async selectDate(date: string): Promise<void> {
    this._date.set(date);
    await this.loadAvailability();
  }

  /** `null` is the whole day; otherwise `start` must come before `end`. */
  async selectRange(range: LocalSlot | null): Promise<void> {
    if (range && !(range.start < range.end)) return;
    this._range.set(range);
    await this.loadAvailability();
  }

  /** After a booking: the same floor, day and range again. */
  async refresh(): Promise<void> {
    await this.loadAvailability();
  }

  private preferences() {
    return this.auth.user()?.preferences ?? null;
  }

  /** Keeps the day and time range the user picked; the first building opens on its today. */
  private async openBuilding(
    building: Building,
    run: number,
    requestedFloorId?: string | null,
  ): Promise<void> {
    this._building.set(building);
    this._date.update((date) => date ?? todayIn(building.timeZone));
    this._floors.set([]);
    this._floorId.set(null);
    this.planRun++;
    this.availabilityRun++;
    this._planLoading.set(false);
    this._availabilityLoading.set(false);
    this._plan.set(null);
    this._availability.set(null);
    const floors = await firstValueFrom(this.floorsClient.list(building.id));
    if (run !== this.selectionRun) return;
    this._floors.set(floors);
    const requested = requestedFloorId
      ? floors.find((f) => f.id === requestedFloorId)
      : undefined;
    const preferred = this.preferences()?.defaultFloorId;
    this._floorId.set((requested ?? floors.find((f) => f.id === preferred) ?? floors[0])?.id ?? null);
    await this.loadFloor();
  }

  /** The plan and the availability of the current floor, side by side. */
  private async loadFloor(): Promise<void> {
    await Promise.all([this.loadPlan(), this.loadAvailability(true)]);
  }

  private async loadPlan(): Promise<void> {
    const run = ++this.planRun;
    const floorId = this._floorId();
    this._plan.set(null);
    this._error.set(null);
    if (!floorId) {
      this._planLoading.set(false);
      return;
    }
    this._planLoading.set(true);
    try {
      const plan = await firstValueFrom(this.planClient.load(floorId));
      if (run === this.planRun) this._plan.set(plan);
    } catch (error) {
      if (run === this.planRun) this._error.set(describe(error));
    } finally {
      if (run === this.planRun) this._planLoading.set(false);
    }
  }

  /**
   * The picked range of the picked day, on the building's clock; the whole day is midnight to
   * midnight. `newFloor` drops the old floor's colours at once instead of keeping them meanwhile.
   */
  private async loadAvailability(newFloor = false): Promise<void> {
    const run = ++this.availabilityRun;
    const building = this._building();
    const floorId = this._floorId();
    const date = this._date();
    if (newFloor) this._availability.set(null);
    if (!newFloor) this._error.set(null);
    if (!building || !floorId || !date) {
      this._availability.set(null);
      this._availabilityLoading.set(false);
      return;
    }
    const range = this._range();
    const zone = building.timeZone;
    const from = zonedToUtc(date, range?.start ?? '00:00', zone).toISOString();
    const to = range
      ? zonedToUtc(date, range.end, zone).toISOString()
      : zonedToUtc(addDays(date, 1), '00:00', zone).toISOString();
    this._availabilityLoading.set(true);
    try {
      const availability = await firstValueFrom(
        this.availabilityClient.forFloor(floorId, from, to),
      );
      if (run === this.availabilityRun) this._availability.set(availability);
    } catch (error) {
      if (run === this.availabilityRun) this._error.set(describe(error));
    } finally {
      if (run === this.availabilityRun) this._availabilityLoading.set(false);
    }
  }

  /** Loading flag and error for picking a building (the buildings and floors lists). */
  private async track(run: number, load: () => Promise<void>): Promise<void> {
    this._selecting.set(true);
    this._error.set(null);
    try {
      await load();
    } catch (error) {
      if (run === this.selectionRun) this._error.set(describe(error));
    } finally {
      if (run === this.selectionRun) this._selecting.set(false);
    }
  }
}

function describe(error: unknown): string {
  if (error instanceof HttpErrorResponse && error.status === 0) {
    return $localize`:@@book.err.unreachable:The server is not reachable.`;
  }
  return $localize`:@@book.err.generic:The floor could not be loaded. Please try again.`;
}
