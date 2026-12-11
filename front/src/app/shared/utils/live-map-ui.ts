import { PilotageLiveMapTransaction } from '../../core/models/pilotage.models';

/** Sens affichage Live (badges). */
export type LiveEcranKind = 'envoi' | 'retrait' | 'other';

/** Code agence BD : pos_id sinon codeAgence (sans préfixe). */
export function liveAgenceFp(tx: Pick<PilotageLiveMapTransaction, 'posId' | 'codeAgence'>): string {
  const fp = (tx.posId || '').trim();
  if (fp) return fp;
  return (tx.codeAgence || '').trim() || '—';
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
