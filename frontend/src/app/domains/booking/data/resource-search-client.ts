import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ResourceSearchPage, ResourceSearchQuery } from '@app/booking/models/resource-search';
import { APP_CONFIG } from '@app/shared/config/util/app-config';

/** Thin HTTP client for `GET /api/v1/resources/search`. */
@Injectable({ providedIn: 'root' })
export class ResourceSearchClient {
  private readonly http = inject(HttpClient);
  private readonly url = `${inject(APP_CONFIG).baseUrl}/api/v1/resources/search`;

  search(query: ResourceSearchQuery): Observable<ResourceSearchPage> {
    let params = new HttpParams()
      .set('from', query.from)
      .set('to', query.to)
      .set('page', String(query.page))
      .set('size', String(query.size));

    if (query.type) params = params.set('type', query.type);
    if (query.minCapacity != null) params = params.set('minCapacity', String(query.minCapacity));
    if (query.buildingId) params = params.set('buildingId', query.buildingId);
    if (query.floorId) params = params.set('floorId', query.floorId);
    if (query.equipmentIds) {
      for (const id of query.equipmentIds) {
        params = params.append('equipmentIds', id);
      }
    }

    return this.http.get<ResourceSearchPage>(this.url, { params });
  }
}
