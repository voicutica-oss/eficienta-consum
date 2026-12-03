export const GOOGLE_APPS_SCRIPT_CODE = `/**
 * ConsumFlota — Script Automatizare Google Sheets (Auto-extindere randuri, formule si Pivot)
 *
 * INSTALARE IN GOOGLE SHEETS:
 * 1. Deschide fisierul tau Google Sheet (ex: CONSUM  NOU).
 * 2. Din meniu: Extensii -> Apps Script.
 * 3. Sterge codul existent, lipeste tot acest script si apasa Salvare (Ctrl+S).
 * 4. In panoul din stanga, la "Servicii" (+), cauta "Google Sheets API" si apasa Adauga.
 *    (Necesita acest serviciu pentru ca tabelele Pivot sa isi mareasca intervalul automat.)
 * 5. Reincarca foaia Google Sheet: va aparea meniul "ConsumFlota Sync" in bara de sus!
 * 6. Din meniul "ConsumFlota Sync" apasa "Activeaza auto-extindere automata (Trigger)".
 */

var SHEET_CONFIGS = [
  { aliases: ['IMPORT VOLVO', 'VOLVO'], headerNeedle: 'VEHICUL', inputColsEnd: 16 },
  { aliases: ['GITS'], headerNeedle: 'INMATRICULARE', inputColsEnd: 10 },
  { aliases: ['CAMIOANE', 'MASINI'], headerNeedle: '', inputColsEnd: 7 },
  { aliases: ['SOFERI'], headerNeedle: '', inputColsEnd: 4 },
];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ConsumFlota Sync')
    .addItem('Extinde randuri, formule si Pivot acum', 'sincronizeazaSiExtindeTot')
    .addSeparator()
    .addItem('Activeaza auto-extindere automata (Trigger)', 'instaleazaTriggerAutomat')
    .addItem('Dezactiveaza trigger automat', 'stergeTriggereConsumFlota')
    .addToUi();
}

function normalizeSheetToken_(val) {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toUpperCase()
    .replace(/\\s+/g, ' ')
    .trim();
}

function findHeaderRow_(sheet, needle) {
  if (!needle) return 1;
  var maxScan = Math.min(sheet.getLastRow(), 15);
  if (maxScan < 1) return 1;
  var values = sheet.getRange(1, 1, maxScan, Math.min(sheet.getLastColumn() || 16, 20)).getValues();
  var target = normalizeSheetToken_(needle);
  for (var r = 0; r < values.length; r++) {
    for (var c = 0; c < values[r].length; c++) {
      if (normalizeSheetToken_(values[r][c]).indexOf(target) !== -1) {
        return r + 1;
      }
    }
  }
  return 1;
}

function getActualLastDataRow_(sheet, headerRow, inputColsEnd) {
  var maxRow = sheet.getMaxRows();
  if (maxRow <= headerRow) return headerRow;
  var checkCols = Math.min(inputColsEnd, sheet.getMaxColumns());
  var values = sheet.getRange(headerRow + 1, 1, maxRow - headerRow, checkCols).getValues();
  for (var r = values.length - 1; r >= 0; r--) {
    for (var c = 0; c < values[r].length; c++) {
      var cell = values[r][c];
      if (cell !== '' && cell !== null && String(cell).trim() !== '') {
        return headerRow + 1 + r;
      }
    }
  }
  return headerRow;
}

function extendSheetRowsAndFormulas_(sheet, cfg) {
  var headerRow = findHeaderRow_(sheet, cfg.headerNeedle);
  var lastDataRow = getActualLastDataRow_(sheet, headerRow, cfg.inputColsEnd);

  // Lasa mereu cel putin 50 de randuri libere sub ultimul rand cu date
  var maxRows = sheet.getMaxRows();
  if (lastDataRow + 50 > maxRows) {
    sheet.insertRowsAfter(maxRows, lastDataRow + 80 - maxRows);
  }

  var maxCols = sheet.getLastColumn();
  if (maxCols <= 0 || lastDataRow <= headerRow) {
    return Math.max(lastDataRow, headerRow + 1);
  }

  // Detecteaza automat randul-sablon cu formule (de obicei primul rand de date sub header)
  var scanBottom = Math.min(lastDataRow, headerRow + 4);
  var templateRow = -1;
  var formulaCols = [];
  for (var r = headerRow + 1; r <= scanBottom; r++) {
    var rowFormulas = sheet.getRange(r, 1, 1, maxCols).getFormulas()[0];
    var found = [];
    for (var c = 0; c < rowFormulas.length; c++) {
      if (rowFormulas[c] && rowFormulas[c].indexOf('=') === 0) {
        found.push(c + 1);
      }
    }
    if (found.length > 0) {
      templateRow = r;
      formulaCols = found;
      break;
    }
  }

  if (templateRow > 0 && formulaCols.length > 0 && lastDataRow > templateRow) {
    // Grupeaza coloanele cu formule contigue (ex: Q:AC, AJ:AW) si copiaza formulele pana jos
    var startCol = formulaCols[0];
    var prevCol = formulaCols[0];
    for (var i = 1; i <= formulaCols.length; i++) {
      var curr = i < formulaCols.length ? formulaCols[i] : -1;
      if (curr !== prevCol + 1) {
        var width = prevCol - startCol + 1;
        var srcRange = sheet.getRange(templateRow, startCol, 1, width);
        var dstRange = sheet.getRange(templateRow, startCol, lastDataRow - templateRow + 1, width);
        srcRange.copyTo(dstRange, SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);

        // Curata eventuale formule ramase goale sub ultimul rand cu date
        var leftoverStart = lastDataRow + 1;
        var leftoverRows = Math.min(sheet.getMaxRows(), lastDataRow + 250) - leftoverStart + 1;
        if (leftoverRows > 0) {
          sheet.getRange(leftoverStart, startCol, leftoverRows, width).clearContent();
        }

        startCol = curr;
      }
      prevCol = curr;
    }
  }

  return Math.max(lastDataRow, headerRow + 1);
}

function updateAllPivotTableRanges_(ss, lastRowBySheetId) {
  if (typeof Sheets === 'undefined') {
    throw new Error(
      'Activeaza serviciul "Google Sheets API": in Apps Script apasa (+) langa Servicii si adauga Google Sheets API.'
    );
  }

  var ssId = ss.getId();
  var meta = Sheets.Spreadsheets.get(ssId, {
    fields: 'sheets(properties(sheetId,title),data(startRow,startColumn,rowData.values(pivotTable)))',
  });

  var requests = [];
  var sheetsMeta = meta.sheets || [];
  for (var s = 0; s < sheetsMeta.length; s++) {
    var sheetMeta = sheetsMeta[s];
    var hostSheetId = sheetMeta.properties.sheetId;
    var grids = sheetMeta.data || [];

    for (var g = 0; g < grids.length; g++) {
      var grid = grids[g];
      var baseR = grid.startRow || 0;
      var baseC = grid.startColumn || 0;
      var rows = grid.rowData || [];

      for (var r = 0; r < rows.length; r++) {
        var vals = rows[r].values || [];
        for (var c = 0; c < vals.length; c++) {
          var pt = vals[c].pivotTable;
          if (!pt || !pt.source) continue;

          var srcSheetId = pt.source.sheetId || 0;
          var targetEndRow = lastRowBySheetId[srcSheetId];
          if (!targetEndRow) continue;

          var startRowIndex = pt.source.startRowIndex || 0;
          var nextEndRow = Math.max(targetEndRow, startRowIndex + 2);
          if (pt.source.endRowIndex === nextEndRow) continue;

          pt.source.sheetId = srcSheetId;
          pt.source.endRowIndex = nextEndRow;

          requests.push({
            updateCells: {
              rows: [{ values: [{ pivotTable: pt }] }],
              fields: 'pivotTable',
              start: {
                sheetId: hostSheetId,
                rowIndex: baseR + r,
                columnIndex: baseC + c,
              },
            },
          });
        }
      }
    }
  }

  if (requests.length > 0) {
    Sheets.Spreadsheets.batchUpdate({ requests: requests }, ssId);
  }
  return requests.length;
}

function sincronizeazaSiExtindeTot() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var allSheets = ss.getSheets();
    var lastRowBySheetId = {};

    for (var i = 0; i < allSheets.length; i++) {
      var sheet = allSheets[i];
      var nameNorm = normalizeSheetToken_(sheet.getName());
      var matchedCfg = null;
      for (var j = 0; j < SHEET_CONFIGS.length; j++) {
        if (SHEET_CONFIGS[j].aliases.indexOf(nameNorm) !== -1) {
          matchedCfg = SHEET_CONFIGS[j];
          break;
        }
      }
      if (matchedCfg) {
        lastRowBySheetId[sheet.getSheetId()] = extendSheetRowsAndFormulas_(sheet, matchedCfg);
      } else {
        // Fallback pentru alte foi sursa folosite de tabele Pivot
        var rLast = getActualLastDataRow_(sheet, 1, 16);
        lastRowBySheetId[sheet.getSheetId()] = Math.max(rLast, 2);
      }
    }

    var pivotCount = updateAllPivotTableRanges_(ss, lastRowBySheetId);
    ss.toast(
      'Formule extinse automat si ' + pivotCount + ' tabele Pivot actualizate!',
      'ConsumFlota Sync',
      5
    );
  } catch (err) {
    SpreadsheetApp.getUi().alert('ConsumFlota Sync: ' + (err && err.message ? err.message : err));
  } finally {
    lock.releaseLock();
  }
}

function laModificareFoaie(e) {
  if (!e) return;
  sincronizeazaSiExtindeTotSilent_();
}

function onEdit(e) {
  if (!e || !e.range) return;
  var sheetName = normalizeSheetToken_(e.range.getSheet().getName());
  if (
    sheetName === 'IMPORT VOLVO' ||
    sheetName === 'VOLVO' ||
    sheetName === 'GITS'
  ) {
    sincronizeazaSiExtindeTotSilent_();
  }
}

function sincronizeazaSiExtindeTotSilent_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var allSheets = ss.getSheets();
    var lastRowBySheetId = {};

    for (var i = 0; i < allSheets.length; i++) {
      var sheet = allSheets[i];
      var nameNorm = normalizeSheetToken_(sheet.getName());
      var matchedCfg = null;
      for (var j = 0; j < SHEET_CONFIGS.length; j++) {
        if (SHEET_CONFIGS[j].aliases.indexOf(nameNorm) !== -1) {
          matchedCfg = SHEET_CONFIGS[j];
          break;
        }
      }
      if (matchedCfg) {
        lastRowBySheetId[sheet.getSheetId()] = extendSheetRowsAndFormulas_(sheet, matchedCfg);
      } else {
        lastRowBySheetId[sheet.getSheetId()] = Math.max(getActualLastDataRow_(sheet, 1, 16), 2);
      }
    }

    if (typeof Sheets !== 'undefined') {
      updateAllPivotTableRanges_(ss, lastRowBySheetId);
    }
  } catch (ignore) {
    // Silent inside automatic edit trigger
  } finally {
    lock.releaseLock();
  }
}

function instaleazaTriggerAutomat() {
  stergeTriggereConsumFlota();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.newTrigger('laModificareFoaie')
    .forSpreadsheet(ss)
    .onChange()
    .create();
  sincronizeazaSiExtindeTot();
}

function stergeTriggereConsumFlota() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    var fn = triggers[i].getHandlerFunction();
    if (fn === 'laModificareFoaie') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}
`;
