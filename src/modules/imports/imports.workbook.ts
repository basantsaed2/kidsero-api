/** The Excel side of the import: builds the template and reads a filled one. */
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { BadRequestError } from "../../core/errors/app-error";
import { ImportColumn } from "./imports.columns";
import { ImportOption } from "./imports.options";
import { MAX_IMPORT_ROWS } from "./imports.schema";

const DATA_SHEET = "Data";
const LISTS_SHEET = "Lists";
const LAST_ROW = MAX_IMPORT_ROWS + 1;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 30 * 1024 * 1024;

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type ColumnOptions = ReadonlyMap<string, readonly ImportOption[]>;

const REQUIRED = "FF1F4E78";
const OPTIONAL = "FF7F8C9A";

function styleHeader(cell: ExcelJS.Cell, argb: string) {
  cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
  cell.alignment = { vertical: "middle", horizontal: "center" };
}

const FORMATS: Record<ImportColumn["type"], [string, string]> = {
  text: ["Text", "نص"],
  number: ["Number", "رقم"],
  integer: ["Whole number", "رقم صحيح"],
  date: ["Date YYYY-MM-DD", "تاريخ YYYY-MM-DD"],
  boolean: ["Choose true or false", "اختر true أو false"],
  choice: ["Choose from the list", "اختر من القائمة"],
  select: ["Choose from the list", "اختر من القائمة"],
};

/** Text keeps "+20…" and leading zeros; dates always look like the API format. */
const NUMBER_FORMATS: Partial<Record<ImportColumn["type"], string>> = { text: "@", date: "yyyy-mm-dd", integer: "0" };

type Validation = Omit<ExcelJS.DataValidation, "formulae"> & { formulae: unknown[] };

/** Excel's own check of one column, or null when there is nothing to check. */
function cellRule(c: ImportColumn, listFormula: string | undefined): Validation | null {
  const range = (type: "whole" | "decimal"): Validation =>
    c.max === undefined
      ? { type, operator: "greaterThanOrEqual", formulae: [c.min ?? 0] }
      : { type, operator: "between", formulae: [c.min ?? 0, c.max] };
  switch (c.type) {
    case "text":
      return null;
    case "number":
      return range("decimal");
    case "integer":
      return range("whole");
    case "date":
      return { type: "date", operator: "greaterThanOrEqual", formulae: [new Date(Date.UTC(2000, 0, 1))] };
    case "boolean":
      return { type: "list", formulae: ['"true,false"'] };
    case "choice":
      return { type: "list", formulae: [`"${c.choices!.join(",")}"`] };
    case "select":
      return listFormula ? { type: "list", formulae: [listFormula] } : null;
  }
}

/** Writes the list columns and returns the list formula of every select column. */
function writeLists(
  sheet: ExcelJS.Worksheet,
  data: ExcelJS.Worksheet,
  columns: readonly ImportColumn[],
  options: ColumnOptions
): Map<string, string> {
  const formulas = new Map<string, string>();
  let next = 1;
  /** One list column; returns the reference of its cells. */
  const write = (header: string, values: string[]) => {
    const column = sheet.getColumn(next++);
    column.values = [header, ...values];
    const at = `$${column.letter}$`;
    return { header: `${LISTS_SHEET}!${at}1`, cells: `${LISTS_SHEET}!${at}2:${at}${values.length + 1}` };
  };

  for (const c of columns) {
    const list = options.get(c.key);
    if (!list || list.length === 0) continue;
    if (!c.dependsOn) {
      formulas.set(c.key, write(c.key, list.map((o) => o.label)).cells);
      continue;
    }
    // Grouped by parent: the rows of the chosen parent are one block of the list.
    const parents = new Map((options.get(c.dependsOn) ?? []).map((p) => [p.id, p.label]));
    const rows = list
      .map((o) => ({ label: o.label, parent: parents.get(o.parentId ?? "") ?? "" }))
      .sort((a, b) => (a.parent < b.parent ? -1 : a.parent > b.parent ? 1 : 0));
    const labels = write(c.key, rows.map((r) => r.label));
    const parentCells = write(c.dependsOn, rows.map((r) => r.parent)).cells;
    const chosen = `$${data.getColumn(columns.findIndex((x) => x.key === c.dependsOn) + 1).letter}2`;
    formulas.set(
      c.key,
      `OFFSET(${labels.header},MATCH(${chosen},${parentCells},0),0,COUNTIF(${parentCells},${chosen}),1)`
    );
  }
  return formulas;
}

function writeInstructions(sheet: ExcelJS.Worksheet, columns: readonly ImportColumn[], options: ColumnOptions) {
  const notes = [
    [`Fill the "${DATA_SHEET}" sheet: one record per row, starting at row 2.`, `املأ ورقة "${DATA_SHEET}": كل سجل في صف، بدءًا من الصف الثاني.`],
    ["Do not rename the headers of row 1.", "لا تغيّر أسماء الأعمدة في الصف الأول."],
    [`At most ${MAX_IMPORT_ROWS} rows in one file.`, `الحد الأقصى ${MAX_IMPORT_ROWS} صف في الملف الواحد.`],
    ["Dark headers are required, grey headers are optional.", "الأعمدة الداكنة إجبارية، والرمادية اختيارية."],
    ["Images are not imported; add them later by editing the record.", "الصور لا تُستورد؛ أضفها لاحقًا بتعديل السجل."],
  ];
  for (const [en, ar] of notes) sheet.addRow([en, null, null, null, ar]);
  sheet.addRow([]);

  sheet
    .addRow(["Column", "Name", "الاسم", "Required / إجباري", "Format", "الصيغة", "Example / مثال"])
    .eachCell((cell) => styleHeader(cell, REQUIRED));
  for (const c of columns) {
    const list = options.get(c.key);
    const empty = c.type === "select" && (!list || list.length === 0);
    const sentence = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(". ");
    sheet.addRow([
      c.key,
      c.label,
      c.labelAr,
      c.required ? "Yes / نعم" : "No / لا",
      sentence(FORMATS[c.type][0], c.hint, empty ? "The list is empty: create a record first, then download the template again" : undefined),
      sentence(FORMATS[c.type][1], c.hintAr, empty ? "القائمة فارغة: أنشئ سجلًا أولًا ثم نزّل النموذج من جديد" : undefined),
      list?.[0]?.label ?? c.example,
    ]);
  }
  [22, 28, 28, 20, 48, 48, 32].forEach((width, i) => (sheet.getColumn(i + 1).width = width));
}

export async function buildTemplate(columns: readonly ImportColumn[], options: ColumnOptions): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Kidsero";
  // The data sheet stays first: readers that take the first sheet get the rows.
  const data = workbook.addWorksheet(DATA_SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
  writeInstructions(workbook.addWorksheet("Instructions"), columns, options);
  const formulas = writeLists(workbook.addWorksheet(LISTS_SHEET, { state: "hidden" }), data, columns, options);

  // Not in the published types: a validation can cover a whole range.
  const { dataValidations } = data as unknown as { dataValidations: { add(range: string, rule: Validation): void } };
  columns.forEach((c, i) => {
    const column = data.getColumn(i + 1);
    const longest = Math.max(0, ...(options.get(c.key) ?? []).map((o) => o.label.length));
    column.width = Math.min(45, Math.max(18, c.key.length + 4, longest + 4));
    const numFmt = NUMBER_FORMATS[c.type];
    if (numFmt) column.numFmt = numFmt;

    const header = data.getCell(1, i + 1);
    header.value = c.key;
    styleHeader(header, c.required ? REQUIRED : OPTIONAL);

    const rule = cellRule(c, formulas.get(c.key));
    if (!rule) return;
    const [format, formatAr] = FORMATS[c.type];
    dataValidations.add(`${column.letter}2:${column.letter}${LAST_ROW}`, {
      ...rule,
      allowBlank: true,
      showInputMessage: true,
      promptTitle: c.label,
      prompt: c.hint ? `${format}. ${c.hint}` : format,
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: c.label,
      error: `${format} / ${formatAr}`,
    });
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// ── Reading ────────────────────────────────────────────────────────────────

const invalidFile = (message: string) => new BadRequestError("Validation failed", [{ field: "file", message }]);

/** Stops at a file that unpacks to far more than 500 rows can need (zip bomb). */
async function assertUnpackedSize(buffer: Buffer): Promise<void> {
  const zip = await JSZip.loadAsync(buffer);
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    await new Promise<void>((resolve, reject) => {
      const stream = entry.nodeStream();
      stream.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_UNPACKED_BYTES) {
          stream.pause();
          reject(new Error("The workbook is too large"));
        }
      });
      stream.on("end", resolve);
      stream.on("error", reject);
    });
  }
}

/** The text, number, boolean or date of a cell; null for an error or an empty formula. */
function plainValue(value: ExcelJS.CellValue | undefined): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || value instanceof Date) return value;
  if ("richText" in value) return value.richText.map((r) => r.text).join("");
  if ("hyperlink" in value) return plainValue(value.text as ExcelJS.CellValue);
  if ("result" in value) return plainValue(value.result as ExcelJS.CellValue);
  return null;
}

const isBlank = (v: unknown) => v === null || (typeof v === "string" && v.trim() === "");

export interface SheetRow {
  /** The row number shown in Excel. */
  excelRow: number;
  values: Record<string, unknown>;
}

async function openWorkbook(base64: string): Promise<ExcelJS.Workbook> {
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length > MAX_FILE_BYTES) throw invalidFile("The file is larger than 2 MB");
  const workbook = new ExcelJS.Workbook();
  try {
    await assertUnpackedSize(buffer);
    // The library expands these nodes cell by cell, and the import does not need them.
    const ignoreNodes = ["dataValidations", "conditionalFormatting", "mergeCells", "hyperlinks", "drawing"];
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer, { ignoreNodes } as Partial<ExcelJS.XlsxReadOptions>);
  } catch {
    throw invalidFile("The file is not a valid Excel .xlsx file");
  }
  return workbook;
}

/** Rows of an uploaded sheet. A wrong file or wrong headers → 400; cell values are checked per row later. */
export async function readRows(base64: string, columns: readonly ImportColumn[]): Promise<SheetRow[]> {
  const workbook = await openWorkbook(base64);
  const sheet = workbook.getWorksheet(DATA_SHEET) ?? workbook.worksheets[0];
  if (!sheet) throw invalidFile("The file has no sheets");

  const headers = new Map<number, string>();
  sheet.getRow(1).eachCell((cell, index) => {
    const header = plainValue(cell.value);
    if (!isBlank(header)) headers.set(index, String(header).trim());
  });
  const names = [...headers.values()];
  const known = new Set(columns.map((c) => c.key));
  const errors = [
    ...columns.filter((c) => c.required && !names.includes(c.key)).map((c) => ({ field: c.key, message: "Column is missing" })),
    ...names.filter((n) => !known.has(n)).map((field) => ({ field, message: "Unknown column" })),
    ...names.filter((n, i) => known.has(n) && names.indexOf(n) !== i).map((field) => ({ field, message: "Duplicate column" })),
  ];
  if (errors.length > 0) throw new BadRequestError("The columns do not match the template", errors);

  const rows: SheetRow[] = [];
  sheet.eachRow((row, excelRow) => {
    if (excelRow === 1) return;
    const values: Record<string, unknown> = {};
    for (const [index, key] of headers) {
      const value = plainValue(row.getCell(index).value);
      if (!isBlank(value)) values[key] = value;
    }
    if (Object.keys(values).length > 0) rows.push({ excelRow, values });
  });
  if (rows.length === 0) throw invalidFile("The sheet has no rows to import");
  if (rows.length > MAX_IMPORT_ROWS) throw invalidFile(`At most ${MAX_IMPORT_ROWS} rows`);
  return rows;
}
