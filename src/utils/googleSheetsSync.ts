import * as XLSX from 'xlsx';
import { AppStorageState, GitsRecord, VolvoRawRow } from '../types/fleet';
import {
  authorizedGoogleFetch,
  extractSpreadsheetId,
} from './googleAuth';
import {
  colLetter,
  GITS_HEADERS,
  norm,
  swap,
  VOLVO_49_HEADERS,
} from './fleetEngine';

export interface SheetPivotLocation {
  hostSheetId: number;
  hostSheetTitle: string;
  anchorRowIndex: number;
  anchorColIndex: number;
  sourceSheetId: number;
  sourceSheetTitle: string;
  currentStartRowIndex: number;
  currentEndRowIndex: number;
  rawPivotTable: Record<string, unknown>;
}

export interface SheetTabSummary {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetInspection {
  spreadsheetId: string;
  title: string;
  tabs: SheetTabSummary[];
  matched: Partial<Record<'gits' | 'volvo' | 'camioane' | 'soferi', SheetTabSummary>>;
  pivots: SheetPivotLocation[];
}

export interface ExtendResultSummary {
  spreadsheetTitle: string;
  extendedFormulaSheets: Array<{ title: string; lastDataRow: number; formulaColumns: number }>;
  updatedPivotCount: number;
  details: string[];
}

export interface PushSyncSummary extends ExtendResultSummary {
  updatedTabs: string[];
}

interface RawPivotCell {
  pivotTable?: {
    source?: {
      sheetId?: number;
      startRowIndex?: number;
      endRowIndex?: number;
      startColumnIndex?: number;
      endColumnIndex?: number;
    };
    [key: string]: unknown;
  };
}

interface RawSheetGridData {
  startRow?: number;
  startColumn?: number;
  rowData?: Array<{
    values?: RawPivotCell[];
  }>;
}

interface RawSpreadsheetResponse {
  spreadsheetId: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
      gridProperties?: { rowCount?: number; columnCount?: number };
    };
    data?: RawSheetGridData[];
  }>;
}

function escapeA1SheetName(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function parseGoogleError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string; status?: string } };
    const msg = data?.error?.message;
    if (res.status === 403) {
      return 'Acces refuzat la Google Sheets. Reconectează-te cu Google și verifică permisiunea de editare pe fișier.';
    }
    if (res.status === 404) {
      return 'Foaia Google Sheet nu a fost găsită. Verifică link-ul sau ID-ul introdus.';
    }
    if (msg) return `${fallback} (${msg})`;
  } catch {
    // ignore JSON parse failure
  }
  return fallback;
}

function matchTabRole(title: string): 'gits' | 'volvo' | 'camioane' | 'soferi' | null {
  const n = norm(title);
  if (n === 'GITS' || n === 'FOI PARCURS' || n === 'FOI DE PARCURS') return 'gits';
  if (n === 'IMPORT VOLVO' || n === 'VOLVO' || n === 'TELEMATICA' || n === 'TELEMATICA') return 'volvo';
  if (n === 'CAMIOANE' || n === 'MASINI') return 'camioane';
  if (n === 'SOFERI') return 'soferi';
  return null;
}

export async function inspectGoogleSpreadsheet(
  spreadsheetIdOrUrl: string
): Promise<SpreadsheetInspection> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetIdOrUrl);
  if (!spreadsheetId) {
    throw new Error('Link-ul sau ID-ul Google Sheet nu este valid.');
  }

  const fields =
    'spreadsheetId,properties.title,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData.values(pivotTable)))';
  const res = await authorizedGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=${encodeURIComponent(fields)}`
  );

  if (!res.ok) {
    throw new Error(
      await parseGoogleError(res, 'Nu s-a putut citi structura Google Sheet-ului.')
    );
  }

  const data = (await res.json()) as RawSpreadsheetResponse;
  const tabs: SheetTabSummary[] = [];
  const matched: SpreadsheetInspection['matched'] = {};
  const titleById = new Map<number, string>();

  for (const s of data.sheets || []) {
    const props = s.properties;
    if (props?.sheetId == null || !props.title) continue;
    const summary: SheetTabSummary = {
      sheetId: props.sheetId,
      title: props.title,
      rowCount: props.gridProperties?.rowCount ?? 1000,
      columnCount: props.gridProperties?.columnCount ?? 26,
    };
    tabs.push(summary);
    titleById.set(props.sheetId, props.title);

    const role = matchTabRole(props.title);
    if (role && !matched[role]) {
      matched[role] = summary;
    }
  }

  const pivots: SheetPivotLocation[] = [];
  for (const s of data.sheets || []) {
    const hostId = s.properties?.sheetId;
    const hostTitle = s.properties?.title || '';
    if (hostId == null) continue;

    for (const grid of s.data || []) {
      const baseR = grid.startRow ?? 0;
      const baseC = grid.startColumn ?? 0;
      const rows = grid.rowData || [];
      for (let r = 0; r < rows.length; r++) {
        const vals = rows[r]?.values || [];
        for (let c = 0; c < vals.length; c++) {
          const pt = vals[c]?.pivotTable;
          if (!pt) continue;
          const srcId = pt.source?.sheetId ?? 0;
          pivots.push({
            hostSheetId: hostId,
            hostSheetTitle: hostTitle,
            anchorRowIndex: baseR + r,
            anchorColIndex: baseC + c,
            sourceSheetId: srcId,
            sourceSheetTitle: titleById.get(srcId) || `Foaie ${srcId}`,
            currentStartRowIndex: pt.source?.startRowIndex ?? 0,
            currentEndRowIndex: pt.source?.endRowIndex ?? 0,
            rawPivotTable: pt as Record<string, unknown>,
          });
        }
      }
    }
  }

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'Google Sheet',
    tabs,
    matched,
    pivots,
  };
}

export async function pullGoogleSheetToWorkbookFile(
  spreadsheetIdOrUrl: string,
  options?: { roles?: Array<'gits' | 'volvo' | 'camioane' | 'soferi'> }
): Promise<{ file: File; inspection: SpreadsheetInspection }> {
  const inspection = await inspectGoogleSpreadsheet(spreadsheetIdOrUrl);
  const requestedRoles = options?.roles;
  const targetTabs = requestedRoles && requestedRoles.length > 0
    ? requestedRoles
        .map((r) => inspection.matched[r])
        .filter((t): t is SheetTabSummary => Boolean(t))
    : Object.values(inspection.matched).filter(
        (t): t is SheetTabSummary => Boolean(t)
      );
  const tabsToFetch =
    targetTabs.length > 0
      ? targetTabs
      : requestedRoles && requestedRoles.length > 0
        ? []
        : inspection.tabs.slice(0, 6);

  if (tabsToFetch.length === 0) {
    throw new Error(
      requestedRoles?.includes('camioane')
        ? 'Nu am găsit foaia CAMIOANE / MASINI în Google Sheet-ul conectat.'
        : 'Foaia Google Sheet nu conține niciun tab vizibil.'
    );
  }

  const rangesQuery = tabsToFetch
    .map((t) => `ranges=${encodeURIComponent(escapeA1SheetName(t.title))}`)
    .join('&');

  const res = await authorizedGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      inspection.spreadsheetId
    )}/values:batchGet?${rangesQuery}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`
  );
  if (!res.ok) {
    throw new Error(
      await parseGoogleError(res, 'Nu s-au putut descărca datele din Google Sheet.')
    );
  }

  const batchData = (await res.json()) as {
    valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
  };

  const wb = XLSX.utils.book_new();
  tabsToFetch.forEach((tab, idx) => {
    const vr = batchData.valueRanges?.[idx];
    const rows = vr?.values || [];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, tab.title.slice(0, 31));
  });

  const arrayBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const cleanTitle = inspection.title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'CONSUM_NOU';
  const file = new File([arrayBuf], `${cleanTitle}.xlsx`, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  return { file, inspection };
}

function findHeaderRowIndex(rows: unknown[][], needle: string): number {
  const upperNeedle = norm(needle);
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    const r = rows[i];
    if (!Array.isArray(r)) continue;
    if (r.some((c) => norm(c).includes(upperNeedle))) return i;
  }
  return -1;
}

function getLastNonEmptyRow(rows: unknown[][], maxColExclusive: number): number {
  for (let r = rows.length - 1; r >= 0; r--) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const limit = Math.min(row.length, maxColExclusive);
    for (let c = 0; c < limit; c++) {
      const val = row[c];
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        return r + 1; // 1-based row number
      }
    }
  }
  return 0;
}

function groupContiguousIndices(indices: number[]): Array<{ start: number; end: number }> {
  if (indices.length === 0) return [];
  const sorted = [...indices].sort((a, b) => a - b);
  const groups: Array<{ start: number; end: number }> = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      groups.push({ start, end: prev + 1 });
      start = sorted[i];
      prev = sorted[i];
    }
  }
  groups.push({ start, end: prev + 1 });
  return groups;
}

async function fetchSheetValuesAndFormulas(
  spreadsheetId: string,
  title: string,
  sampleFormulaEndRow = 6,
  rawCheckRange = 'A:P'
): Promise<{ rawRows: unknown[][]; formulaSampleRows: unknown[][] }> {
  const sheetA1 = escapeA1SheetName(title);
  const [valRes, formRes] = await Promise.all([
    authorizedGoogleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(
        `${sheetA1}!${rawCheckRange}`
      )}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`
    ),
    authorizedGoogleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(
        `${sheetA1}!A1:AZ${sampleFormulaEndRow}`
      )}?valueRenderOption=FORMULA`
    ),
  ]);

  const rawRows = valRes.ok
    ? (((await valRes.json()) as { values?: unknown[][] }).values || [])
    : [];
  const formulaSampleRows = formRes.ok
    ? (((await formRes.json()) as { values?: unknown[][] }).values || [])
    : [];
  return { rawRows, formulaSampleRows };
}

function buildFormulaExtensionRequests(
  tab: SheetTabSummary,
  rawRows: unknown[][],
  formulaSampleRows: unknown[][],
  role: 'gits' | 'volvo' | 'other',
  overrideLastDataRow?: number
): { requests: Record<string, unknown>[]; lastDataRow: number; formulaColumnsCount: number } {
  const requests: Record<string, unknown>[] = [];
  const rawCheckWidth = role === 'volvo' ? 16 : role === 'gits' ? 11 : 16;

  let headerIdx0 = -1;
  if (role === 'volvo') headerIdx0 = findHeaderRowIndex(formulaSampleRows, 'VEHICUL');
  else if (role === 'gits') headerIdx0 = findHeaderRowIndex(formulaSampleRows, 'INMATRICULARE');
  if (headerIdx0 < 0) headerIdx0 = role === 'volvo' ? 1 : 0;

  const computedLastRow = getLastNonEmptyRow(rawRows, rawCheckWidth);
  const lastDataRow = Math.max(
    overrideLastDataRow ?? computedLastRow,
    headerIdx0 + 2
  );

  if (lastDataRow + 50 > tab.rowCount) {
    requests.push({
      appendDimension: {
        sheetId: tab.sheetId,
        dimension: 'ROWS',
        length: lastDataRow + 100 - tab.rowCount,
      },
    });
  }

  // Pick template data row below header row where formulas exist
  let templateRowIdx0 = -1;
  let formulaCols: number[] = [];
  for (
    let r = headerIdx0 + 1;
    r < Math.min(formulaSampleRows.length, headerIdx0 + 5);
    r++
  ) {
    const row = formulaSampleRows[r] || [];
    const found: number[] = [];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (typeof cell === 'string' && cell.startsWith('=')) {
        found.push(c);
      }
    }
    if (found.length > 0) {
      templateRowIdx0 = r;
      formulaCols = found;
      break;
    }
  }

  if (templateRowIdx0 >= 0 && formulaCols.length > 0 && lastDataRow > templateRowIdx0 + 1) {
    const groups = groupContiguousIndices(formulaCols);
    for (const grp of groups) {
      requests.push({
        copyPaste: {
          source: {
            sheetId: tab.sheetId,
            startRowIndex: templateRowIdx0,
            endRowIndex: templateRowIdx0 + 1,
            startColumnIndex: grp.start,
            endColumnIndex: grp.end,
          },
          destination: {
            sheetId: tab.sheetId,
            startRowIndex: templateRowIdx0,
            endRowIndex: lastDataRow,
            startColumnIndex: grp.start,
            endColumnIndex: grp.end,
          },
          pasteType: 'PASTE_FORMULA',
          pasteOrientation: 'NORMAL',
        },
      });
      if (lastDataRow < tab.rowCount) {
        const clearEndRow = Math.min(tab.rowCount, lastDataRow + 250);
        if (clearEndRow > lastDataRow) {
          requests.push({
            updateCells: {
              range: {
                sheetId: tab.sheetId,
                startRowIndex: lastDataRow,
                endRowIndex: clearEndRow,
                startColumnIndex: grp.start,
                endColumnIndex: grp.end,
              },
              fields: 'userEnteredValue',
            },
          });
        }
      }
    }
  }

  return {
    requests,
    lastDataRow,
    formulaColumnsCount: formulaCols.length,
  };
}

function buildPivotUpdateRequests(
  pivots: SheetPivotLocation[],
  lastRowBySheetId: Map<number, number>
): { requests: Record<string, unknown>[]; updatedCount: number; details: string[] } {
  const requests: Record<string, unknown>[] = [];
  const details: string[] = [];
  let updatedCount = 0;

  for (const pivot of pivots) {
    const targetEndRow = lastRowBySheetId.get(pivot.sourceSheetId);
    if (targetEndRow == null || targetEndRow <= 0) continue;

    const safeEndRow = Math.max(targetEndRow, pivot.currentStartRowIndex + 2);
    const prevSource =
      (pivot.rawPivotTable.source as Record<string, unknown> | undefined) || {};
    const clonedPivot = {
      ...pivot.rawPivotTable,
      source: {
        ...prevSource,
        sheetId: pivot.sourceSheetId,
        endRowIndex: safeEndRow,
      },
    };

    requests.push({
      updateCells: {
        rows: [
          {
            values: [{ pivotTable: clonedPivot }],
          },
        ],
        fields: 'pivotTable',
        start: {
          sheetId: pivot.hostSheetId,
          rowIndex: pivot.anchorRowIndex,
          columnIndex: pivot.anchorColIndex,
        },
      },
    });
    updatedCount++;
    details.push(
      `Pivot „${pivot.hostSheetTitle}” (${pivot.sourceSheetTitle}): extins până la rândul ${safeEndRow}`
    );
  }

  return { requests, updatedCount, details };
}

export async function extendGoogleSheetFormulasAndPivots(
  spreadsheetIdOrUrl: string,
  preloadedInspection?: SpreadsheetInspection,
  overrideRowCountsBySheetId?: Map<number, number>
): Promise<ExtendResultSummary> {
  const inspection =
    preloadedInspection ?? (await inspectGoogleSpreadsheet(spreadsheetIdOrUrl));

  const lastRowBySheetId = new Map<number, number>(
    overrideRowCountsBySheetId ? Array.from(overrideRowCountsBySheetId.entries()) : []
  );
  const allRequests: Record<string, unknown>[] = [];
  const extendedFormulaSheets: ExtendResultSummary['extendedFormulaSheets'] = [];
  const details: string[] = [];

  // Identify all data tabs + any source tab referenced by a Pivot Table
  const targetTabsMap = new Map<number, SheetTabSummary>();
  if (inspection.matched.gits) {
    targetTabsMap.set(inspection.matched.gits.sheetId, inspection.matched.gits);
  }
  if (inspection.matched.volvo) {
    targetTabsMap.set(inspection.matched.volvo.sheetId, inspection.matched.volvo);
  }
  for (const p of inspection.pivots) {
    const found = inspection.tabs.find((t) => t.sheetId === p.sourceSheetId);
    if (found) targetTabsMap.set(found.sheetId, found);
  }

  for (const tab of targetTabsMap.values()) {
    const roleRaw = matchTabRole(tab.title);
    const role: 'gits' | 'volvo' | 'other' =
      roleRaw === 'volvo' ? 'volvo' : roleRaw === 'gits' ? 'gits' : 'other';

    const { rawRows, formulaSampleRows } = await fetchSheetValuesAndFormulas(
      inspection.spreadsheetId,
      tab.title,
      8,
      role === 'gits' ? 'A:K' : 'A:P'
    );

    const ext = buildFormulaExtensionRequests(
      tab,
      rawRows,
      formulaSampleRows,
      role,
      lastRowBySheetId.get(tab.sheetId)
    );
    lastRowBySheetId.set(tab.sheetId, ext.lastDataRow);

    if (ext.requests.length > 0) {
      allRequests.push(...ext.requests);
      extendedFormulaSheets.push({
        title: tab.title,
        lastDataRow: ext.lastDataRow,
        formulaColumns: ext.formulaColumnsCount,
      });
      if (ext.formulaColumnsCount > 0) {
        details.push(
          `${tab.title}: ${ext.formulaColumnsCount} coloane cu formule extinse până la rândul ${ext.lastDataRow}`
        );
      }
    }
  }

  const pivotUpdate = buildPivotUpdateRequests(inspection.pivots, lastRowBySheetId);
  allRequests.push(...pivotUpdate.requests);
  details.push(...pivotUpdate.details);

  if (allRequests.length > 0) {
    const res = await authorizedGoogleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        inspection.spreadsheetId
      )}:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: allRequests }),
      }
    );
    if (!res.ok) {
      throw new Error(
        await parseGoogleError(
          res,
          'Nu s-au putut extinde formulele și tabelele Pivot în Google Sheet.'
        )
      );
    }
  }

  return {
    spreadsheetTitle: inspection.title,
    extendedFormulaSheets,
    updatedPivotCount: pivotUpdate.updatedCount,
    details,
  };
}

function roundNum(v: number | null | undefined): number | string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  return Math.round(v * 100) / 100;
}

function formatGitsRowValues(g: GitsRecord): (string | number)[] {
  return [
    g.a,
    g.b,
    g.c || '',
    g.dp,
    g.ds,
    roundNum(g.km),
    roundNum(g.l),
    roundNum(g.full),
    roundNum(g.emp),
    roundNum(g.t),
    g.tara ?? '',
  ];
}

function formatVolvoRawColumnsValues(
  r: VolvoRawRow,
  includeDriverNameColA: boolean
): (string | number)[] {
  const base: (string | number)[] = [
    r.b,
    r.c,
    roundNum(r.d),
    roundNum(r.e),
    roundNum(r.f),
    roundNum(r.g),
    roundNum(r.h),
    roundNum(r.i),
    roundNum(r.j),
    roundNum(r.k),
    roundNum(r.l),
    roundNum(r.m),
    roundNum(r.n),
    roundNum(r.o),
    roundNum(r.p),
  ];
  return includeDriverNameColA ? [swap(r.b), ...base] : base;
}

export async function pushAppStateToGoogleSheet(
  spreadsheetIdOrUrl: string,
  realState: AppStorageState
): Promise<PushSyncSummary> {
  const inspection = await inspectGoogleSpreadsheet(spreadsheetIdOrUrl);
  const matchedTabs = inspection.matched;
  const availableKeys = Object.keys(matchedTabs) as Array<
    keyof SpreadsheetInspection['matched']
  >;

  if (availableKeys.length === 0) {
    throw new Error(
      `În „${inspection.title}” nu am găsit foile Foi Parcurs, Telematică, CAMIOANE sau SOFERI.`
    );
  }

  const valueUpdates: Array<{ range: string; values: (string | number)[][] }> = [];
  const clearRanges: string[] = [];
  const prepResizeRequests: Record<string, unknown>[] = [];
  const overrideLastRowBySheetId = new Map<number, number>();
  const updatedTabs: string[] = [];

  // 1. GITS
  if (matchedTabs.gits) {
    const tab = matchedTabs.gits;
    const { rawRows, formulaSampleRows } = await fetchSheetValuesAndFormulas(
      inspection.spreadsheetId,
      tab.title,
      6,
      'A:K'
    );
    const hIdx0 = Math.max(0, findHeaderRowIndex(formulaSampleRows, 'INMATRICULARE'));
    const dataStartRow1 = hIdx0 + 2;
    const neededRows = dataStartRow1 - 1 + realState.gits.length;

    if (neededRows + 40 > tab.rowCount) {
      prepResizeRequests.push({
        appendDimension: {
          sheetId: tab.sheetId,
          dimension: 'ROWS',
          length: neededRows + 100 - tab.rowCount,
        },
      });
    }

    const sheetA1 = escapeA1SheetName(tab.title);
    const rowsToWrite = [
      [...GITS_HEADERS],
      ...realState.gits.map(formatGitsRowValues),
    ];
    valueUpdates.push({
      range: `${sheetA1}!A${hIdx0 + 1}:K${hIdx0 + rowsToWrite.length}`,
      values: rowsToWrite,
    });

    const prevLast = getLastNonEmptyRow(rawRows, 11);
    const newLast = hIdx0 + rowsToWrite.length;
    if (prevLast > newLast) {
      clearRanges.push(`${sheetA1}!A${newLast + 1}:K${prevLast}`);
    }
    overrideLastRowBySheetId.set(tab.sheetId, Math.max(newLast, dataStartRow1));
    updatedTabs.push(`${tab.title} (${realState.gits.length})`);
  }

  // 2. IMPORT VOLVO (writes raw columns A:P or B:P while keeping Q:AW formulas intact!)
  if (matchedTabs.volvo) {
    const tab = matchedTabs.volvo;
    const { rawRows, formulaSampleRows } = await fetchSheetValuesAndFormulas(
      inspection.spreadsheetId,
      tab.title,
      8,
      'A:P'
    );
    let hIdx0 = findHeaderRowIndex(formulaSampleRows, 'VEHICUL');
    if (hIdx0 < 0) hIdx0 = 1;
    const headerRow = formulaSampleRows[hIdx0] || [];
    const vehColIdx = headerRow.findIndex((c) => norm(c).includes('VEHICUL'));
    const soferColIdx = vehColIdx >= 1 ? vehColIdx - 1 : 1;

    const firstDataRow0 = hIdx0 + 1;
    const sampleDataRow = formulaSampleRows[firstDataRow0] || [];
    const colAIsFormula =
      soferColIdx >= 1 &&
      typeof sampleDataRow[soferColIdx - 1] === 'string' &&
      String(sampleDataRow[soferColIdx - 1]).startsWith('=');

    const writeStartCol0 =
      soferColIdx >= 1 && !colAIsFormula ? soferColIdx - 1 : soferColIdx;
    const writeEndCol0 = soferColIdx + 14; // through column P ('Total utilizare frane')
    const dataStartRow1 = firstDataRow0 + 1;
    const neededRows = dataStartRow1 - 1 + realState.volvo.length;

    if (neededRows + 40 > tab.rowCount) {
      prepResizeRequests.push({
        appendDimension: {
          sheetId: tab.sheetId,
          dimension: 'ROWS',
          length: neededRows + 100 - tab.rowCount,
        },
      });
    }

    const sheetA1 = escapeA1SheetName(tab.title);
    const startColLtr = colLetter(writeStartCol0);
    const endColLtr = colLetter(writeEndCol0);

    // Ensure group headers / row headers if completely empty
    if (headerRow.length === 0) {
      valueUpdates.push({
        range: `${sheetA1}!A2:${colLetter(VOLVO_49_HEADERS.length - 1)}2`,
        values: [[...VOLVO_49_HEADERS]],
      });
    }

    if (realState.volvo.length > 0) {
      const volvoRows = realState.volvo.map((r) =>
        formatVolvoRawColumnsValues(r, !colAIsFormula && soferColIdx >= 1)
      );
      valueUpdates.push({
        range: `${sheetA1}!${startColLtr}${dataStartRow1}:${endColLtr}${
          dataStartRow1 + volvoRows.length - 1
        }`,
        values: volvoRows,
      });
    }

    const prevLast = getLastNonEmptyRow(rawRows, 16);
    const newLast = dataStartRow1 + realState.volvo.length - 1;
    if (prevLast > newLast) {
      clearRanges.push(
        `${sheetA1}!${startColLtr}${Math.max(newLast + 1, dataStartRow1)}:${endColLtr}${prevLast}`
      );
    }
    overrideLastRowBySheetId.set(tab.sheetId, Math.max(newLast, dataStartRow1));
    updatedTabs.push(`${tab.title} (${realState.volvo.length})`);
  }

  // 3. CAMIOANE
  if (matchedTabs.camioane) {
    const tab = matchedTabs.camioane;
    const { rawRows } = await fetchSheetValuesAndFormulas(
      inspection.spreadsheetId,
      tab.title,
      5,
      'A:G'
    );
    const plates = Object.keys(realState.fleet).sort();
    const camRows: (string | number)[][] = [
      [
        'Nr. Înmatriculare',
        'An Fabricație',
        'Consum Normat',
        'Departament',
        'Alt Consum',
        'Vândută',
        'Exclus din calcul',
      ],
      ...plates.map((pl) => {
        const m = realState.fleet[pl] || {};
        return [
          pl,
          m.y ?? '',
          m.n ?? '',
          m.d || 'EXTERN',
          m.altConsum ? 'Da' : 'Nu',
          m.vanduta ? 'Da' : 'Nu',
          m.exclusDinCalcul ? 'Da' : 'Nu',
        ];
      }),
    ];
    if (camRows.length + 30 > tab.rowCount) {
      prepResizeRequests.push({
        appendDimension: {
          sheetId: tab.sheetId,
          dimension: 'ROWS',
          length: camRows.length + 50 - tab.rowCount,
        },
      });
    }
    const sheetA1 = escapeA1SheetName(tab.title);
    valueUpdates.push({
      range: `${sheetA1}!A1:G${camRows.length}`,
      values: camRows,
    });
    const prevLast = getLastNonEmptyRow(rawRows, 7);
    if (prevLast > camRows.length) {
      clearRanges.push(`${sheetA1}!A${camRows.length + 1}:G${prevLast}`);
    }
    overrideLastRowBySheetId.set(tab.sheetId, Math.max(camRows.length, 2));
    updatedTabs.push(`${tab.title} (${plates.length})`);
  }

  // 4. SOFERI
  if (matchedTabs.soferi) {
    const tab = matchedTabs.soferi;
    const { rawRows } = await fetchSheetValuesAndFormulas(
      inspection.spreadsheetId,
      tab.title,
      5,
      'A:D'
    );
    const drivers = Array.from(
      new Set([
        ...Object.keys(realState.dept),
        ...Object.keys(realState.liquidatedDrivers || {}),
        ...Object.keys(realState.excludedDrivers || {}),
      ])
    ).sort();
    const sofRows: (string | number)[][] = [
      ['Nume Prenume', 'Departament', 'Lichidat', 'Exclus din calcul'],
      ...drivers.map((d) => [
        d,
        realState.dept[d] || 'EXTERN',
        realState.liquidatedDrivers?.[d] ? 'Da' : 'Nu',
        realState.excludedDrivers?.[d] ? 'Da' : 'Nu',
      ]),
    ];
    if (sofRows.length + 30 > tab.rowCount) {
      prepResizeRequests.push({
        appendDimension: {
          sheetId: tab.sheetId,
          dimension: 'ROWS',
          length: sofRows.length + 50 - tab.rowCount,
        },
      });
    }
    const sheetA1 = escapeA1SheetName(tab.title);
    valueUpdates.push({
      range: `${sheetA1}!A1:D${sofRows.length}`,
      values: sofRows,
    });
    const prevLast = getLastNonEmptyRow(rawRows, 4);
    if (prevLast > sofRows.length) {
      clearRanges.push(`${sheetA1}!A${sofRows.length + 1}:D${prevLast}`);
    }
    overrideLastRowBySheetId.set(tab.sheetId, Math.max(sofRows.length, 2));
    updatedTabs.push(`${tab.title} (${drivers.length})`);
  }

  // Step A: Grow sheet grids if needed
  if (prepResizeRequests.length > 0) {
    const resizeRes = await authorizedGoogleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        inspection.spreadsheetId
      )}:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: prepResizeRequests }),
      }
    );
    if (!resizeRes.ok) {
      throw new Error(
        await parseGoogleError(resizeRes, 'Nu s-a putut mări numărul de rânduri în Google Sheet.')
      );
    }
  }

  // Step B: Clear trailing rows if dataset shrank
  if (clearRanges.length > 0) {
    await authorizedGoogleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        inspection.spreadsheetId
      )}/values:batchClear`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ranges: clearRanges }),
      }
    );
  }

  // Step C: Batch write cell values
  if (valueUpdates.length > 0) {
    const writeRes = await authorizedGoogleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        inspection.spreadsheetId
      )}/values:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: valueUpdates,
        }),
      }
    );
    if (!writeRes.ok) {
      throw new Error(
        await parseGoogleError(writeRes, 'Nu s-au putut scrie datele în Google Sheet.')
      );
    }
  }

  // Step D: Re-inspect refreshed metadata & extend formulas + Pivot Table intervals
  const refreshedInspection = await inspectGoogleSpreadsheet(inspection.spreadsheetId);
  const extSummary = await extendGoogleSheetFormulasAndPivots(
    inspection.spreadsheetId,
    refreshedInspection,
    overrideLastRowBySheetId
  );

  return {
    ...extSummary,
    updatedTabs,
  };
}
