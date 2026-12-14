import { Injectable, inject, signal } from '@angular/core';
import {
  PilotageCriteria,
  PilotageLiveMapTransaction,
} from '../models/pilotage.models';
import { LiveMapFeedController } from '../../shared/utils/live-map-feed';
import { criteriaIncludesToday, liveBusinessKey } from '../../shared/utils/live-map-ui';
import { PilotageService } from './pilotage.service';

/**
 * Feed Live partagé entre carte provinces et carte agences.
 * Même source que le module Transactions (fait_operation) ; déduplique les rejeux ETL.
 */
@Injectable({ providedIn: 'root' })
export class PilotageLiveMapStore {
  private readonly pilotage = inject(PilotageService);

  readonly liveFeed = signal<PilotageLiveMapTransaction[]>([]);
  readonly liveStatus = signal('Chargement des transactions…');
  readonly activeTxId = signal<number | null>(null);
  readonly selectedTxId = signal<number | null>(null);
  /** Ids en cours d’animation d’entrée (slide 1s). */
  readonly enterIds = signal<ReadonlySet<number>>(new Set());

  private criteriaKey = '';
  private subscribers = 0;
  private enterClearTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly ctrl = new LiveMapFeedController(
    (criteria, minutes) => this.pilotage.loadLiveMapTransactions(criteria, minutes),
    (batch) => this.revealBatch(batch),
    (msg) => {
      if (!this.liveFeed().length) this.liveStatus.set(msg);
    },
    (items) => this.reconcileSnapshot(items)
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

  isEntering(operationId: number): boolean {
    return this.enterIds().has(operationId);
  }

  private ensureRunning(criteria: PilotageCriteria | null | undefined): void {
    if (!criteria || !criteriaIncludesToday(criteria)) {
      this.ctrl.stopPolling();
      this.criteriaKey = '';
      this.liveFeed.set([]);
      this.activeTxId.set(null);
      this.selectedTxId.set(null);
      this.clearEnterState();
      this.liveStatus.set(
        criteria
          ? 'Live disponible uniquement si la période inclut aujourd’hui'
          : 'Chargement des transactions…'
      );
      return;
    }
    const key = criteriaFingerprint(criteria);
    if (key !== this.criteriaKey) {
      this.criteriaKey = key;
      this.liveFeed.set([]);
      this.liveStatus.set('Chargement des transactions…');
      this.activeTxId.set(null);
      this.selectedTxId.set(null);
      this.clearEnterState();
      this.ctrl.start(criteria);
      return;
    }
    this.ctrl.resume(criteria);
  }

  /**
   * À chaque poll : si une référence métier a un nouvel operation_id (rejeu ETL),
   * retire les anciennes cartes « fantômes » du log Live.
   */
  private reconcileSnapshot(items: PilotageLiveMapTransaction[]): void {
    if (!this.liveFeed().length) return;
    const latestByKey = new Map<string, number>();
    for (const tx of items) {
      latestByKey.set(liveBusinessKey(tx), tx.operationId);
    }
    if (!latestByKey.size) return;

    this.liveFeed.update((prev) => {
      const next = prev.filter((p) => {
        const key = liveBusinessKey(p);
        const latestId = latestByKey.get(key);
        if (latestId == null) return true;
        return p.operationId === latestId;
      });
      return next.length === prev.length ? prev : next.slice(0, 100);
    });

    const active = this.activeTxId();
    if (active != null && !this.liveFeed().some((t) => t.operationId === active)) {
      this.activeTxId.set(this.liveFeed()[0]?.operationId ?? null);
    }
    const selected = this.selectedTxId();
    if (selected != null && !this.liveFeed().some((t) => t.operationId === selected)) {
      this.selectedTxId.set(null);
    }
  }

  /**
   * Insert un lot simultané en tête (ordre inversé → tête = dernière du lot).
   * Remplace toute carte déjà présente avec la même clé métier.
   */
  private revealBatch(batch: PilotageLiveMapTransaction[]): void {
    if (!batch.length) return;
    const ordered = dedupeBatchByBusinessKey([...batch].reverse());
    const ids = ordered.map((t) => t.operationId);
    const idSet = new Set(ids);
    const keySet = new Set(ordered.map((t) => liveBusinessKey(t)));

    this.liveFeed.update((prev) =>
      [
        ...ordered,
        ...prev.filter((p) => !idSet.has(p.operationId) && !keySet.has(liveBusinessKey(p))),
      ].slice(0, 100)
    );
    this.activeTxId.set(ordered[0]!.operationId);

    this.enterIds.update((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
    for (const id of ids) {
      const prevTimer = this.enterClearTimers.get(id);
      if (prevTimer != null) clearTimeout(prevTimer);
      const timer = setTimeout(() => {
        this.enterClearTimers.delete(id);
        this.enterIds.update((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, 1000);
      this.enterClearTimers.set(id, timer);
    }
  }

  private clearEnterState(): void {
    for (const t of this.enterClearTimers.values()) clearTimeout(t);
    this.enterClearTimers.clear();
    this.enterIds.set(new Set());
  }
}

/** Garde la première occurrence (déjà la plus récente du lot inversé). */
function dedupeBatchByBusinessKey(
  orderedNewestFirst: PilotageLiveMapTransaction[]
): PilotageLiveMapTransaction[] {
  const seen = new Set<string>();
  const out: PilotageLiveMapTransaction[] = [];
  for (const tx of orderedNewestFirst) {
    const key = liveBusinessKey(tx);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tx);
  }
  return out;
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
