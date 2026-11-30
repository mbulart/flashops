import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { RuntimeConfigService } from './runtime-config.service';

export interface VitrineProduit {
  id: number;
  code: string;
  libelle: string;
  description: string;
  service: string;
  image_url: string;
  image_defaut: string;
  image_personnalisee: boolean;
  colonne: number;
  ordre: number;
  actif?: boolean;
}

export interface VitrineSaisie {
  libelle: string;
  description: string;
  service: string;
  colonne: number;
  ordre: number;
  actif?: boolean;
}

type Envelope<T> = { data: T };

@Injectable({ providedIn: 'root' })
export class VitrineService {
  private readonly http = inject(HttpClient);
  private readonly runtime = inject(RuntimeConfigService);

  private get publicUrl(): string {
    return `${this.runtime.apiUrl}/public/onboarding/vitrine`;
  }

  private get adminUrl(): string {
    return `${this.runtime.apiUrl}/onboarding/vitrine`;
  }

  listPublic() {
    return this.http
      .get<Envelope<VitrineProduit[]>>(this.publicUrl)
      .pipe(map((value) => value.data ?? []));
  }

  listAdmin() {
    return this.http
      .get<Envelope<VitrineProduit[]>>(this.adminUrl)
      .pipe(map((value) => value.data ?? []));
  }

  create(body: VitrineSaisie) {
    return this.http
      .post<Envelope<VitrineProduit>>(this.adminUrl, body)
      .pipe(map((value) => value.data));
  }

  update(id: number, body: VitrineSaisie) {
    return this.http
      .put<Envelope<VitrineProduit>>(`${this.adminUrl}/${id}`, body)
      .pipe(map((value) => value.data));
  }

  upload(id: number, file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.http
      .post<Envelope<VitrineProduit>>(`${this.adminUrl}/${id}/image`, body)
      .pipe(map((value) => value.data));
  }

  resetImage(id: number) {
    return this.http
      .delete<Envelope<VitrineProduit>>(`${this.adminUrl}/${id}/image`)
      .pipe(map((value) => value.data));
  }

  remove(id: number) {
    return this.http.delete(`${this.adminUrl}/${id}`);
  }
}
