import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Analiza2Pair,
  Analiza2RowItem,
  AnalizaDeptRow,
  AnalysisSettings,
  AppStorageState,
  ComputedVolvoRow,
  DriverDeptMap,
  DriverEvolutionSummary,
  ExcludedDriverMap,
  FleetTruckMap,
  GitsRecord,
  LiquidatedDriverMap,
  MonthlyTruckCountRow,
} from '../types/fleet';
import {
  computeAllVolvoRows,
  computeAnaliza2Pairs,
  computeAnalizaSummary,
  computeExcessLiters,
  DEFAULT_SETTINGS,
  filterExcludedSoldTrucks,
  getDiffFromNorm,
  getRowStatus,
  GITS_HEADERS,
  VOLVO_49_HEADERS,
} from './fleetEngine';
import {
  addPdfFooter,
  captureElementCanvas,
  collectPdfBlocks,
  drawPdfHeader,
  pdfSafe,
} from './pdfExport';
import { saveExcelWorkbook, saveJsPdf } from './nativeFileSave';

function round2(n: number | null | undefined): number | string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  return Math.round(n * 100) / 100;
}

function fmt2(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toFixed(2);
}

function fmt1(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toFixed(1);
}

function buildAnalizaSheet(rows: AnalizaDeptRow[]): XLSX.WorkSheet {
  const aoa: (string | number)[][] = [
    ['ANALIZĂ', '', '', '', '', '', '', '', '', '', '', '', ''],
    [
      'Departament',
      'Camioane',
      'Șoferi',
      'KM GITS',
      'Litri GITS',
      'Plin GITS',
      'Gol GITS',
      'CONDUS VOLVO (km)',
      'Litri Volvo',
      'Plin Volvo',
      'Gol Volvo',
      'TONAJ',
      'SCOR MEDIU',
    ],
    ...rows.map((r) => [
      r.departament,
      r.truckCount,
      r.driverCount,
      r.kmGits,
      r.litriGits,
      round2(r.condusPlinGits),
      round2(r.condusGolGits),
      r.condusVolvoKm,
      r.litriVolvo,
      round2(r.consumPlinVolvo),
      round2(r.consumGolVolvo),
      round2(r.tonajMediu),
      r.medieScor != null ? round2(r.medieScor) : '',
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 12 } }];
  ws['!cols'] = [
    { wch: 16 },
    { wch: 11 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 13 },
    { wch: 13 },
    { wch: 19 },
    { wch: 14 },
    { wch: 13 },
    { wch: 13 },
    { wch: 11 },
    { wch: 13 },
  ];
  return ws;
}

function buildAnaliza2PairedSheet(pairs: Analiza2Pair[]): XLSX.WorkSheet {
  const headers = [
    'nr crt',
    'nume sofer',
    'nr camion',
    'scor general',
    'consum VOLVO',
    'consum GITS',
    'consum NORMAT',
    'an fabricatie',
    'km',
  ];

  const aoa: (string | number)[][] = [];
  const merges: XLSX.Range[] = [];

  for (const pair of pairs) {
    const titleRowIdx = aoa.length;
    aoa.push([
      '',
      pair.leftTitle,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      pair.rightTitle,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
    merges.push(
      { s: { r: titleRowIdx, c: 1 }, e: { r: titleRowIdx, c: 8 } },
      { s: { r: titleRowIdx, c: 11 }, e: { r: titleRowIdx, c: 18 } }
    );
    aoa.push([...headers, '', ...headers]);

    const maxLen = Math.max(pair.leftRows.length, pair.rightRows.length, 1);
    const toCells = (item?: Analiza2RowItem): (string | number)[] =>
      item
        ? [
            item.nrCrt,
            item.numeSofer,
            item.nrCamion,
            round2(item.scorGeneral),
            round2(item.consumVolvo),
            round2(item.consumGits),
            round2(item.consumNormat),
            item.anFabricatie ?? '',
            Math.round(item.km),
          ]
        : ['', '', '', '', '', '', '', '', ''];

    for (let i = 0; i < maxLen; i++) {
      aoa.push([...toCells(pair.leftRows[i]), '', ...toCells(pair.rightRows[i])]);
    }
    aoa.push([]);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 7 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
    { wch: 13 },
    { wch: 13 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 4 },
    { wch: 7 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
    { wch: 13 },
    { wch: 13 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
  ];
  return ws;
}

function buildAnaliza2SingleTableSheet(rows: Analiza2RowItem[]): XLSX.WorkSheet {
  const data = rows.map((r) => ({
    'nr crt': r.nrCrt,
    'nume sofer': r.numeSofer,
    'nr camion': r.nrCamion,
    'scor general': round2(r.scorGeneral),
    'consum VOLVO': round2(r.consumVolvo),
    'consum GITS': round2(r.consumGits),
    'consum NORMAT': round2(r.consumNormat),
    'an fabricatie': r.anFabricatie ?? '',
    km: Math.round(r.km),
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 26 },
    { wch: 13 },
    { wch: 13 },
    { wch: 14 },
    { wch: 14 },
    { wch: 15 },
    { wch: 13 },
    { wch: 12 },
  ];
  return ws;
}

export function exportAnalizaToExcel(rows: AnalizaDeptRow[]): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildAnalizaSheet(rows), 'ANALIZA');
  void saveExcelWorkbook(wb, `ANALIZA_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportAnaliza2ToExcel(pairs: Analiza2Pair[]): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildAnaliza2PairedSheet(pairs), 'analiza 2');

  const sheetNames = [
    '1 Top Buni Punctaj+Cons',
    '2 Top Slab 1-2L OK',
    '3 Consum Bun Scor Mic',
    '4 Slabuti <2L Scor Mic',
    '5 Scor Mare Volvo Mare',
    '6 Depasire >2L',
  ];
  const flatTables = pairs.flatMap((p) => [p.leftRows, p.rightRows]);
  flatTables.forEach((rows, idx) => {
    XLSX.utils.book_append_sheet(wb, buildAnaliza2SingleTableSheet(rows), sheetNames[idx]);
  });

  void saveExcelWorkbook(wb, `analiza_2_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function buildBothAnalysesWorkbook(
  analizaRows: AnalizaDeptRow[],
  pairs: Analiza2Pair[]
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildAnalizaSheet(analizaRows), 'ANALIZA');
  XLSX.utils.book_append_sheet(wb, buildAnaliza2PairedSheet(pairs), 'analiza 2');
  return wb;
}

export function exportBothAnalysesToExcel(
  analizaRows: AnalizaDeptRow[],
  pairs: Analiza2Pair[]
): void {
  const wb = buildBothAnalysesWorkbook(analizaRows, pairs);
  void saveExcelWorkbook(wb, `Consum_Flota_Analize_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function buildVolvo49Workbook(rows: ComputedVolvoRow[]): XLSX.WorkBook {
  const g1 = Array<string>(49).fill('');
  g1[0] = 'VOLVO';
  g1[16] = 'CALCULE';
  g1[29] = 'GITS';
  g1[35] = 'CALCULE';

  const aoa: (string | number)[][] = [
    g1,
    [...VOLVO_49_HEADERS],
    ...rows.map((x) =>
      x.cells.map((c) => {
        if (c === null || c === undefined) return '';
        if (typeof c === 'number') return round2(c);
        return c;
      })
    ),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 15 } },
    { s: { r: 0, c: 16 }, e: { r: 0, c: 28 } },
    { s: { r: 0, c: 29 }, e: { r: 0, c: 34 } },
    { s: { r: 0, c: 35 }, e: { r: 0, c: 48 } },
  ];
  ws['!cols'] = VOLVO_49_HEADERS.map((h, i) => ({
    wch: i < 2 ? 22 : Math.max(12, Math.min(24, h.length + 2)),
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'IMPORT VOLVO');
  return wb;
}

export function exportVolvo49ToExcel(rows: ComputedVolvoRow[]): void {
  const wb = buildVolvo49Workbook(rows);
  void saveExcelWorkbook(wb, `IMPORT_VOLVO_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function buildGitsWorkbook(trips: GitsRecord[]): XLSX.WorkBook {
  const aoa: (string | number)[][] = [
    [...GITS_HEADERS],
    ...trips.map((g) => [
      g.a,
      g.b,
      g.c,
      g.dp,
      g.ds,
      round2(g.km),
      round2(g.l),
      round2(g.full),
      round2(g.emp),
      round2(g.t),
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = GITS_HEADERS.map(() => ({ wch: 18 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'GITS');
  return wb;
}

export function exportGitsToExcel(trips: GitsRecord[]): void {
  const wb = buildGitsWorkbook(trips);
  void saveExcelWorkbook(wb, `GITS_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

async function appendChartBlocksToDoc(
  doc: jsPDF,
  container: HTMLElement | null | undefined
): Promise<void> {
  if (!container) return;
  const blocks = collectPdfBlocks(container);
  if (blocks.length === 0) return;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const marginTop = 12;
  const marginBottom = 14;
  const printableW = pageWidth - marginX * 2;
  const maxPageH = pageHeight - marginTop - marginBottom;

  doc.addPage();
  let cursorY = marginTop;

  for (const el of blocks) {
    const canvas = await captureElementCanvas(el, '#ffffff');
    if (canvas.width <= 0 || canvas.height <= 0) continue;
    const imgW = printableW;
    const imgH = (canvas.height * imgW) / canvas.width;
    if (cursorY + imgH > pageHeight - marginBottom && cursorY > marginTop + 2) {
      doc.addPage();
      cursorY = marginTop;
    }
    const drawH = Math.min(imgH, maxPageH);
    const drawW = imgH > maxPageH ? (canvas.width * drawH) / canvas.height : imgW;
    doc.addImage(
      canvas.toDataURL('image/png'),
      'PNG',
      marginX,
      cursorY,
      drawW,
      drawH,
      undefined,
      'FAST'
    );
    cursorY += drawH + 5;
  }
}

export async function exportAnalizaToPdf(
  rows: AnalizaDeptRow[],
  volvoRows: ComputedVolvoRow[],
  chartsContainer?: HTMLElement | null
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(
    doc,
    'ANALIZA — Centralizator pe Departamente',
    `Total inregistrari Volvo procesate: ${volvoRows.length}`
  );

  autoTable(doc, {
    startY,
    head: [
      [
        'Dept.',
        'Cam.',
        'Sof.',
        'KM GITS',
        'Litri GITS',
        'Plin/Gol GITS',
        'KM Volvo',
        'Litri Volvo',
        'Plin/Gol Volvo',
        'Tonaj',
        'Scor',
      ],
    ],
    body: rows.map((r) => [
      pdfSafe(r.departament),
      String(r.truckCount),
      String(r.driverCount),
      r.kmGits.toLocaleString('ro-RO'),
      r.litriGits.toLocaleString('ro-RO'),
      `${fmt2(r.condusPlinGits)} / ${fmt2(r.condusGolGits)}`,
      r.condusVolvoKm.toLocaleString('ro-RO'),
      r.litriVolvo.toLocaleString('ro-RO'),
      `${fmt2(r.consumPlinVolvo)} / ${fmt2(r.consumGolVolvo)}`,
      fmt2(r.tonajMediu),
      r.medieScor != null ? fmt1(r.medieScor) : '—',
    ]),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [71, 85, 105], textColor: [255, 255, 255] },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
      10: { halign: 'right' },
    },
  });

  await appendChartBlocksToDoc(doc, chartsContainer);

  addPdfFooter(doc);
  await saveJsPdf(doc, `ANALIZA_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportAnaliza2ToPdf(
  pairs: Analiza2Pair[],
  deptFilter: string,
  chartsContainer?: HTMLElement | null
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const flatTables = pairs.flatMap((p) => [
    { title: p.leftTitle, rows: p.leftRows, accent: [33, 115, 70] as [number, number, number] },
    { title: p.rightTitle, rows: p.rightRows, accent: [180, 83, 9] as [number, number, number] },
  ]);

  let currentY = drawPdfHeader(
    doc,
    `analiza 2 — Cele 6 Tabele Clasament Soferi (${deptFilter})`
  );
  const pageHeight = doc.internal.pageSize.getHeight();

  flatTables.forEach((tbl, idx) => {
    if (idx > 0 && currentY > pageHeight - 55) {
      doc.addPage();
      currentY = 14;
    }

    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(`${idx + 1}. ${tbl.title}`), 12, currentY);

    autoTable(doc, {
      startY: currentY + 3,
      head: [
        [
          'nr crt',
          'nume sofer',
          'nr camion',
          'scor general',
          'consum VOLVO',
          'consum GITS',
          'consum NORMAT',
          'an fabricatie',
          'km',
        ],
      ],
      body:
        tbl.rows.length > 0
          ? tbl.rows.map((r) => [
              String(r.nrCrt),
              pdfSafe(r.numeSofer),
              pdfSafe(r.nrCamion),
              fmt1(r.scorGeneral),
              fmt2(r.consumVolvo),
              fmt2(r.consumGits),
              fmt2(r.consumNormat),
              r.anFabricatie != null ? String(r.anFabricatie) : '—',
              Math.round(r.km).toLocaleString('ro-RO'),
            ])
          : [['—', 'Niciun rezultat pentru criteriile curente', '', '', '', '', '', '', '']],
      styles: { fontSize: 7.5, cellPadding: 1.6 },
      headStyles: { fillColor: tbl.accent, textColor: [255, 255, 255] },
      columnStyles: {
        0: { halign: 'center' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right' },
      },
    });

    const lastY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      currentY + 25;
    currentY = lastY + 10;
  });

  await appendChartBlocksToDoc(doc, chartsContainer);

  addPdfFooter(doc);
  await saveJsPdf(doc, `analiza_2_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportAnaliza2SingleTableToPdf(
  title: string,
  rows: Analiza2RowItem[],
  variant: 'good' | 'warn'
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(doc, `analiza 2 — ${title}`, `${rows.length} soferi`);
  autoTable(doc, {
    startY,
    head: [
      [
        'nr crt',
        'nume sofer',
        'nr camion',
        'scor general',
        'consum VOLVO',
        'consum GITS',
        'consum NORMAT',
        'an fabricatie',
        'km',
      ],
    ],
    body:
      rows.length > 0
        ? rows.map((r) => [
            String(r.nrCrt),
            pdfSafe(r.numeSofer),
            pdfSafe(r.nrCamion),
            fmt1(r.scorGeneral),
            fmt2(r.consumVolvo),
            fmt2(r.consumGits),
            fmt2(r.consumNormat),
            r.anFabricatie != null ? String(r.anFabricatie) : '—',
            Math.round(r.km).toLocaleString('ro-RO'),
          ])
        : [['—', 'Niciun rezultat pentru criteriile curente', '', '', '', '', '', '', '']],
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: {
      fillColor: variant === 'good' ? [33, 115, 70] : [180, 83, 9],
      textColor: [255, 255, 255],
    },
    columnStyles: {
      0: { halign: 'center' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
    },
  });
  addPdfFooter(doc);
  const slug = pdfSafe(title).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32);
  void saveJsPdf(doc, `analiza2_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function appendDashboardStatusTableToDoc(
  doc: jsPDF,
  startY: number | null,
  rows: ComputedVolvoRow[],
  overLimitThreshold: number
): void {
  if (rows.length === 0) return;
  let y = startY;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y == null || y > pageHeight - 45) {
    doc.addPage();
    y = 14;
  }

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(
    pdfSafe(`Status Soferi & Camioane (${rows.length} inregistrari active)`),
    12,
    y
  );

  autoTable(doc, {
    startY: y + 3,
    head: [
      [
        'Sofer',
        'Camion',
        'Dept.',
        'KM Volvo',
        'Gol Volvo',
        'Gol GITS',
        'Normat',
        'Diferenta',
        'Scor',
        'Status & Litri',
      ],
    ],
    body: rows.map((row) => {
      const diff = getDiffFromNorm(row);
      const liters = computeExcessLiters(diff, row.r.d);
      const st = getRowStatus(row, overLimitThreshold);
      const statusStr =
        liters != null && diff != null
          ? `${st} (${diff > 0 ? '+' : ''}${Math.round(liters).toLocaleString('ro-RO')} L)`
          : st;
      return [
        pdfSafe(row.c.name),
        pdfSafe(row.c.pl),
        pdfSafe(row.c.dep),
        Math.round(row.r.d ?? 0).toLocaleString('ro-RO'),
        fmt2(row.c.W),
        fmt2(row.c.emp),
        fmt2(row.c.V),
        diff == null ? '—' : `${diff >= 0 ? '+' : ''}${fmt2(diff)}`,
        fmt1(row.c.sc),
        pdfSafe(statusStr),
      ];
    }),
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
    },
  });
}

export function exportDashboardStatusTableToPdf(
  rows: ComputedVolvoRow[],
  overLimitThreshold: number,
  subtitle?: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(
    doc,
    'Dashboard — Status Soferi & Camioane',
    subtitle || `${rows.length} inregistrari active · Prag +/-${overLimitThreshold.toFixed(1)} L/100`
  );
  appendDashboardStatusTableToDoc(doc, startY, rows, overLimitThreshold);
  addPdfFooter(doc);
  void saveJsPdf(doc, `Dashboard_Status_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function appendDriverEvolutionTableToDoc(
  doc: jsPDF,
  startY: number | null,
  drivers: DriverEvolutionSummary[],
  months: { monthKey: string; shortLabel: string }[],
  deptFilter: string
): void {
  let y = startY;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y == null || y > pageHeight - 45) {
    doc.addPage();
    y = 14;
  }

  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(
    pdfSafe(
      `Tabel Evolutie Lunara pe Soferi (${deptFilter === 'ALL' ? 'Toti' : deptFilter} · ${drivers.length} soferi)`
    ),
    12,
    y
  );

  const visibleMonths = months.slice(-10);
  autoTable(doc, {
    startY: y + 3,
    head: [
      [
        'Sofer',
        'Dept.',
        'KM Total',
        'Medie Gol',
        'Normat',
        'Evolutie',
        ...visibleMonths.map((m) => pdfSafe(m.shortLabel)),
      ],
    ],
    body: drivers.map((d) => [
      pdfSafe(d.displayName + (d.isLiquidated ? ' (Lichidat)' : '')),
      pdfSafe(d.dept),
      d.totalKm.toLocaleString('ro-RO'),
      fmt2(d.overallAvgGol),
      fmt2(d.overallAvgNormat),
      d.overallSlopeGol != null
        ? `${d.overallSlopeGol > 0 ? '+' : ''}${fmt2(d.overallSlopeGol)}`
        : '—',
      ...visibleMonths.map((m) => {
        const pt = d.monthsMap[m.monthKey];
        return pt?.avgGol != null ? fmt2(pt.avgGol) : '—';
      }),
    ]),
    styles: { fontSize: 7.2, cellPadding: 1.6 },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      ...Object.fromEntries(visibleMonths.map((_, idx) => [6 + idx, { halign: 'right' as const }])),
    },
  });
}

export function exportDriverEvolutionTableToPdf(
  drivers: DriverEvolutionSummary[],
  months: { monthKey: string; shortLabel: string }[],
  deptFilter: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(
    doc,
    'Evolutie Soferi pe Luni — Tabel Comparativ Consum Gol GITS',
    `Departament: ${deptFilter === 'ALL' ? 'Toti' : deptFilter} · ${drivers.length} soferi · ${months.length} luni`
  );
  appendDriverEvolutionTableToDoc(doc, startY, drivers, months, deptFilter);
  addPdfFooter(doc);
  void saveJsPdf(doc, `Evolutie_Soferi_Tabel_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportMonthlyTruckBreakdownToPdf(
  monthlyRows: MonthlyTruckCountRow[],
  departments: string[]
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(
    doc,
    'Situatie Camioane pe Luni — Active, Vandute cu Curse, Flote & Pe Parcare',
    `${monthlyRows.length} luni analizate`
  );

  autoTable(doc, {
    startY,
    head: [
      [
        'Luna',
        'Total Cam.',
        'Cu Curse',
        ...departments.map((d) => pdfSafe(d)),
        'Pe Parcare',
        'Vandute (cu curse)',
      ],
    ],
    body: monthlyRows.map((m) => [
      pdfSafe(m.label),
      String(m.totalTrucks),
      String(m.activeTrucks),
      ...departments.map((d) => String(m.deptCounts?.[d] ?? 0)),
      String(m.parkedCount),
      String(m.soldWithTripsCount),
    ]),
    styles: { fontSize: 8.5, cellPadding: 2.2 },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    columnStyles: Object.fromEntries(
      Array.from({ length: 4 + departments.length }, (_, i) => [
        i + 1,
        { halign: 'right' as const },
      ])
    ),
  });

  addPdfFooter(doc);
  void saveJsPdf(doc, `Situatie_Camioane_Luni_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportVolvo49ToPdf(
  rows: ComputedVolvoRow[],
  monthlyRows: MonthlyTruckCountRow[],
  departments: string[]
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  let startY = drawPdfHeader(
    doc,
    'IMPORT VOLVO — Raport Date & Calcule',
    `${rows.length} randuri afisate`
  );

  if (monthlyRows.length > 0) {
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe('Situatie Camioane pe Luni'), 12, startY);
    autoTable(doc, {
      startY: startY + 3,
      head: [
        [
          'Luna',
          'Total Cam.',
          'Cu Curse',
          ...departments.map((d) => pdfSafe(d)),
          'Pe Parcare',
          'Vandute',
        ],
      ],
      body: monthlyRows.map((m) => [
        pdfSafe(m.label),
        String(m.totalTrucks),
        String(m.activeTrucks),
        ...departments.map((d) => String(m.deptCounts?.[d] ?? 0)),
        String(m.parkedCount),
        String(m.soldWithTripsCount),
      ]),
      styles: { fontSize: 7.5, cellPadding: 1.6 },
      headStyles: { fillColor: [71, 85, 105], textColor: [255, 255, 255] },
      columnStyles: Object.fromEntries(
        Array.from({ length: 4 + departments.length }, (_, i) => [
          i + 1,
          { halign: 'right' as const },
        ])
      ),
    });
    const lastY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      startY + 25;
    startY = lastY + 8;
  }

  if (rows.length > 0) {
    const pageHeight = doc.internal.pageSize.getHeight();
    if (startY > pageHeight - 45) {
      doc.addPage();
      startY = 14;
    }
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(`Date Volvo & Calcule (${rows.length} randuri)`), 12, startY);
    autoTable(doc, {
      startY: startY + 3,
      head: [
        [
          'Sofer',
          'Camion',
          'Dept.',
          'An',
          'KM Volvo',
          'Plin Volvo',
          'Gol Volvo',
          'KM GITS',
          'Plin GITS',
          'Gol GITS',
          'Normat',
          'Dif.',
          'Scor',
          'Loc',
        ],
      ],
      body: rows.map((x) => [
        pdfSafe(x.c.name),
        pdfSafe(x.c.pl),
        pdfSafe(x.c.dep),
        x.c.an != null ? String(x.c.an) : '—',
        x.r.d != null ? Math.round(x.r.d).toLocaleString('ro-RO') : '—',
        fmt2(x.r.l),
        fmt2(x.c.W),
        x.c.km != null ? Math.round(x.c.km).toLocaleString('ro-RO') : '—',
        fmt2(x.c.full),
        fmt2(x.c.emp),
        fmt2(x.c.V),
        fmt2(x.c.AB),
        fmt1(x.c.sc),
        x.AO != null ? String(x.AO) : '—',
      ]),
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
      columnStyles: Object.fromEntries(
        Array.from({ length: 11 }, (_, i) => [i + 3, { halign: 'right' as const }])
      ),
    });
  }

  addPdfFooter(doc);
  void saveJsPdf(doc, `IMPORT_VOLVO_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportGitsToPdf(trips: GitsRecord[]): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(
    doc,
    'Sheet GITS — Curse Brute',
    `${trips.length} curse afisate`
  );

  autoTable(doc, {
    startY,
    head: [
      [
        'Nr. inm.',
        'Sofer',
        'Sofer rezerva',
        'Data plecare',
        'Data sosire',
        'KM',
        'Litri',
        'Consum plin',
        'Consum gol',
        'Tonaj',
      ],
    ],
    body: trips.map((g) => [
      pdfSafe(g.a),
      pdfSafe(g.b),
      pdfSafe(g.c),
      pdfSafe(g.dp),
      pdfSafe(g.ds),
      Math.round(g.km).toLocaleString('ro-RO'),
      Math.round(g.l).toLocaleString('ro-RO'),
      fmt2(g.full),
      fmt2(g.emp),
      fmt2(g.t),
    ]),
    styles: { fontSize: 7.5, cellPadding: 1.6 },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    columnStyles: {
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
    },
  });

  addPdfFooter(doc);
  void saveJsPdf(doc, `GITS_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportCamioaneToPdf(
  fleet: FleetTruckMap,
  plates: string[],
  filterLabel: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(
    doc,
    'CAMIOANE — Date Tehnice & Status Flota',
    `Filtru: ${filterLabel} · ${plates.length} camioane`
  );

  autoTable(doc, {
    startY,
    head: [
      [
        'Nr. Inmatriculare',
        'An',
        'Normat (L/100)',
        'Departament',
        'Alt Consum',
        'Vanduta',
        'Calcul',
      ],
    ],
    body: plates.map((p) => {
      const m = fleet[p] || {};
      return [
        pdfSafe(p),
        m.y != null ? String(m.y) : '—',
        m.n != null ? fmt2(m.n) : '—',
        pdfSafe(m.d || '—'),
        m.altConsum ? 'Da' : 'Nu',
        m.vanduta ? 'Vanduta' : 'Activa',
        m.exclusDinCalcul ? 'Exclus' : 'Inclus',
      ];
    }),
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
    },
  });

  addPdfFooter(doc);
  void saveJsPdf(doc, `CAMIOANE_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportSoferiToPdf(
  drivers: string[],
  dept: DriverDeptMap,
  liquidatedDrivers: LiquidatedDriverMap,
  excludedDrivers: ExcludedDriverMap,
  modeLabel: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(
    doc,
    'SOFERI — Departamente & Status',
    `${modeLabel} · ${drivers.length} soferi`
  );

  autoTable(doc, {
    startY,
    head: [['Nume Prenume', 'Departament', 'Status', 'Calcul']],
    body: drivers.map((k) => [
      pdfSafe(k),
      pdfSafe(dept[k] || '—'),
      liquidatedDrivers[k] ? 'Lichidat' : 'Activ',
      excludedDrivers[k] ? 'Exclus din calcul' : 'Inclus',
    ]),
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
  });

  addPdfFooter(doc);
  void saveJsPdf(doc, `SOFERI_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export interface PivotPdfGroup {
  driverName: string;
  vehiclesLabel: string;
  metrics: {
    economiePct: number | null;
    anticipare: number | null;
    franari100km: number | null;
    croazieraPct: number | null;
    rulareLiberaPct: number | null;
    condusKm: number;
    difVolvoGits: number | null;
    mediaPlinGits: number | null;
    mediaVolvo: number | null;
    mediaSarcinaMotor: number | null;
    mediaGolGits: number | null;
    consumNormatPonderat: number | null;
    mediaRalanti: number | null;
    scorGeneral: number | null;
    tonajMediu: number | null;
    scorPonderat: number | null;
  };
}

export function exportAnalizaPivotToPdf(
  groups: PivotPdfGroup[],
  subtitle?: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawPdfHeader(
    doc,
    'ANALIZA — Parametri Soferi & Vehicule',
    subtitle || `${groups.length} soferi activi`
  );

  autoTable(doc, {
    startY,
    head: [
      [
        'Sofer',
        'Vehicule',
        'Eco%',
        'Antic.',
        'Fran.',
        'Croaz%',
        'Rul.%',
        'KM',
        'Dif V/G',
        'Plin G',
        'Volvo',
        'Sarc.',
        'Gol G',
        'Norm.',
        'Ral.',
        'Scor',
        'Tonaj',
        'Sc.P.',
      ],
    ],
    body: groups.map((g) => {
      const m = g.metrics;
      return [
        pdfSafe(g.driverName),
        pdfSafe(g.vehiclesLabel),
        fmt1(m.economiePct),
        fmt1(m.anticipare),
        fmt1(m.franari100km),
        fmt1(m.croazieraPct),
        fmt1(m.rulareLiberaPct),
        Math.round(m.condusKm).toLocaleString('ro-RO'),
        fmt2(m.difVolvoGits),
        fmt2(m.mediaPlinGits),
        fmt2(m.mediaVolvo),
        fmt1(m.mediaSarcinaMotor),
        fmt2(m.mediaGolGits),
        fmt2(m.consumNormatPonderat),
        fmt1(m.mediaRalanti),
        fmt1(m.scorGeneral),
        fmt1(m.tonajMediu),
        fmt1(m.scorPonderat),
      ];
    }),
    styles: { fontSize: 6.4, cellPadding: 1.2 },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
    columnStyles: Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [i + 2, { halign: 'right' as const }])
    ),
  });

  addPdfFooter(doc);
  void saveJsPdf(doc, `ANALIZA_Parametri_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function buildCamioaneWorkbook(fleet: FleetTruckMap, plates: string[]): XLSX.WorkBook {
  const aoa: (string | number)[][] = [
    ['LISTĂ CAMIOANE FLOTĂ', '', '', '', '', '', ''],
    [
      'Nr. Înmatriculare',
      'An Fabricație',
      'Consum Normat',
      'Departament',
      'Alt Consum',
      'Vândută',
      'Exclus din calcul',
    ],
    ...plates.map((p) => {
      const m = fleet[p] || {};
      return [
        p,
        m.y ?? '',
        m.n ?? '',
        m.d ?? 'EXTERN',
        m.altConsum ? 'Da' : 'Nu',
        m.vanduta ? 'Da' : 'Nu',
        m.exclusDinCalcul ? 'Da' : 'Nu',
      ];
    }),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }];
  ws['!cols'] = [
    { wch: 18 },
    { wch: 14 },
    { wch: 15 },
    { wch: 16 },
    { wch: 12 },
    { wch: 11 },
    { wch: 18 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Camioane');
  return wb;
}

export function exportCamioaneToExcel(fleet: FleetTruckMap, plates: string[]): void {
  const wb = buildCamioaneWorkbook(fleet, plates);
  void saveExcelWorkbook(wb, `Lista_Camioane_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function buildSoferiWorkbook(
  dept: DriverDeptMap,
  liquidatedDrivers: LiquidatedDriverMap,
  excludedDrivers: ExcludedDriverMap,
  drivers: string[]
): XLSX.WorkBook {
  const aoa: (string | number)[][] = [
    ['LISTĂ ȘOFERI FLOTĂ', '', '', ''],
    ['Nume Prenume', 'Departament', 'Lichidat', 'Exclus din calcul'],
    ...drivers.map((d) => [
      d,
      dept[d] || 'EXTERN',
      liquidatedDrivers[d] ? 'Da' : 'Nu',
      excludedDrivers[d] ? 'Da' : 'Nu',
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }];
  ws['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 12 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Soferi');
  return wb;
}

export function exportSoferiToExcel(
  dept: DriverDeptMap,
  liquidatedDrivers: LiquidatedDriverMap,
  excludedDrivers: ExcludedDriverMap,
  drivers: string[]
): void {
  const wb = buildSoferiWorkbook(dept, liquidatedDrivers, excludedDrivers, drivers);
  void saveExcelWorkbook(wb, `Lista_Soferi_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function workbookToXlsxBlob(wb: XLSX.WorkBook): Blob {
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([out], { type: XLSX_MIME });
}

export function buildAllFleetExcelFilesForDrive(
  realState: AppStorageState,
  settings: AnalysisSettings = DEFAULT_SETTINGS
): Array<{ name: string; blob: Blob; mimeType: string }> {
  const files: Array<{ name: string; blob: Blob; mimeType: string }> = [];
  const calc = filterExcludedSoldTrucks(realState);
  const computedVolvo = computeAllVolvoRows(
    calc,
    settings.tonnageCoeff,
    settings.minKmScor
  );

  if (computedVolvo.length > 0 || calc.gits.length > 0) {
    const analizaRows = computeAnalizaSummary(
      computedVolvo,
      calc,
      settings.comunitateMinDays
    );
    const analiza2Pairs = computeAnaliza2Pairs(
      computedVolvo,
      'EXTERN',
      settings.minKmAnaliza2,
      realState.liquidatedDrivers,
      realState.dept,
      realState.excludedDrivers
    );
    files.push({
      name: 'Consum_Flota_Analize.xlsx',
      blob: workbookToXlsxBlob(buildBothAnalysesWorkbook(analizaRows, analiza2Pairs)),
      mimeType: XLSX_MIME,
    });
  }

  if (computedVolvo.length > 0) {
    files.push({
      name: 'IMPORT_VOLVO.xlsx',
      blob: workbookToXlsxBlob(buildVolvo49Workbook(computedVolvo)),
      mimeType: XLSX_MIME,
    });
  }

  if (realState.gits.length > 0) {
    files.push({
      name: 'GITS_Curse.xlsx',
      blob: workbookToXlsxBlob(buildGitsWorkbook(realState.gits)),
      mimeType: XLSX_MIME,
    });
  }

  const plates = Object.keys(realState.fleet).sort();
  if (plates.length > 0) {
    files.push({
      name: 'Lista_Camioane.xlsx',
      blob: workbookToXlsxBlob(buildCamioaneWorkbook(realState.fleet, plates)),
      mimeType: XLSX_MIME,
    });
  }

  const drivers = Array.from(
    new Set([
      ...Object.keys(realState.dept),
      ...Object.keys(realState.liquidatedDrivers || {}),
      ...Object.keys(realState.excludedDrivers || {}),
    ])
  ).sort();
  if (drivers.length > 0) {
    files.push({
      name: 'Lista_Soferi.xlsx',
      blob: workbookToXlsxBlob(
        buildSoferiWorkbook(
          realState.dept,
          realState.liquidatedDrivers || {},
          realState.excludedDrivers || {},
          drivers
        )
      ),
      mimeType: XLSX_MIME,
    });
  }

  return files;
}



