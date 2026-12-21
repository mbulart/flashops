import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  AnalyseAgence,
  AnalyseCroisement,
  AnalyseFluxPage,
  AnalysePeriode,
  AnalyseSerie,
  AnalyseSynthese,
  AnalyseWalletPage,
} from '../models/analyse.models';
import { RuntimeConfigService } from './runtime-config.service';

@Injectable({ providedIn: 'root' })
export class AnalyseService {
  private readonly http = inject(HttpClient);
  private readonly runtime = inject(RuntimeConfigService);

  private get baseUrl(): string {
    return `${this.runtime.apiUrl}/analyse`;
  }

  search(q: string, limit = 20) {
    const params = new HttpParams().set('q', q ?? '').set('limit', String(limit));
    return this.http.get<AnalyseAgence[]>(`${this.baseUrl}/agences`, { params });
  }

  resolve(q: string) {
    return this.http.get<AnalyseAgence>(`${this.baseUrl}/agence`, {
      params: new HttpParams().set('q', q),
    });
  }

  synthese(agenceId: number, periode: AnalysePeriode) {
    return this.http.get<AnalyseSynthese>(`${this.baseUrl}/agence/${agenceId}/synthese`, {
      params: this.periodeParams(periode),
    });
  }

  serie(agenceId: number, periode: AnalysePeriode) {
    return this.http.get<AnalyseSerie>(`${this.baseUrl}/agence/${agenceId}/serie`, {
      params: this.periodeParams(periode),
    });
  }

  wallets(agenceId: number, periode: AnalysePeriode, page: number, size = 20) {
    return this.http.get<AnalyseWalletPage>(`${this.baseUrl}/agence/${agenceId}/wallets`, {
      params: this.periodeParams(periode).set('page', String(page)).set('size', String(size)),
    });
  }

  croisement(agenceId: number, periode: AnalysePeriode) {
    return this.http.get<AnalyseCroisement>(`${this.baseUrl}/agence/${agenceId}/croisement`, {
      params: this.periodeParams(periode),
    });
  }

  flux(agenceId: number, periode: AnalysePeriode, afterDate?: string | null, afterId?: number | null, size = 40) {
    let params = this.periodeParams(periode).set('size', String(size));
    if (afterDate && afterId) {
      params = params.set('afterDate', afterDate).set('afterId', String(afterId));
    }
    return this.http.get<AnalyseFluxPage>(`${this.baseUrl}/agence/${agenceId}/flux`, { params });
  }

  private periodeParams(periode: AnalysePeriode): HttpParams {
    let params = new HttpParams();
    if (periode.from) params = params.set('from', periode.from);
    if (periode.to) params = params.set('to', periode.to);
    return params;
  }
}
