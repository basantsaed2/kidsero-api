import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { AppError } from "../../../src/core/errors/app-error";
import { convertCell } from "../../../src/modules/imports/imports.cells";
import { ImportColumn, importColumns, ImportResource, OptionSource } from "../../../src/modules/imports/imports.columns";
import { buildOptions, importOptionsRepository, OptionRow, resolveOption } from "../../../src/modules/imports/imports.options";
import { importBodySchema, importRowSchemas } from "../../../src/modules/imports/imports.schema";
import { importsService } from "../../../src/modules/imports/imports.service";
import { organizationsService } from "../../../src/modules/organizations/organizations.service";
import { studentsService } from "../../../src/modules/students/students.service";

const egypt = { id: "eg", name: "Egypt", nameAr: "مصر" };
const libya = { id: "ly", name: "Libya", nameAr: "ليبيا" };
const LISTS: Record<OptionSource, OptionRow[]> = {
  countries: [egypt, libya],
  cities: [
    { id: "c1", name: "Cairo", nameAr: "القاهرة", parent: egypt },
    { id: "c2", name: "Nasr", nameAr: "نصر", parent: egypt },
    { id: "c3", name: "Nasr", nameAr: "نصر", parent: libya },
  ],
  orgTypes: [{ id: "ot1", name: "School", nameAr: "مدرسة" }],
  plans: [{ id: "pl1", name: "Basic", nameAr: "أساسية" }],
  zones: [{ id: "z1", name: "East", nameAr: "شرق" }],
  roles: [],
  vehicleTypes: [{ id: "vt1", name: "Bus", nameAr: "باص" }],
};

const FILE = { fileName: "x.xlsx", mimeType: "application/octet-stream" };

async function open(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return workbook;
}

/** Fills a template like a user: cells are addressed by header, from row 2. */
async function fill(resource: ImportResource, rows: Array<Record<string, ExcelJS.CellValue>>, edit?: (s: ExcelJS.Worksheet) => void) {
  const workbook = await open(await importsService.template(resource, "oA"));
  const sheet = workbook.getWorksheet("Data")!;
  const headers = (sheet.getRow(1).values as string[]).slice(1);
  rows.forEach((row, i) => {
    for (const [key, value] of Object.entries(row)) sheet.getCell(i + 2, headers.indexOf(key) + 1).value = value;
  });
  edit?.(sheet);
  return { file: { ...FILE, base64: Buffer.from(await workbook.xlsx.writeBuffer()).toString("base64") } };
}

const failsWith = (field: string, message: RegExp) => (err: unknown) =>
  err instanceof AppError && err.statusCode === 400 && err.errors.some((e) => e.field === field && message.test(e.message));

describe("Import template and Excel upload", () => {
  const originals = { find: importOptionsRepository.find, students: studentsService.create, orgs: organizationsService.create };
  let created: Array<Record<string, unknown>>;
  let asked: Array<[OptionSource, string | null]>;

  beforeEach(() => {
    created = [];
    asked = [];
    importOptionsRepository.find = async (source, organizationId) => {
      asked.push([source, organizationId]);
      return LISTS[source];
    };
    const save = async (input: Record<string, unknown>) => void created.push(input);
    studentsService.create = (async (_o: string, r: Record<string, unknown>) => save(r)) as unknown as typeof studentsService.create;
    organizationsService.create = save as unknown as typeof organizationsService.create;
  });
  afterEach(() => {
    importOptionsRepository.find = originals.find;
    studentsService.create = originals.students;
    organizationsService.create = originals.orgs;
  });

  it("every sheet has exactly the columns of its row schema, with the same required flags", () => {
    for (const [resource, schema] of Object.entries(importRowSchemas)) {
      const shape = schema.shape as Record<string, { safeParse(v: unknown): { success: boolean } }>;
      assert.deepEqual(
        Object.fromEntries(importColumns[resource as ImportResource].map((c) => [c.key, c.required])),
        Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, !s.safeParse(undefined).success])),
        resource
      );
    }
  });

  it("template: the data sheet is first, its headers are the API keys, the lists are hidden", async () => {
    const workbook = await open(await importsService.template("students", "oA"));
    assert.deepEqual(workbook.worksheets.map((s) => [s.name, s.state]), [["Data", "visible"], ["Instructions", "visible"], ["Lists", "hidden"]]);
    const data = workbook.getWorksheet("Data")!;
    assert.deepEqual((data.getRow(1).values as string[]).slice(1), ["name", "grade", "classroom", "zoneId", "parentNum"]);
    assert.equal(data.rowCount, 1);
    assert.deepEqual(asked, [["zones", "oA"]]);
    assert.equal(workbook.getWorksheet("Lists")!.getCell("A2").value, "East - شرق");
    for (const cell of ["D2", "D501"]) {
      assert.deepEqual(data.getCell(cell).dataValidation?.formulae, ["Lists!$A$2:$A$2"], cell);
    }
    assert.equal(data.getCell("E2").numFmt, "@");
  });

  it("template: the city list depends on the chosen country; an empty list is explained and has no dropdown", async () => {
    const orgs = (await open(await importsService.template("organizations", null))).getWorksheet("Data")!;
    const headers = (orgs.getRow(1).values as string[]).slice(1);
    assert.ok(headers.indexOf("countryId") < headers.indexOf("cityId"));
    assert.match(String(orgs.getCell(2, headers.indexOf("cityId") + 1).dataValidation?.formulae[0]), /^OFFSET\(Lists!\$B\$1,MATCH\(\$H2,Lists!\$C\$2:\$C\$4,0\)/);

    const admins = await open(await importsService.template("admins", "oA"));
    assert.equal(admins.getWorksheet("Data")!.getCell("D2").dataValidation, undefined);
    assert.ok(JSON.stringify(admins.getWorksheet("Instructions")!.getSheetValues()).includes("The list is empty"));
  });

  it("every resource has a template", async () => {
    for (const resource of Object.keys(importColumns) as ImportResource[]) {
      assert.ok((await importsService.template(resource, "oA")).length > 1000, resource);
    }
  });

  it("a filled template is imported: names become ids, cells get the API types", async () => {
    const out = await importsService.import(
      "organizations",
      null,
      await fill("organizations", [
        {
          name: "Future", nameAr: "المستقبل", email: { text: "a@b.com", hyperlink: "mailto:a@b.com" } as ExcelJS.CellHyperlinkValue, phone: 201000000000,
          address: "a", addressAr: "a", password: 123456, countryId: "Libya - ليبيا", cityId: "Nasr - نصر (Libya)", orgTypeId: "School - مدرسة",
          planId: "basic", orgCollectCash: true, status: "active", cuttingDate: new Date(Date.UTC(2027, 0, 31)), dueDuration: 10,
        },
      ])
    );
    assert.deepEqual(out, { created: 1, failed: [] });
    assert.deepEqual(created[0], {
      name: "Future", nameAr: "المستقبل", email: "a@b.com", phone: "201000000000", address: "a", addressAr: "a", password: "123456",
      countryId: "ly", cityId: "c3", orgTypeId: "ot1", planId: "pl1", orgCollectCash: true, status: "active", cuttingDate: "2027-01-31", dueDuration: 10,
    });
  });

  it("blank rows are skipped and a failed row reports its Excel row number", async () => {
    const student = { name: "Ahmed", grade: "3", classroom: "A", zoneId: "شرق", parentNum: "+2012" };
    const out = await importsService.import("students", "oA", await fill("students", [student, {}, { ...student, name: " " }, student]));
    assert.equal(out.created, 2);
    assert.deepEqual(out.failed, [{ row: 2, excelRow: 4, errors: [{ field: "name", message: "name is required" }] }]);
    assert.equal(created[0]!.zoneId, "z1");
  });

  it("JSON rows accept the same names; only the lists that are used are loaded", async () => {
    const student = { name: "Ahmed", grade: 3, classroom: "A", zoneId: "East", parentNum: "+2012" };
    assert.deepEqual(await importsService.import("students", "oA", { rows: [student] }), { created: 1, failed: [] });
    assert.equal(created[0]!.grade, "3");
    asked = [];
    await importsService.import("students", "oA", { rows: [{}] });
    assert.deepEqual(asked, []);
  });

  it("wrong headers, an empty sheet, too many rows and a file that is not Excel → 400", async () => {
    const run = async (body: { file: typeof FILE & { base64: string } }) => importsService.import("students", "oA", body);
    const one = { name: "A" };
    await assert.rejects(run(await fill("students", [one], (s) => (s.getCell("A1").value = "Full name"))), (err) => failsWith("name", /missing/)(err) && failsWith("Full name", /Unknown/)(err));
    await assert.rejects(run(await fill("students", [one], (s) => (s.getCell("F1").value = "name"))), failsWith("name", /Duplicate/));
    await assert.rejects(run(await fill("students", [])), failsWith("file", /no rows/));
    await assert.rejects(run(await fill("students", Array(501).fill(one))), failsWith("file", /At most 500/));
    for (const text of ["not excel", "PK\u0003\u0004 broken"]) {
      await assert.rejects(run({ file: { ...FILE, base64: Buffer.from(text).toString("base64") } }), failsWith("file", /not a valid Excel/));
    }
    await assert.rejects(run({ file: { ...FILE, base64: Buffer.alloc(2 * 1024 * 1024 + 1).toString("base64") } }), failsWith("file", /larger than 2 MB/));
    assert.equal(created.length, 0);
  });

  it("a small file that unpacks to a huge one is refused", async () => {
    const zip = new JSZip();
    zip.file("xl/workbook.xml", Buffer.alloc(40 * 1024 * 1024));
    const base64 = (await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })).toString("base64");
    await assert.rejects(importsService.import("students", "oA", { file: { ...FILE, base64 } }), failsWith("file", /not a valid Excel/));
  });

  it("body: rows or file, not both and not neither", () => {
    const file = { ...FILE, base64: "AAAA" };
    assert.equal(importBodySchema.safeParse({ file }).success, true);
    assert.equal(importBodySchema.safeParse({ file, rows: [{}] }).success, false);
    assert.equal(importBodySchema.safeParse({}).success, false);
  });

  it("options: labels are unique; a name used twice needs its parent or the list label", () => {
    const cities = buildOptions(LISTS.cities);
    assert.deepEqual(cities.map((o) => o.label), ["Cairo - القاهرة", "Nasr - نصر (Egypt)", "Nasr - نصر (Libya)"]);
    assert.deepEqual(resolveOption(cities, " cairo "), { id: "c1" });
    assert.deepEqual(resolveOption(cities, "c2"), { id: "c2" });
    assert.equal(resolveOption(cities, "nasr"), "ambiguous");
    assert.deepEqual(resolveOption(cities, "nasr", "ly"), { id: "c3" });
    assert.equal(resolveOption(cities, "Giza"), null);
    const same = buildOptions([{ id: "aaaaaaaa-1", name: "X", nameAr: null }, { id: "bbbbbbbb-1", name: "x", nameAr: null }]);
    assert.deepEqual(same.map((o) => o.label), ["X [aaaaaaaa]", "x [bbbbbbbb]"]);
  });

  it("cells: Excel day numbers, text numbers and TRUE/FALSE are converted; anything else is left to the schema", () => {
    const cell = (type: ImportColumn["type"], value: unknown) =>
      convertCell({ key: "k", type, label: "", labelAr: "", required: true, example: "", choices: ["active", "inActive"] }, value);
    assert.equal(cell("date", 46783), "2028-01-31");
    assert.equal(cell("date", " 2028-01-31 "), "2028-01-31");
    assert.equal(cell("date", "31/01/2028"), "31/01/2028");
    assert.equal(cell("number", "30.5"), 30.5);
    assert.equal(cell("integer", "twenty"), "twenty");
    assert.equal(cell("boolean", "FALSE"), false);
    assert.equal(cell("boolean", "yes"), "yes");
    assert.equal(cell("choice", "INACTIVE"), "inActive");
  });
});
