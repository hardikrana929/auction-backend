/**
 * Shared Excel helpers for the import and export features (players, teams).
 */
const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// An .xlsx file is a ZIP container: it always starts with "PK".
const looksLikeXlsx = (buffer) =>
  Buffer.isBuffer(buffer) &&
  buffer.length > 4 &&
  buffer[0] === 0x50 &&
  buffer[1] === 0x4b;

// ExcelJS returns rich objects for hyperlinks, formulas and rich text.
const cellToValue = (value) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if (Array.isArray(value.richText))
      return value.richText.map((part) => part.text).join("");
    if (value.result !== undefined) return cellToValue(value.result);
    if (value.text !== undefined) return cellToValue(value.text);
    if (value.hyperlink) return value.hyperlink;
    return "";
  }
  return value;
};

/** Sheet -> array of rows (first row = headers), bounded so a huge file cannot hang the server. */
const sheetToRows = (worksheet, { maxColumns = 40, maxRows = 1000 } = {}) => {
  const columnCount = Math.min(worksheet.columnCount || 0, maxColumns);
  const rowCount = Math.min(worksheet.rowCount || 0, maxRows);
  const rows = [];
  for (let rowNumber = 1; rowNumber <= rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    rows.push(
      Array.from({ length: columnCount }, (_, index) =>
        cellToValue(row.getCell(index + 1).value),
      ),
    );
  }
  return rows;
};

/**
 * Text that starts with = + - @ is treated as a FORMULA by Excel. Names, bios or
 * custom answers typed by visitors could therefore run something on the
 * organiser's computer when the exported file is opened. A leading apostrophe
 * makes Excel show it as plain text. Numbers are left alone.
 */
const safeCell = (value) => {
  if (typeof value !== "string") return value ?? "";
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
};

/** Styles the first row and freezes it. */
const styleHeader = (worksheet, { requiredCount = 0, columns = null } = {}) => {
  const header = worksheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.alignment = { vertical: "middle" };
  const count = columns || worksheet.columnCount;
  for (let i = 1; i <= count; i += 1) {
    header.getCell(i).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: i <= requiredCount ? "FFB91C1C" : "FF475569" },
    };
  }
  worksheet.views = [{ state: "frozen", ySplit: 1 }];
};

const sendWorkbook = async (res, workbook, filename) => {
  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader("Content-Type", XLSX_CONTENT_TYPE);
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.status(200).send(Buffer.from(buffer));
};

/** "Shree Ram Cup 2026" -> "Shree-Ram-Cup-2026" (safe inside a file name) */
const fileSafe = (text, fallback = "auction") =>
  String(text || "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || fallback;

module.exports = {
  XLSX_CONTENT_TYPE,
  looksLikeXlsx,
  cellToValue,
  sheetToRows,
  safeCell,
  styleHeader,
  sendWorkbook,
  fileSafe,
};
