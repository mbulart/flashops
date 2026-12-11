import { Injectable, inject, signal } from '@angular/core';
import {
  PilotageCriteria,
  PilotageLiveMapTransaction,
} from '../models/pilotage.models';
import { LiveMapFeedController } from '../../shared/utils/live-map-feed';
import { PilotageService } from './pilotage.service';

/**
 * Feed Live partagé entre carte provinces et carte agences.
 * La pipeline ne se vide que si les critères changent (nouvelle requête) ou au refresh page.
 */
@Injectable({ providedIn: 'root' })
export class PilotageLiveMapStore {
  private readonly pilotage = inject(PilotageService);

  readonly liveFeed = signal<PilotageLiveMapTransaction[]>([]);
  readonly liveStatus = signal('Chargement des transactions…');
  readonly activeTxId = signal<number | null>(null);
  readonly selectedTxId = signal<number | null>(null);

  private criteriaKey = '';
  private subscribers = 0;
  private readonly ctrl = new LiveMapFeedController(
    (criteria, minutes) => this.pilotage.loadLiveMapTransactions(criteria, minutes),
    (tx) => this.reveal(tx),
    (msg) => {
      if (!this.liveFeed().length) this.liveStatus.set(msg);
    }
  );

  /** Attache une carte : démarre / reprend le flux. */
  attach(criteria: PilotageCriteria | null | undefined): void {
    this.subscribers += 1;
    this.ensureRunning(criteria);
  }

  /** Détache une carte : arrête le poll si plus aucun abonné, sans vider la pipeline. */
  detach(): void {
    this.subscribers = Math.max(0, this.subscribers - 1);
    if (this.subscribers === 0) {
      this.ctrl.stopPolling();
    }
  }

  /** Relance si critères changés (vide alors la pipeline). */
  syncCriteria(criteria: PilotageCriteria | null | undefined): void {
    this.ensureRunning(criteria);
  }

  toggleDetail(tx: PilotageLiveMapTransaction): void {
    this.selectedTxId.update((id) => (id === tx.operationId ? null : tx.operationId));
  }

  private ensureRunning(criteria: PilotageCriteria | null | undefined): void {
    if (!criteria) {
      this.ctrl.stopPolling();
      return;
    }
    const key = criteriaFingerprint(criteria);
    if (key !== this.criteriaKey) {
      this.criteriaKey = key;
      this.liveFeed.set([]);
      this.liveStatus.set('Chargement des transactions…');
      this.activeTxId.set(null);
      this.selectedTxId.set(null);
      this.ctrl.start(criteria);
      return;
    }
    this.ctrl.resume(criteria);
  }

  private reveal(tx: PilotageLiveMapTransaction): void {
    this.liveFeed.update((prev) =>
      [tx, ...prev.filter((p) => p.operationId !== tx.operationId)].slice(0, 100)
    );
    this.activeTxId.set(tx.operationId);
  }
}

function criteriaFingerprint(c: PilotageCriteria): string {
  return JSON.stringify({
    domaines: [...(c.domaines ?? [])].sort(),
    from: c.from ?? '',
    to: c.to ?? '',
    devise: c.devise ?? '',
    devises: [...(c.devises ?? [])].sort(),
    ecran: c.ecran ?? '',
    produitIds: [...(c.produitIds ?? [])].sort((a, b) => a - b),
    produitLabels: [...(c.produitLabels ?? [])].sort(),
    partenaire: c.partenaire ?? '',
    modePaiement: c.modePaiement ?? '',
    sousProduit: c.sousProduit ?? '',
    statutUniformes: [...(c.statutUniformes ?? [])].sort(),
    categories: [...(c.categories ?? [])].sort(),
    agenceIds: [...(c.agenceIds ?? [])].sort((a, b) => a - b),
    agentIds: [...(c.agentIds ?? [])].sort((a, b) => a - b),
    typeOperationIds: [...(c.typeOperationIds ?? [])].sort((a, b) => a - b),
    jourFiltre: c.jourFiltre ?? '',
    paysId: c.paysId ?? null,
    provinceId: c.provinceId ?? null,
    villeIds: [...(c.villeIds ?? [])].sort((a, b) => a - b),
    territoireId: c.territoireId ?? null,
    communeIds: [...(c.communeIds ?? [])].sort((a, b) => a - b),
    reseauRegions: [...(c.reseauRegions ?? [])].sort(),
    zoneIds: [...(c.zoneIds ?? [])].sort((a, b) => a - b),
    couloirCodes: [...(c.couloirCodes ?? [])].sort(),
    geoProvince: c.geoProvince ?? null,
    contrat: c.contrat ?? 'actif',
  });
}
