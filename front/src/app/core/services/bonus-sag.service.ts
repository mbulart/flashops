import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { BonusSagFilters, BonusSagResult } from '../models/bonus-sag.models';
import { RuntimeConfigService } from './runtime-config.service';

@Injectable({ providedIn: 'root' })
export class BonusSagService {
  private readonly http = inject(HttpClient);
  private readonly runtime = inject(RuntimeConfigService);

  private get baseUrl(): string {
    return `${this.runtime.apiUrl}/bonus-sag`;
  }

  calcul(filters: BonusSagFilters) {
    let params = new HttpParams().set('from', filters.from).set('to', filters.to);
    for (const id of filters.produit_ids ?? []) {
      if (id > 0) params = params.append('produit_id', String(id));
    }
    return this.http
      .get<{ data: BonusSagResult }>(`${this.baseUrl}/calcul`, { params })
      .pipe(map((r) => r.data));
  }
}
