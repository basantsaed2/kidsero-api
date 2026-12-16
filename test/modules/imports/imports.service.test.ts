import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { ConflictError } from "../../../src/core/errors/app-error";
import { driversService } from "../../../src/modules/drivers/drivers.service";
import { importBodySchema, importRowSchemas } from "../../../src/modules/imports/imports.schema";
import { importOptionsRepository } from "../../../src/modules/imports/imports.options";
import { importRows } from "../../../src/modules/imports/imports.service";
import { studentsService } from "../../../src/modules/students/students.service";
import { vehiclesRepository } from "../../../src/modules/vehicles/vehicles.repository";

/** Contract v1.6 §15. */
describe("Import rows (contract v1.6 §15)", () => {
  const findOptions = importOptionsRepository.find;
  const originals = { students: { ...studentsService }, drivers: { ...driversService }, vehicles: { ...vehiclesRepository } };
  let created: Array<Record<string, unknown>>;
  const row = (name: string, over: Record<string, unknown> = {}) => ({ name, grade: "3", classroom: "A", zoneId: "z1", parentNum: "+2012", ...over });

  beforeEach(() => {
    created = [];
    importOptionsRepository.find = async () => [];
    studentsService.create = (async (orgId: string, input: Record<string, unknown>) => {
      if (input.name === "dup") throw new ConflictError("Phone already exists", [{ field: "phone", message: "Phone already exists" }]);
      if (input.name === "conflict") throw new ConflictError("Already there");
      if (input.name === "p2002") throw new Prisma.PrismaClientKnownRequestError("x", { code: "P2002", clientVersion: "7" });
      if (input.name === "boom") throw new Error("secret db text");
      created.push({ orgId, ...input });
    }) as unknown as typeof studentsService.create;
  });
  afterEach(() => {
    importOptionsRepository.find = findOptions;
    Object.assign(studentsService, originals.students);
    Object.assign(driversService, originals.drivers);
    Object.assign(vehiclesRepository, originals.vehicles);
  });

  it("body: rows must be an array of 1 to 500", () => {
    for (const body of [{}, { rows: [] }, { rows: "x" }, { rows: Array(501).fill({}) }]) {
      assert.equal(importBodySchema.safeParse(body).success, false);
    }
    assert.ok(importBodySchema.safeParse({ rows: Array(500).fill({}) }).success);
  });

  it("valid rows are saved, failed rows are reported by 1-based position and never stop the next ones", async () => {
    const noName: Record<string, unknown> = row("x");
    delete noName.name;
    const out = await importRows("students", "oA", [
      row("ok 1"),
      noName,
      row("dup"),
      row("conflict"),
      row("p2002"),
      row("boom"),
      "text",
      row("ok 2"),
    ]);
    assert.equal(out.created, 2);
    assert.deepEqual(created.map((c) => [c.orgId, c.name]), [["oA", "ok 1"], ["oA", "ok 2"]]);
    assert.deepEqual(out.failed.map((f) => f.row), [2, 3, 4, 5, 6, 7]);
    assert.deepEqual(out.failed[0]!.errors, [{ field: "name", message: "name is required" }]);
    assert.deepEqual(out.failed[1]!.errors, [{ field: "phone", message: "Phone already exists" }]);
    assert.deepEqual(out.failed[2]!.errors, [{ field: "row", message: "Already there" }]);
    assert.ok(!JSON.stringify(out).includes("secret db text"));
  });

  it("blank cells count as missing; an unknown column fails its row (braceletNfcId is not a column)", async () => {
    const out = await importRows("students", "oA", [row("a", { grade: "  " }), row("b", { braceletNfcId: "NFC-1" }), row("c", { zoneId: null })]);
    assert.equal(out.created, 0);
    assert.deepEqual(out.failed.map((f) => f.errors), [
      [{ field: "grade", message: "grade is required" }],
      [{ field: "braceletNfcId", message: "Unknown column" }],
      [{ field: "zoneId", message: "zoneId is required" }],
    ]);
  });

  it("no file column exists in any row schema", () => {
    for (const [name, schema] of Object.entries(importRowSchemas)) {
      for (const key of ["studentImage", "licenseImage", "busImage", "driverImage", "nationalIdImage", "logo"]) {
        assert.ok(!(key in schema.shape), `${name}.${key}`);
      }
    }
  });

  it("required and optional columns are exactly the contract tables", () => {
    const columns = Object.fromEntries(
      Object.entries(importRowSchemas).map(([name, schema]) => {
        const keys = Object.entries(schema.shape as Record<string, { safeParse(v: unknown): { success: boolean } }>);
        const pick = (optional: boolean) => keys.filter(([, s]) => s.safeParse(undefined).success === optional).map(([k]) => k).sort().join(",");
        return [name, [pick(false), pick(true)]];
      })
    );
    const sorted = (s: string) => s.split(",").sort().join(",");
    assert.deepEqual(columns, {
      students: [sorted("name,grade,classroom,zoneId,parentNum"), ""],
      drivers: [sorted("name,phone,password,nationalId,licenseExpiryDate"), ""],
      coordinators: [sorted("name,phone,password,nationalId"), ""],
      vehicles: [sorted("busNum,plateNum,maxSeats,licenseExpiryDate,vehicleTypeId"), ""],
      pickupPoints: [sorted("pickupPointName,address,lat,lng,zoneId"), sorted("pickupPointNameAr,addressAr")],
      admins: [sorted("name,email,password,roleId"), ""],
      countries: [sorted("name,nameAr"), ""],
      cities: [sorted("name,nameAr,countryId"), ""],
      orgTypes: [sorted("name,nameAr"), ""],
      vehicleTypes: [sorted("name,nameAr,capacity,status"), ""],
      organizations: [
        sorted("name,nameAr,email,phone,address,addressAr,password,cityId,countryId,orgTypeId,planId,orgCollectCash,status"),
        sorted("cuttingDate,dueDuration,collectDate"),
      ],
    });
  });

  it("drivers and coordinators go to the same service with their own type", async () => {
    const types: string[] = [];
    driversService.create = (async (_o: string, type: string) => void types.push(type)) as unknown as typeof driversService.create;
    const person = { name: "Omar", phone: "+2010", password: "123456", nationalId: "29901010000000" };
    assert.equal((await importRows("drivers", "oA", [{ ...person, licenseExpiryDate: "2028-01-01" }])).created, 1);
    assert.equal((await importRows("coordinators", "oA", [person])).created, 1);
    assert.deepEqual(types, ["driver", "coordinator"]);
  });

  it("a vehicle is created without a license image (null in the response)", async () => {
    let data: Record<string, unknown> = {};
    const type = { id: "vt1", name: "Bus", nameAr: "باص" };
    vehiclesRepository.findActiveVehicleType = (async () => type) as unknown as typeof vehiclesRepository.findActiveVehicleType;
    vehiclesRepository.findDuplicate = (async () => null) as unknown as typeof vehiclesRepository.findDuplicate;
    vehiclesRepository.create = (async (_o: string, d: Record<string, unknown>) => {
      data = d;
      return { id: "v1", busImage: null, vehicleType: type, ...d };
    }) as unknown as typeof vehiclesRepository.create;
    const out = await importRows("vehicles", "oA", [
      { busNum: "12", plateNum: "ABC 1", maxSeats: 20, licenseExpiryDate: "2028-01-01", vehicleTypeId: "vt1" },
    ]);
    assert.deepEqual(out, { created: 1, failed: [] });
    assert.equal(data.licenseImage, null);
  });
});
