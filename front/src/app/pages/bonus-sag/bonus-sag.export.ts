import {
  BonusSagAgenceRow,
  BonusSagGroupRow,
  BonusSagResult,
} from '../../core/models/bonus-sag.models';

export interface BonusSagExcelInput {
  filename: string;
  result: BonusSagResult;
  produitLabels: string[];
}

type ExcelBook = {
  creator: string;
  created: Date;
  addWorksheet: (name: string, opts?: object) => ExcelSheet;
  xlsx: { writeBuffer: () => Promise<ArrayBuffer> };
};

type ExcelSheet = {
  columns: { header?: string; key?: string; width?: number }[];
  getRow: (n: number) => { values: unknown[]; font?: object; fill?: object; alignment?: object };
  addRow: (values: unknown[] | Record<string, unknown>) => { font?: object; fill?: object; alignment?: object; numFmt?: string; eachCell?: (cb: (cell: ExcelCell, col: number) => void) => void };
  getColumn: (n: number) => { numFmt?: string; width?: number };
  views: object[];
};

type ExcelCell = {
  font?: object;
  fill?: object;
  alignment?: object;
  numFmt?: string;
  value?: unknown;
};

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFD500' } };
const HEADER_FONT = { bold: true, color: { argb: 'FF111111' } };
const ZEBRA = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F5E6' } };
const MONEY = '#,##0.00';

export async function downloadBonusSagExcel(input: BonusSagExcelInput): Promise<void> {
  const mod = await import('exceljs/dist/exceljs.min.js');
  const Workbook =
    (mod as { default?: { Workbook?: new () => ExcelBook }; Workbook?: new () => ExcelBook }).default
      ?.Workbook ?? (mod as { Workbook?: new () => ExcelBook }).Workbook;
  if (!Workbook) throw new Error('Excel indisponible');

  const workbook = new Workbook();
  workbook.creator = 'Flash OPS';
  workbook.created = new Date();

  writeEtatBonus(workbook, input.result.groupes, input.result.totals.bonus_total);
  writeCalculBonus(workbook, input.result.groupes);
  writeParAgence(workbook, input.result.agences);
  writeParametres(workbook, input);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = input.filename.endsWith('.xlsx') ? input.filename : `${input.filename}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

function writeEtatBonus(workbook: ExcelBook, groupes: BonusSagGroupRow[], totalBonus: number): void {
  const ws = workbook.addWorksheet('ETAT-BONUS', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const headers = ['#', 'Groupe SAG', 'Règle', 'Bonus valeur 0,15%', 'Bonus com. 10% FMI', 'Bonus total'];
  styleHeader(ws, headers);
  groupes.forEach((g, i) => {
    const row = ws.addRow([
      i + 1,
      g.libelle || g.code,
      g.regle_fmi ? '0,15% valeur + 10% com' : '0,15% valeur',
      Number(g.bonus_valeur) || 0,
      Number(g.bonus_commission) || 0,
      Number(g.bonus_total) || 0,
    ]);
    if (i % 2 === 1) paintZebra(row);
    moneyCols(row, [4, 5, 6]);
  });
  const total = ws.addRow(['', 'TOTAL', '', '', '', Number(totalBonus) || 0]);
  total.font = { bold: true };
  moneyCols(total, [6]);
  setWidths(ws, [6, 28, 28, 18, 18, 14]);
}

function writeCalculBonus(workbook: ExcelBook, groupes: BonusSagGroupRow[]): void {
  const ws = workbook.addWorksheet('Calcul Bonus', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const headers = [
    'Groupe SAG',
    'Règle',
    'Envoi nb',
    'Envoi montant',
    'Envoi commission',
    'Bonus envoi+retrait 0,15%',
    'Bonus com. 10%',
    'Sous-total valeur+com',
    'Retrait nb',
    'Retrait montant',
    'Retrait commission',
    'Montant total',
    'Commission total',
    'Bonus total',
  ];
  styleHeader(ws, headers);
  groupes.forEach((g, i) => {
    const row = ws.addRow([
      g.libelle || g.code,
      g.regle_fmi ? '0,15% + 10% com FMI' : '0,15% valeur',
      Number(g.envoi_nb) || 0,
      Number(g.envoi_montant) || 0,
      Number(g.envoi_commission) || 0,
      Number(g.bonus_valeur) || 0,
      Number(g.bonus_commission) || 0,
      Number(g.bonus_total) || 0,
      Number(g.retrait_nb) || 0,
      Number(g.retrait_montant) || 0,
      Number(g.retrait_commission) || 0,
      Number(g.montant_total) || 0,
      Number(g.commission_total) || 0,
      Number(g.bonus_total) || 0,
    ]);
    if (i % 2 === 1) paintZebra(row);
    moneyCols(row, [4, 5, 6, 7, 8, 10, 11, 12, 13, 14]);
  });
  setWidths(ws, [24, 22, 10, 14, 14, 16, 12, 14, 10, 14, 14, 14, 14, 12]);
}

function writeParAgence(workbook: ExcelBook, agences: BonusSagAgenceRow[]): void {
  const ws = workbook.addWorksheet('Par agence', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const headers = [
    'Groupe SAG',
    'Code agence',
    'Nom',
    'POS',
    'FP',
    'Envoi nb',
    'Envoi montant',
    'Envoi com.',
    'Retrait nb',
    'Retrait montant',
    'Retrait com.',
    'Montant total',
    'Bonus valeur',
    'Bonus com.',
    'Bonus total',
  ];
  styleHeader(ws, headers);
  agences.forEach((a, i) => {
    const row = ws.addRow([
      a.groupe_sag,
      a.code_agence,
      a.nom,
      a.pos_id,
      a.fp_agent,
      Number(a.envoi_nb) || 0,
      Number(a.envoi_montant) || 0,
      Number(a.envoi_commission) || 0,
      Number(a.retrait_nb) || 0,
      Number(a.retrait_montant) || 0,
      Number(a.retrait_commission) || 0,
      Number(a.montant_total) || 0,
      Number(a.bonus_valeur) || 0,
      Number(a.bonus_commission) || 0,
      Number(a.bonus_total) || 0,
    ]);
    if (i % 2 === 1) paintZebra(row);
    moneyCols(row, [7, 8, 10, 11, 12, 13, 14, 15]);
  });
  setWidths(ws, [22, 12, 28, 12, 12, 10, 14, 12, 10, 14, 12, 14, 12, 12, 12]);
}

function writeParametres(workbook: ExcelBook, input: BonusSagExcelInput): void {
  const ws = workbook.addWorksheet('Parametres');
  const p = input.result.parametres;
  const e = input.result.ecarts;
  const rows: [string, string | number][] = [
    ['Généré le', new Date().toISOString()],
    ['Du', p.from],
    ['Au', p.to],
    ['Statut', p.statut],
    ['Taux valeur', `${(Number(p.taux_valeur) * 100).toFixed(2)} %`],
    ['Taux commission FMI', `${(Number(p.taux_commission_fmi) * 100).toFixed(0)} %`],
    ['Produits', input.produitLabels.length ? input.produitLabels.join(', ') : 'Tous'],
    ['Ops hors groupe SAG', Number(e.ops_hors_groupe) || 0],
    ['Montant hors groupe', Number(e.montant_hors_groupe) || 0],
    ['Ops autre écran', Number(e.ops_autre_ecran) || 0],
    ['Nb groupes', input.result.totals.nb_groupes],
    ['Bonus total', Number(input.result.totals.bonus_total) || 0],
  ];
  styleHeader(ws, ['Paramètre', 'Valeur']);
  rows.forEach((r, i) => {
    const row = ws.addRow(r);
    if (i % 2 === 1) paintZebra(row);
  });
  setWidths(ws, [28, 60]);
}

function styleHeader(ws: ExcelSheet, headers: string[]): void {
  const row = ws.addRow(headers);
  row.eachCell?.((cell) => {
    cell.font = HEADER_FONT;
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
}

function paintZebra(row: { fill?: object; eachCell?: (cb: (cell: ExcelCell) => void) => void }): void {
  row.eachCell?.((cell) => {
    cell.fill = ZEBRA;
  });
}

function moneyCols(
  row: { eachCell?: (cb: (cell: ExcelCell, col: number) => void) => void },
  cols: number[]
): void {
  const set = new Set(cols);
  row.eachCell?.((cell, col) => {
    if (set.has(col)) cell.numFmt = MONEY;
  });
}

function setWidths(ws: ExcelSheet, widths: number[]): void {
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}
