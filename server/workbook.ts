// Real .xlsx inventory workbook — not a CSV wearing an Excel costume.
// Used by GET /api/cars/export so the admin gets an actual spreadsheet
// (formatted header row, typed numeric columns, auto-filter, frozen header)
// that ties every website car row to its originating WhatsApp AI draft.

import ExcelJS from 'exceljs';

export interface CatalogueExportRow {
  productId: string;
  draftId: string;
  draftState: string;
  title: string;
  brand: string;
  model: string;
  variant: string;
  year: number | string;
  price: number | string;
  odometerKm: number | string;
  fuelType: string;
  transmission: string;
  bodyType: string;
  ownerCount: string;
  color: string;
  location: string;
  rto: string;
  status: string;
  imageCount: number;
  features: string;
  createdAt: string;
}

const COLUMNS: Array<{ header: string; key: keyof CatalogueExportRow; width: number; numeric?: boolean }> = [
  { header: 'Product ID', key: 'productId', width: 22 },
  { header: 'Draft ID', key: 'draftId', width: 22 },
  { header: 'Draft State', key: 'draftState', width: 16 },
  { header: 'Title', key: 'title', width: 32 },
  { header: 'Brand', key: 'brand', width: 16 },
  { header: 'Model', key: 'model', width: 18 },
  { header: 'Variant', key: 'variant', width: 20 },
  { header: 'Year', key: 'year', width: 8, numeric: true },
  { header: 'Price (Rs)', key: 'price', width: 14, numeric: true },
  { header: 'Odometer (km)', key: 'odometerKm', width: 14, numeric: true },
  { header: 'Fuel', key: 'fuelType', width: 12 },
  { header: 'Transmission', key: 'transmission', width: 14 },
  { header: 'Body Type', key: 'bodyType', width: 12 },
  { header: 'Owner Count', key: 'ownerCount', width: 14 },
  { header: 'Colour', key: 'color', width: 12 },
  { header: 'Location', key: 'location', width: 16 },
  { header: 'RTO', key: 'rto', width: 12 },
  { header: 'Status', key: 'status', width: 12 },
  { header: 'Image Count', key: 'imageCount', width: 12, numeric: true },
  { header: 'Features', key: 'features', width: 40 },
  { header: 'Created At', key: 'createdAt', width: 22 },
];

export async function buildCatalogueWorkbook(rows: CatalogueExportRow[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KM Car Deals';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Inventory', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.alignment = { vertical: 'middle' };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D1D1F' } };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFB08D4A' } } };
  });
  header.height = 22;

  for (const row of rows) {
    const added = sheet.addRow(row);
    for (const col of COLUMNS) {
      if (col.numeric) {
        const cell = added.getCell(col.key as string);
        cell.numFmt = col.key === 'price' ? '#,##0' : '#,##0';
      }
    }
  }

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: COLUMNS.length },
  };

  // Zebra-stripe for readability on a long inventory list.
  for (let i = 2; i <= sheet.rowCount; i++) {
    if (i % 2 === 0) {
      sheet.getRow(i).eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F5F7' } };
      });
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
