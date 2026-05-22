const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');

const DEFAULT_SOURCE = 'C:/Users/KIRTNGUYEN/Downloads/Danh sách cấp xã ___22_05_2026_FINAL.xls';
const sourceFile = process.argv[2] || DEFAULT_SOURCE;
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');

function cleanText(value) {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function requireCell(row, index, rowNumber, label) {
  const value = cleanText(row[index]);
  if (!value) {
    throw new Error(`Dong ${rowNumber}: thieu ${label}`);
  }
  return value;
}

function readRows(file) {
  if (!fs.existsSync(file)) {
    throw new Error(`Khong tim thay file Excel: ${file}`);
  }

  const workbook = XLSX.readFile(file, { cellDates: false });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) {
    throw new Error('Workbook khong co sheet nao.');
  }

  return XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
}

function buildDatabase(rows) {
  const header = rows[0].map(cleanText);
  const expected = ['Mã', 'Tên', 'Cấp', 'Nghị định thành lập', 'Ghi chú', 'Mã TP', 'Tỉnh / Thành Phố'];
  for (let i = 0; i < expected.length; i += 1) {
    if (header[i] !== expected[i]) {
      throw new Error(`Cot ${i + 1} khong dung. Mong doi "${expected[i]}", nhan "${header[i]}".`);
    }
  }

  const wards = [];
  const provincesByCode = new Map();
  const seenWardCodes = new Set();

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row.some((cell) => cleanText(cell))) {
      continue;
    }

    const rowNumber = i + 1;
    const code = requireCell(row, 0, rowNumber, 'ma don vi');
    const name = requireCell(row, 1, rowNumber, 'ten don vi');
    const level = requireCell(row, 2, rowNumber, 'cap don vi');
    const decree = cleanText(row[3]);
    const note = cleanText(row[4]);
    const provinceCode = requireCell(row, 5, rowNumber, 'ma tinh/thanh pho');
    const provinceName = requireCell(row, 6, rowNumber, 'ten tinh/thanh pho');

    if (seenWardCodes.has(code)) {
      throw new Error(`Ma don vi bi trung: ${code}`);
    }
    seenWardCodes.add(code);

    wards.push({
      code,
      name,
      level,
      decree,
      note,
      provinceCode,
      provinceName,
    });

    if (!provincesByCode.has(provinceCode)) {
      provincesByCode.set(provinceCode, {
        code: provinceCode,
        name: provinceName,
        wardCount: 0,
      });
    }
    provincesByCode.get(provinceCode).wardCount += 1;
  }

  const provinces = [...provincesByCode.values()].sort((a, b) => a.code.localeCompare(b.code));
  const levels = [...new Set(wards.map((ward) => ward.level))].sort((a, b) => a.localeCompare(b, 'vi'));

  return {
    metadata: {
      title: 'Danh sach don vi hanh chinh cap xa Viet Nam',
      sourceFile: path.basename(sourceFile),
      sourceLastModified: fs.statSync(sourceFile).mtime.toISOString(),
      generatedAt: new Date().toISOString(),
      wardCount: wards.length,
      provinceCount: provinces.length,
      levels,
    },
    provinces,
    wards,
  };
}

function writeJson(fileName, data) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, fileName), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

const rows = readRows(sourceFile);
const database = buildDatabase(rows);

writeJson('dvhc-vn-2026.json', database);
writeJson('provinces.json', database.provinces);
writeJson('wards.json', database.wards);

console.log(`Imported ${database.metadata.wardCount} wards in ${database.metadata.provinceCount} provinces.`);
console.log(`Output: ${path.relative(rootDir, path.join(dataDir, 'dvhc-vn-2026.json'))}`);
