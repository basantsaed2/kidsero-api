import { ValidationErrorItem } from "../../core/errors/app-error";
import { ImportColumn } from "./imports.columns";
import { buildOptions, ImportOption, importOptionsRepository, resolveOption } from "./imports.options";

const MS_PER_DAY = 86_400_000;
/** Day 0 of Excel's calendar. */
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const MAX_EXCEL_DAY = 2_958_465;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * One cell in the type its column needs. Spreadsheets and their JSON exports
 * change types (a date becomes a day number, a phone a number); a value that
 * cannot be read is returned unchanged and fails the row's schema.
 */
export function convertCell(column: ImportColumn, value: unknown): unknown {
  const text = typeof value === "string" ? value.trim() : null;
  switch (column.type) {
    case "text":
    case "select":
      return typeof value === "number" || typeof value === "boolean" ? String(value) : value;
    case "number":
    case "integer":
      return text && Number.isFinite(Number(text)) ? Number(text) : value;
    case "date":
      if (value instanceof Date) return Number.isNaN(value.getTime()) ? value : isoDay(value.getTime());
      if (typeof value === "number" && value >= 1 && value <= MAX_EXCEL_DAY) {
        return isoDay(EXCEL_EPOCH + Math.floor(value) * MS_PER_DAY);
      }
      return text ?? value;
    case "boolean":
      return text && /^(true|false)$/i.test(text) ? text.toLowerCase() === "true" : value;
    case "choice":
      return column.choices!.find((c) => c.toLowerCase() === text?.toLowerCase()) ?? value;
  }
}

/** The options of the select columns: all of them for a template, the used ones for an import. */
export async function loadOptions(
  columns: readonly ImportColumn[],
  organizationId: string | null,
  wanted: (column: ImportColumn) => boolean = () => true
): Promise<Map<string, ImportOption[]>> {
  const selects = columns.filter((c) => c.type === "select" && wanted(c));
  const lists = await Promise.all(selects.map((c) => importOptionsRepository.find(c.source!, organizationId)));
  return new Map(selects.map((c, i) => [c.key, buildOptions(lists[i]!)]));
}

/**
 * Converts one row and replaces the names of select columns by ids. A name that
 * is not in the list is kept: the create service answers with its own message.
 */
export function convertRow(
  columns: readonly ImportColumn[],
  options: ReadonlyMap<string, readonly ImportOption[]>,
  input: Record<string, unknown>
): { row: Record<string, unknown>; errors: ValidationErrorItem[] } {
  const row = { ...input };
  const errors: ValidationErrorItem[] = [];
  for (const c of columns) {
    if (!(c.key in row)) continue;
    const value = convertCell(c, row[c.key]);
    row[c.key] = value;
    if (c.type !== "select" || typeof value !== "string") continue;
    const parent = c.dependsOn ? row[c.dependsOn] : undefined;
    const found = resolveOption(options.get(c.key) ?? [], value, typeof parent === "string" ? parent : undefined);
    if (found === "ambiguous") {
      errors.push({ field: c.key, message: "More than one record has this name; choose it from the list in the template" });
    } else if (found) {
      row[c.key] = found.id;
    }
  }
  return { row, errors };
}
