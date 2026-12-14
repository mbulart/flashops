import { Observable, Subscription } from 'rxjs';
import {
  PilotageCriteria,
  PilotageLiveMapTransaction,
  PilotageLiveMapTransactions,
} from '../../core/models/pilotage.models';

export type LiveFeedLoader = (
  criteria: PilotageCriteria,
  minutes: number
) => Observable<PilotageLiveMapTransactions>;

/** Rejoue les écarts BDD et appelle onReveal pour chaque tx (pulse + log). */
export class LiveMapFeedController {
  private pollTimer?: ReturnType<typeof setInterval>;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private sub?: Subscription;
  private scheduledIds = new Set<number>();
  private replayEpoch0: number | null = null;
  private replayStartedAt = 0;
  private criteria: PilotageCriteria | null = null;
  /** Dernière vérif « nouvel export » (ms). */
  private lastLotCheckAt = 0;

  constructor(
    private readonly load: LiveFeedLoader,
    /** Lot simultané (même delay) — un seul update UI. */
    private readonly onReveal: (batch: PilotageLiveMapTransaction[]) => void,
    private readonly onStatus?: (msg: string) => void,
    /** Snapshot courant (fenêtre live) — pour retirer les fantômes ETL. */
    private readonly onSnapshot?: (items: PilotageLiveMapTransaction[]) => void,
    /**
     * Top 10 affiché vs top 10 frais : si lot différent (nouvel export),
     * bascule fluide sans que l’utilisateur voie un reset.
     */
    private readonly onLotSwitch?: (
      freshTop10: PilotageLiveMapTransaction[],
      snapshot: PilotageLiveMapTransaction[]
    ) => void,
    /** Top 10 actuel du feed UI (ids). */
    private readonly getDisplayedTopIds?: () => number[]
  ) {}

  /** Démarre un nouveau flux (reset pipeline / timers). */
  start(criteria: PilotageCriteria | null | undefined): void {
    this.stopPolling();
    this.clearTimers();
    this.sub?.unsubscribe();
    this.sub = undefined;
    this.scheduledIds.clear();
    this.replayEpoch0 = null;
    this.lastLotCheckAt = 0;
    this.criteria = null;
    if (!criteria) return;
    this.criteria = criteria;
    this.fetch();
    this.pollTimer = setInterval(() => this.fetch(), 20_000);
  }

  /** Reprend le poll sans rejouer les tx déjà planifiées. */
  resume(criteria: PilotageCriteria | null | undefined): void {
    if (!criteria) {
      this.stopPolling();
      return;
    }
    this.criteria = criteria;
    if (this.pollTimer != null) return;
    this.fetch();
    this.pollTimer = setInterval(() => this.fetch(), 20_000);
  }

  /** Alias historique. */
  stop(_clearUi = true): void {
    this.stopPolling();
    this.clearTimers();
    this.sub?.unsubscribe();
    this.sub = undefined;
    this.scheduledIds.clear();
    this.replayEpoch0 = null;
    this.lastLotCheckAt = 0;
    this.criteria = null;
  }

  /** Arrête le poll / fetch en cours, conserve scheduledIds pour reprise. */
  stopPolling(): void {
    if (this.pollTimer != null) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
    this.sub?.unsubscribe();
    this.sub = undefined;
  }

  /**
   * Après bascule de lot : annule le replay de l’ancien export,
   * considère le snapshot comme déjà « rattrapé », reprend l’incrémental.
   */
  adoptNewLot(snapshot: PilotageLiveMapTransaction[]): void {
    this.clearTimers();
    this.scheduledIds.clear();
    for (const tx of snapshot) {
      if (tx.operationId > 0) this.scheduledIds.add(tx.operationId);
    }
    let maxEpoch = 0;
    for (const tx of snapshot) {
      if (tx.tsEpoch > maxEpoch) maxEpoch = tx.tsEpoch;
    }
    this.replayEpoch0 = maxEpoch > 0 ? maxEpoch : null;
    this.replayStartedAt = performance.now();
    this.lastLotCheckAt = Date.now();
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  private fetch(): void {
    const criteria = this.criteria;
    if (!criteria) return;
    this.sub?.unsubscribe();
    this.sub = this.load(criteria, 5).subscribe({
      next: (data) => {
        const items = (data.items ?? []).filter(
          (tx) =>
            tx.operationId > 0 &&
            tx.tsEpoch > 0 &&
            tx.latitude != null &&
            tx.longitude != null &&
            Number.isFinite(tx.latitude) &&
            Number.isFinite(tx.longitude)
        );
        this.onSnapshot?.(items);
        if (!items.length) {
          this.onStatus?.('Aucune transaction géolocalisée récente');
          return;
        }
        if (this.maybeSwitchLot(items)) {
          return; // bascule gérée — pas de schedule incrémental sur l’ancien lot
        }
        this.schedule(items);
      },
      error: () => this.onStatus?.('Flux live indisponible'),
    });
  }

  /**
   * Toutes les ~60 s : compare le top 10 affiché au top 10 frais.
   * Si c’est un autre export, bascule immédiatement (UI fluide côté store).
   */
  private maybeSwitchLot(items: PilotageLiveMapTransaction[]): boolean {
    const now = Date.now();
    if (this.lastLotCheckAt > 0 && now - this.lastLotCheckAt < 60_000) {
      return false;
    }
    // Première vérif : mémoriser sans basculer (évite un switch au démarrage).
    if (this.lastLotCheckAt === 0) {
      this.lastLotCheckAt = now;
      return false;
    }
    this.lastLotCheckAt = now;

    const displayed = (this.getDisplayedTopIds?.() ?? []).filter((id) => id > 0).slice(0, 10);
    if (displayed.length < 3) return false;

    const freshTop = newestFirst(items).slice(0, 10);
    const freshIds = freshTop.map((t) => t.operationId);
    if (freshIds.length < 3) return false;

    if (!lotsDiffer(displayed, freshIds)) return false;

    this.onLotSwitch?.(freshTop, items);
    return true;
  }

  private schedule(items: PilotageLiveMapTransaction[]): void {
    const pending = items.filter((tx) => !this.scheduledIds.has(tx.operationId));
    if (!pending.length) return;

    if (this.replayEpoch0 == null) {
      this.replayEpoch0 = pending[0]!.tsEpoch;
      this.replayStartedAt = performance.now();
      this.clearTimers();
    }
    const t0 = this.replayEpoch0;
    const elapsedMs = performance.now() - this.replayStartedAt;

    const byDelay = new Map<number, PilotageLiveMapTransaction[]>();
    for (const tx of pending) {
      this.scheduledIds.add(tx.operationId);
      const delayMs = Math.max(0, Math.round((tx.tsEpoch - t0) * 1000 - elapsedMs));
      const bucket = byDelay.get(delayMs) ?? [];
      bucket.push(tx);
      byDelay.set(delayMs, bucket);
    }

    for (const [delayMs, batch] of byDelay) {
      const timer = setTimeout(() => {
        if (batch.length) this.onReveal(batch);
      }, delayMs);
      this.timers.push(timer);
    }
  }
}

/** Plus récent en tête. */
export function newestFirst(
  items: PilotageLiveMapTransaction[]
): PilotageLiveMapTransaction[] {
  return [...items].sort(
    (a, b) => b.tsEpoch - a.tsEpoch || b.operationId - a.operationId
  );
}

/**
 * True si le top frais ressemble à un autre export (peu d’ids en commun).
 */
export function lotsDiffer(displayedTop: number[], freshTop: number[]): boolean {
  if (!displayedTop.length || !freshTop.length) return false;
  const shown = new Set(displayedTop);
  const overlap = freshTop.filter((id) => shown.has(id)).length;
  const ratio = overlap / Math.min(displayedTop.length, freshTop.length);
  // Nouvel export : quasi aucun id partagé dans le top 10.
  if (ratio <= 0.3) return true;
  const maxShown = Math.max(...displayedTop);
  const maxFresh = Math.max(...freshTop);
  // Gros saut d’ids + faible overlap → nouvel import.
  if (maxFresh > maxShown && overlap <= 2) return true;
  return false;
}
