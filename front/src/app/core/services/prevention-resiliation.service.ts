import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { PreventionListes } from '../models/prevention-resiliation.models';
import { RuntimeConfigService } from './runtime-config.service';

@Injectable({ providedIn: 'root' })
export class PreventionResiliationService {
  private readonly http = inject(HttpClient);
  private readonly runtime = inject(RuntimeConfigService);

  listes() {
    return this.http
      .get<{ data: PreventionListes }>(`${this.runtime.apiUrl}/prevention-resiliation`)
      .pipe(map((r) => r.data));
  }
}
