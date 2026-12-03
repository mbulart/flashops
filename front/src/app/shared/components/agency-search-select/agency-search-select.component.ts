import {
  AfterViewInit,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { map } from 'rxjs';
import { AgencesService } from '../../../core/services/agences.service';
import {
  SearchSelectComponent,
  SearchSelectOption,
} from '../search-select/search-select.component';

@Component({
  selector: 'app-agency-search-select',
  standalone: true,
  imports: [CommonModule, SearchSelectComponent],
  template: `
    <app-search-select
      #select
      [placeholder]="placeholder"
      [emptyLabel]="emptyLabel"
      [loader]="loadAgencies"
      [minSearchLength]="0"
      (selectedIdChange)="onSelectedIdChange($event)"
    />
  `,
})
export class AgencySearchSelectComponent implements OnChanges, AfterViewInit {
  private readonly agencesApi = inject(AgencesService);

  @ViewChild('select') select?: SearchSelectComponent;

  @Input() placeholder = 'Rechercher une agence…';
  @Input() emptyLabel = 'Aucune agence';
  /** ID sélectionné (édition / binding). */
  @Input() selectedId: number | null = null;
  /** Libellé initial pour préremplir sans recharger. */
  @Input() selectedLabel = '';
  /** Exclure une agence (ex. soi-même comme mère). */
  @Input() excludeId: number | null = null;
  @Output() agencyIdChange = new EventEmitter<number | null>();

  private syncing = false;

  loadAgencies = (search: string, limit: number) =>
    this.agencesApi.list({ q: search || undefined, page: 1, size: limit }).pipe(
      map((res) =>
        (res.items ?? [])
          .filter((a) => this.excludeId == null || a.agenceId !== this.excludeId)
          .map(
            (a): SearchSelectOption => ({
              id: a.agenceId,
              label: formatAgenceAdminLabel(a.code_agence, a.nom || a.nom_commercial),
              hint: a.categorie || a.ville || undefined,
            })
          )
      )
    );

  ngAfterViewInit(): void {
    this.syncSelection();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['selectedId'] || changes['selectedLabel']) {
      queueMicrotask(() => this.syncSelection());
    }
  }

  reset(): void {
    this.select?.reset();
  }

  private onSelectedIdChange(id: number | null): void {
    if (this.syncing) return;
    this.agencyIdChange.emit(id);
  }

  private syncSelection(): void {
    const select = this.select;
    if (!select) return;
    const id = this.selectedId;
    if (id == null || id <= 0) {
      this.syncing = true;
      select.setSelection(null);
      this.syncing = false;
      return;
    }
    const label =
      (this.selectedLabel || '').trim() ||
      select.selected()?.label ||
      `Agence #${id}`;
    this.syncing = true;
    select.setSelection({ id, label });
    this.syncing = false;
  }
}

function formatAgenceAdminLabel(code: string, nom: string): string {
  const c = (code || '').trim();
  const n = (nom || '').trim();
  if (c && n) return `${c} — ${n}`;
  return c || n || 'Agence';
}
