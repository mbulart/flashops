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

  constructor(
    private readonly load: LiveFeedLoader,
    /** Lot simultané (même delay) — un seul update UI. */
    private readonly onReveal: (batch: PilotageLiveMapTransaction[]) => void,
    private readonly onStatus?: (msg: string) => void,
    /** Snapshot courant (fenêtre live) — pour retirer les fantômes ETL. */
    private readonly onSnapshot?: (items: PilotageLiveMapTransaction[]) => void
  ) {}

  /** Démarre un nouveau flux (reset pipeline / timers). */
  start(criteria: PilotageCriteria | null | undefined): void {
    this.stopPolling();
    this.clearTimers();
    this.sub?.unsubscribe();
    this.sub = undefined;
    this.scheduledIds.clear();
    this.replayEpoch0 = null;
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
        this.schedule(items);
      },
      error: () => this.onStatus?.('Flux live indisponible'),
    });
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
