import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  ResourceSearchQuery,
  ResourceSearchResult,
  SearchPageInfo,
} from '@app/booking/models/resource-search';
import { BuildingsClient } from '@app/spaces/data/buildings-client';
import { EquipmentClient } from '@app/spaces/data/equipment-client';
import { FloorsClient } from '@app/spaces/data/floors-client';
import { Building } from '@app/spaces/models/building';
import { Floor } from '@app/spaces/models/floor';
import { Equipment } from '@app/spaces/models/resource';
import { ResourceSearchClient } from './resource-search-client';

const PAGE_SIZE = 20;

const EMPTY_PAGE: SearchPageInfo = {
  size: PAGE_SIZE,
  number: 0,
  totalElements: 0,
  totalPages: 0,
};

/**
 * State of the Search page: filter option catalogues (buildings, floors for the picked building,
 * equipment), paginated search results, and race-safe reloads.
 */
@Injectable()
export class ResourceSearchStore {
  private readonly buildingsClient = inject(BuildingsClient);
  private readonly floorsClient = inject(FloorsClient);
  private readonly equipmentClient = inject(EquipmentClient);
  private readonly searchClient = inject(ResourceSearchClient);

  private readonly _buildings = signal<readonly Building[]>([]);
  private readonly _floors = signal<readonly Floor[]>([]);
  private readonly _equipment = signal<readonly Equipment[]>([]);
  private readonly _results = signal<readonly ResourceSearchResult[]>([]);
  private readonly _page = signal<SearchPageInfo>(EMPTY_PAGE);
  private readonly _initializing = signal(false);
  private readonly _floorsLoading = signal(false);
  private readonly _loading = signal(false);
  private readonly _searched = signal(false);
  private readonly _error = signal<string | null>(null);

  private lastQuery: Omit<ResourceSearchQuery, 'page' | 'size'> | null = null;
  private floorsRun = 0;
  private searchRun = 0;

  readonly buildings = this._buildings.asReadonly();
  readonly floors = this._floors.asReadonly();
  readonly equipment = this._equipment.asReadonly();
  readonly results = this._results.asReadonly();
  readonly page = this._page.asReadonly();
  readonly initializing = this._initializing.asReadonly();
  readonly floorsLoading = this._floorsLoading.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly searched = this._searched.asReadonly();
  readonly error = this._error.asReadonly();

  readonly hasPrevious = computed(() => this._page().number > 0);
  readonly hasNext = computed(() => this._page().number + 1 < this._page().totalPages);

  /** Loads the building and equipment lists needed to populate the filter controls. */
  async loadFilters(): Promise<void> {
    this._initializing.set(true);
    try {
      const [buildings, equipment] = await Promise.all([
        firstValueFrom(this.buildingsClient.list()),
        firstValueFrom(this.equipmentClient.list()),
      ]);
      this._buildings.set(buildings);
      this._equipment.set(equipment);
    } catch (error) {
      this._error.set(describe(error));
    } finally {
      this._initializing.set(false);
    }
  }

  /** Loads the floors of the picked building, or clears them when "All buildings" is selected. */
  async loadFloors(buildingId: string | null): Promise<void> {
    const run = ++this.floorsRun;
    if (!buildingId) {
      this._floors.set([]);
      this._floorsLoading.set(false);
      return;
    }
    this._floors.set([]);
    this._floorsLoading.set(true);
    try {
      const floors = await firstValueFrom(this.floorsClient.list(buildingId));
      if (run === this.floorsRun) this._floors.set(floors);
    } catch {
      if (run === this.floorsRun) this._floors.set([]);
    } finally {
      if (run === this.floorsRun) this._floorsLoading.set(false);
    }
  }

  /** Runs a fresh search starting on page 0. */
  async search(query: Omit<ResourceSearchQuery, 'page' | 'size'>): Promise<void> {
    this.lastQuery = query;
    await this.fetchPage(query, 0);
  }

  async nextPage(): Promise<void> {
    if (!this.hasNext() || !this.lastQuery) return;
    await this.fetchPage(this.lastQuery, this._page().number + 1);
  }

  async previousPage(): Promise<void> {
    if (!this.hasPrevious() || !this.lastQuery) return;
    await this.fetchPage(this.lastQuery, this._page().number - 1);
  }

  /** Re-runs the last search on the current page (e.g. after booking one of the results). */
  async refresh(): Promise<void> {
    if (!this.lastQuery) return;
    await this.fetchPage(this.lastQuery, this._page().number);
  }

  buildingById(id: string): Building | null {
    return this._buildings().find((b) => b.id === id) ?? null;
  }

  private async fetchPage(
    query: Omit<ResourceSearchQuery, 'page' | 'size'>,
    page: number,
  ): Promise<void> {
    const run = ++this.searchRun;
    this._loading.set(true);
    this._error.set(null);
    try {
      const response = await firstValueFrom(
        this.searchClient.search({ ...query, page, size: PAGE_SIZE }),
      );
      if (run !== this.searchRun) return;
      this._results.set(response.content);
      this._page.set(response.page);
      this._searched.set(true);
    } catch (error) {
      if (run !== this.searchRun) return;
      this._error.set(describe(error));
    } finally {
      if (run === this.searchRun) this._loading.set(false);
    }
  }
}

function describe(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return $localize`:@@search.err.unreachable:The server is not reachable.`;
    }
    const code = (error.error as { code?: string } | null)?.code;
    if (code === 'INVALID_TIME_RANGE') {
      return $localize`:@@search.err.invalidRange:The end time must be after the start time.`;
    }
  }
  return $localize`:@@search.err.generic:Could not search resources. Please try again.`;
}
