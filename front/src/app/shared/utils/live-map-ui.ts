import { PilotageCriteria, PilotageLiveMapTransaction } from '../../core/models/pilotage.models';
import { formatNumberFr, formatValeurFr, toLocalIsoDate } from './format.utils';

/** Sens affichage Live (badges). */
export type LiveEcranKind = 'envoi' | 'retrait' | 'other';

/** Code agence BD : pos_id sinon codeAgence (sans préfixe). */
export function liveAgenceFp(tx: Pick<PilotageLiveMapTransaction, 'posId' | 'codeAgence'>): string {
  const fp = (tx.posId || '').trim();
  if (fp) return fp;
  return (tx.codeAgence || '').trim() || '—';
}

/** Live visible seulement si la période des critères couvre aujourd’hui. */
export function criteriaIncludesToday(
  criteria: Pick<PilotageCriteria, 'from' | 'to'> | null | undefined,
  now = new Date()
): boolean {
  const from = (criteria?.from || '').trim().slice(0, 10);
  const to = (criteria?.to || '').trim().slice(0, 10);
  if (!from || !to) return false;
  const today = toLocalIsoDate(now);
  return from <= today && to >= today;
}

/**
 * Clé métier pour dédupliquer le Live (même source que Transactions).
 * Priorité : référence WU/MG ; sinon empreinte douce agence/montant/parties.
 */
export function liveBusinessKey(
  tx: Pick<
    PilotageLiveMapTransaction,
    | 'operationId'
    | 'reference'
    | 'agenceId'
    | 'montant'
    | 'expediteur'
    | 'beneficiaire'
    | 'produit'
    | 'ecran'
    | 'dateOperation'
  >
): string {
  const ref = (tx.reference || '').trim();
  if (ref && ref !== '-1' && ref !== '!') return `r:${ref}`;
  const exp = (tx.expediteur || '').trim().toUpperCase();
  const ben = (tx.beneficiaire || '').trim().toUpperCase();
  // Empreinte douce seulement si parties disponibles (SUPER_ADMIN) — sinon id seul.
  if (tx.agenceId && (exp || ben)) {
    const minute = (tx.dateOperation || '').trim().slice(0, 16);
    return `s:${tx.agenceId}|${Number(tx.montant) || 0}|${exp}|${ben}|${(tx.produit || '').trim()}|${(tx.ecran || '').trim()}|${minute}`;
  }
  return `id:${tx.operationId}`;
}

/** Montant compact pour la carte Live. */
export function liveMontantLabel(amount: number, devise: string | null | undefined): string {
  const cur = (devise || 'USD').trim().toUpperCase() || 'USD';
  const n = Number(amount) || 0;
  const abs = Math.abs(n);
  if (abs >= 1_000_000) {
    return `${formatNumberFr(n, { notation: 'compact', maximumFractionDigits: 2 })}\u00A0${cur}`;
  }
  if (abs >= 100_000) {
    return `${formatNumberFr(n, { maximumFractionDigits: 0 })}\u00A0${cur}`;
  }
  return formatValeurFr(n, cur);
}

export function liveEcranKind(ecran: string | null | undefined): LiveEcranKind {
  const s = (ecran || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  if (s.includes('envoi')) return 'envoi';
  if (s.includes('retrait')) return 'retrait';
  return 'other';
}

export function liveEcranChipClass(ecran: string | null | undefined): string {
  const kind = liveEcranKind(ecran);
  if (kind === 'envoi') return 'map-live__chip map-live__chip--envoi';
  if (kind === 'retrait') return 'map-live__chip map-live__chip--retrait';
  return 'map-live__chip map-live__chip--muted';
}

/** Libellé de légende pin aligné sur resolveAgencyPinStyle. */
export function agencyPinLegendLabel(categorie: string | undefined): string {
  const cat = (categorie || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (cat.includes('CFC')) return 'CFC';
  if (cat.includes('SAG') && cat.includes('WU')) return 'SAG WU';
  if (cat.includes('BGFI')) return 'BGFI';
  if (cat === 'POINT' || cat.startsWith('POINT ')) return 'POINT';
  if (cat.includes('X1') || cat.includes('FLASH USER')) return 'X1';
  if (cat.includes('X3') || cat.includes('FLASH POS')) return 'X3';
  if (
    cat.includes('X2') ||
    cat.includes('X4') ||
    cat.includes('X5') ||
    cat.includes('FLASH PRO') ||
    cat.includes('FLASH MERCHANT') ||
    cat.includes('FLASH FAN')
  ) {
    return 'X2 / X4 / X5';
  }
  if (
    cat.includes('NEW MIND') ||
    cat.includes('FREELENCER') ||
    cat.includes('FREELANCER') ||
    cat.includes('RZJ') ||
    cat.startsWith('RZ')
  ) {
    return 'NEW MIND / RZ';
  }
  if (cat.includes('AGGREGATEUR') || cat.includes('AGRÉGATEUR') || cat.includes('AGREGATEUR')) {
    return 'Agrégateurs';
  }
  return 'Autres';
}
