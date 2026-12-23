import { PilotageAgenceTransaction } from '../../core/models/pilotage.models';
import {
  pilotageCompactKey,
  pilotageEcranLabel,
  pilotagePartenaireLabel,
} from './pilotage-filtres.config';

export type PilotageWalletFlow = 'in' | 'out';

export interface PilotageProduitBadge {
  key: string;
  label: string;
}

const BADGE_KEYS: ReadonlyArray<{ key: string; match: (compact: string) => boolean }> = [
  { key: 'WU', match: (c) => c === 'WU' || c.includes('WESTERNUNION') },
  { key: 'RIA', match: (c) => c === 'RIA' },
  { key: 'MONEYGRAM', match: (c) => c.includes('MONEYGRAM') },
  { key: 'FLASH_APP', match: (c) => c.includes('FLASHAPP') },
  { key: 'FLASH_TRANSFER', match: (c) => c.includes('FLASHTRANSFER') },
  { key: 'FLASHPAYMENT', match: (c) => c.includes('FLASHPAYMENT') },
  { key: 'MUKURU', match: (c) => c.includes('MUKURU') },
  { key: 'MPESA', match: (c) => c.includes('MPESA') || c.includes('VODACOM') },
  { key: 'ORANGE', match: (c) => c.includes('ORANGE') },
  { key: 'AIRTEL', match: (c) => c.includes('AIRTEL') },
  { key: 'AFRICELL', match: (c) => c.includes('AFRICELL') || c.includes('AFRIMONEY') },
  { key: 'CANAL', match: (c) => c.includes('CANAL') },
  { key: 'EASYTV', match: (c) => c.includes('EASYTV') },
  { key: 'STARTIMES', match: (c) => c.includes('STARTIMES') },
  { key: 'BLUESAT', match: (c) => c.includes('BLUESAT') || c.includes('BLEUSAT') },
  { key: 'TELCO', match: (c) => c === 'TELCO' },
];

export function pilotageProduitBadge(produit: string | null | undefined): PilotageProduitBadge {
  const raw = (produit || '').trim();
  const compact = pilotageCompactKey(raw);
  const found = BADGE_KEYS.find((item) => item.match(compact));
  const label = raw ? pilotagePartenaireLabel(raw) || raw : '—';
  return { key: found?.key ?? 'OTHER', label };
}

export function pilotageProduitMeta(tx: Pick<PilotageAgenceTransaction, 'ecran' | 'type_operation'>): string {
  const sens = pilotageEcranLabel(tx.ecran || '');
  const type = (tx.type_operation || '').trim();
  if (sens && type && type !== '—' && type.toLowerCase() !== sens.toLowerCase()) {
    return `${sens} · ${type}`;
  }
  return sens || type || '—';
}

export function pilotagePartiesTitle(
  tx: Pick<PilotageAgenceTransaction, 'expediteur' | 'beneficiaire'>
): string {
  return `${tx.expediteur || '—'} → ${tx.beneficiaire || '—'}`;
}

export function pilotageWalletFlow(
  tx: Pick<PilotageAgenceTransaction, 'ecran' | 'type_operation' | 'expediteur' | 'beneficiaire'>,
  agencyNames: readonly string[]
): PilotageWalletFlow | null {
  const ecran = (tx.ecran || '').trim();
  const type = normalizeToken(tx.type_operation);

  if (ecran === 'Envois') return 'in';
  if (ecran === 'Retraits') return 'out';

  if (ecran === 'MobileMoney') {
    // Dépôt : le wallet Flash envoie vers le numéro, comme un transfert de fonds sortant.
    // Retrait : le numéro renvoie vers le wallet Flash.
    if (type.includes('RETRAIT') || type.includes('CASHOUT') || type.includes('WITHDRAW')) return 'in';
    if (type.includes('DEPOT') || type.includes('CASHIN') || type.includes('DEPOSIT')) return 'out';
    return null;
  }

  if (ecran === 'Cashin' || ecran === 'Cashout' || ecran === 'TransfertFond') {
    const relative = flowRelativeToAgency(tx, agencyNames);
    if (relative) return relative;
    if (ecran === 'Cashin') return 'in';
    if (ecran === 'Cashout') return 'out';
    return null;
  }

  if (
    ecran === 'RechargesUnites' ||
    ecran === 'RechargesMega' ||
    ecran === 'ReportingCanal' ||
    ecran === 'ReportingEasyTV' ||
    ecran === 'ReportingBluesat' ||
    ecran === 'ReportingBleusat' ||
    ecran === 'Transactions'
  ) {
    return 'in';
  }

  return null;
}

export function pilotageWalletFlowLabel(flow: PilotageWalletFlow | null): string {
  if (flow === 'in') return 'Entrée wallet';
  if (flow === 'out') return 'Sortie wallet';
  return '';
}

function normalizeToken(value: string | null | undefined): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
}

function flowRelativeToAgency(
  tx: Pick<PilotageAgenceTransaction, 'expediteur' | 'beneficiaire'>,
  agencyNames: readonly string[]
): PilotageWalletFlow | null {
  const names = agencyNames.map(normalizeName).filter(Boolean);
  const from = normalizeName(tx.expediteur);
  const to = normalizeName(tx.beneficiaire);
  if (names.some((name) => name && to === name)) return 'in';
  if (names.some((name) => name && from === name)) return 'out';
  return null;
}

function normalizeName(value: string | null | undefined): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}
