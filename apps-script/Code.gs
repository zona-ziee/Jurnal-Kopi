/**
 * Personal Coffee Journal - Google Apps Script API (Tahap 1: Setup & Ping)
 *
 * Skrip ini harus terikat ke Google Sheet (container-bound):
 * Buka Google Sheet -> Extensions > Apps Script.
 *
 * Setup awal:
 * 1. Jalankan fungsi `setup()` satu kali dari editor Apps Script.
 *    (Aman dijalankan ulang / idempotent: tidak menghapus data).
 * 2. Project Settings > Script Properties:
 *    Tambahkan Key: `API_TOKEN`, Value: token acak (`openssl rand -hex 24`).
 * 3. Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 * 4. Setiap kali mengubah kode, WAJIB buat deployment versi baru:
 *    Deploy > Manage deployments > Edit > Version: New version > Deploy.
 */

var SHEET_NAME = 'cups';
var STICKER_FOLDER_NAME = 'coffee-stickers';
var HEADERS = [
  'id',
  'brewed_at',
  'local_date',
  'name',
  'category',
  'roast',
  'temperature',
  'caffeine_mg',
  'image_file_id',
  'dose_g',
  'water_g',
  'grinder',
  'clicks',
  'water_temp_c',
  'brew_time_sec',
  'notes',
  'created_at',
  'updated_at'
];

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function getExpectedToken() {
  return PropertiesService.getScriptProperties().getProperty('API_TOKEN') || '';
}

function isAuthorized(token) {
  var expected = getExpectedToken();
  if (!expected || !token) {
    return false;
  }
  return String(token) === String(expected);
}

function findStickerFolder() {
  var folders = DriveApp.getFoldersByName(STICKER_FOLDER_NAME);
  return folders.hasNext() ? folders.next() : null;
}

/**
 * Idempotent one-time setup:
 * - Membuat tab `cups` dengan 18 kolom header jika belum ada
 * - Memformat kolom `id` dan `local_date` sebagai Plain Text (`@`)
 * - Membuat folder Drive `coffee-stickers` jika belum ada
 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Skrip harus terikat ke Google Sheet (Extensions > Apps Script).');
  }

  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }

  var maxCols = HEADERS.length;
  var firstRow = sheet.getRange(1, 1, 1, maxCols).getValues()[0];
  var isHeaderEmpty = firstRow.every(function (cell) {
    return cell === '' || cell === null;
  });

  if (isHeaderEmpty) {
    sheet.getRange(1, 1, 1, maxCols).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }

  var totalRows = Math.max(sheet.getMaxRows() - 1, 1);
  // Kolom A (id) & Kolom C (local_date) wajib Plain Text agar tidak auto-format Date
  sheet.getRange(2, 1, totalRows, 1).setNumberFormat('@');
  sheet.getRange(2, 3, totalRows, 1).setNumberFormat('@');
  // Kolom B (brewed_at) angka bulat apa adanya
  sheet.getRange(2, 2, totalRows, 1).setNumberFormat('0');

  var folder = findStickerFolder();
  if (!folder) {
    folder = DriveApp.createFolder(STICKER_FOLDER_NAME);
  }

  return {
    sheetReady: true,
    folderReady: Boolean(folder),
    sheetName: sheet.getName(),
    folderId: folder.getId()
  };
}

function checkReadiness() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetReady = false;
  if (ss) {
    var sheet = ss.getSheetByName(SHEET_NAME);
    if (sheet) {
      var row1 = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
      sheetReady = HEADERS.every(function (h, i) {
        return row1[i] === h;
      });
    }
  }
  var folderReady = Boolean(findStickerFolder());
  return {
    sheetReady: sheetReady,
    folderReady: folderReady
  };
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    if (!isAuthorized(params.token)) {
      return jsonResponse({ ok: false, error: 'unauthorized' });
    }

    var action = params.action || '';
    if (action === 'ping') {
      var status = checkReadiness();
      return jsonResponse({
        ok: true,
        data: {
          status: 'pong',
          method: 'GET',
          sheetReady: status.sheetReady,
          folderReady: status.folderReady,
          timestamp: new Date().toISOString()
        }
      });
    }

    if (action === 'getImage') {
      var fileId = String(params.fileId || '').trim();
      if (!fileId) {
        return jsonResponse({ ok: false, error: 'fileId wajib diisi.' });
      }
      var file = DriveApp.getFileById(fileId);
      var blob = file.getBlob();
      var base64 = Utilities.base64Encode(blob.getBytes());
      var mimeType = blob.getContentType() || 'image/webp';
      return jsonResponse({
        ok: true,
        data: {
          fileId: fileId,
          dataUrl: 'data:' + mimeType + ';base64,' + base64
        }
      });
    }

    return jsonResponse({ ok: false, error: 'Aksi GET tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(raw);

    if (!isAuthorized(body.token)) {
      return jsonResponse({ ok: false, error: 'unauthorized' });
    }

    var action = body.action || '';
    if (action === 'ping') {
      var status = checkReadiness();
      return jsonResponse({
        ok: true,
        data: {
          status: 'pong',
          method: 'POST',
          sheetReady: status.sheetReady,
          folderReady: status.folderReady,
          timestamp: new Date().toISOString()
        }
      });
    }

    if (action === 'uploadTest') {
      var imageBase64 = String(body.imageBase64 || '');
      if (!imageBase64) {
        return jsonResponse({ ok: false, error: 'imageBase64 kosong.' });
      }

      var mimeType = String(body.mimeType || 'image/webp');
      var commaIdx = imageBase64.indexOf(',');
      if (commaIdx !== -1) {
        var header = imageBase64.slice(0, commaIdx);
        var match = header.match(/data:([^;]+);base64/);
        if (match && match[1]) {
          mimeType = match[1];
        }
        imageBase64 = imageBase64.slice(commaIdx + 1);
      }

      var bytes = Utilities.base64Decode(imageBase64);
      if (bytes.length > 500 * 1024) {
        return jsonResponse({ ok: false, error: 'Ukuran file terlalu besar (>500 KB).' });
      }

      var ext = mimeType === 'image/png' ? 'png' : 'webp';
      var filename = String(body.filename || ('test-sticker-' + Date.now() + '.' + ext));
      var blob = Utilities.newBlob(bytes, mimeType, filename);

      var folder = findStickerFolder() || DriveApp.createFolder(STICKER_FOLDER_NAME);
      var file = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

      var fileId = file.getId();
      return jsonResponse({
        ok: true,
        data: {
          fileId: fileId,
          bytes: bytes.length,
          thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w512',
          lh3Url: 'https://lh3.googleusercontent.com/d/' + fileId + '=w512'
        }
      });
    }

    return jsonResponse({ ok: false, error: 'Aksi POST tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}
