import { Equipment, ResourceType } from '@app/spaces/models/resource';

/** Bookable resource types selectable in Search; non-bookable types (BREAK_ROOM) are excluded. */
export type SearchableResourceType = Exclude<ResourceType, 'BREAK_ROOM'>;

export const SEARCHABLE_RESOURCE_TYPES: readonly SearchableResourceType[] = [
  'DESK',
  'MEETING_ROOM',
  'PHONE_BOOTH',
  'PARKING_SPOT',
];

export interface SearchPageInfo {
  readonly size: number;
  readonly number: number;
  readonly totalElements: number;
  readonly totalPages: number;
}

/** One free resource returned by `GET /api/v1/resources/search`. */
export interface ResourceSearchResult {
  readonly id: string;
  readonly name: string;
  readonly type: SearchableResourceType;
  readonly capacity: number;
  readonly notes: string | null;
  readonly buildingId: string;
  readonly buildingName: string;
  readonly buildingTimeZone: string;
  readonly floorId: string;
  readonly floorName: string;
  readonly floorNumber: number;
  readonly equipment: readonly Equipment[];
}

/** Shape of the backend's `PagedModel<ResourceSearchResult>`. */
export interface ResourceSearchPage {
  readonly content: readonly ResourceSearchResult[];
  readonly page: SearchPageInfo;
}

/** Query parameters sent to `GET /api/v1/resources/search`. */
export interface ResourceSearchQuery {
  readonly from: string;
  readonly to: string;
  readonly type?: SearchableResourceType | null;
  readonly minCapacity?: number | null;
  readonly equipmentIds?: readonly string[];
  readonly buildingId?: string | null;
  readonly floorId?: string | null;
  readonly page: number;
  readonly size: number;
}
