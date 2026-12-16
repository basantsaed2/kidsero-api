import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { fileStorage } from "../../../src/core/utils/file-storage";
import { ConflictError, NotFoundError } from "../../../src/core/errors/app-error";
import { vehiclesService } from "../../../src/modules/vehicles/vehicles.service";
import { vehiclesRepository } from "../../../src/modules/vehicles/vehicles.repository";
import { driversService } from "../../../src/modules/drivers/drivers.service";
import { driversRepository } from "../../../src/modules/drivers/drivers.repository";
import {
  formatStudentCode,
  parseNextStudentSequence,
  studentsService,
} from "../../../src/modules/students/students.service";
import { studentsRepository } from "../../../src/modules/students/students.repository";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("Phase 7A: Vehicles, Drivers, Coordinators, Students", () => {
  const origVehFindById = vehiclesRepository.findById;
  const origVehFindDup = vehiclesRepository.findDuplicate;
  const origVehUpdate = vehiclesRepository.update;
  const origDrvFindById = driversRepository.findById;
  const origDrvFindPhone = driversRepository.findByPhoneGlobal;
  const origDrvCreate = driversRepository.create;
  const origStuFindById = studentsRepository.findById;
  const origStuFindZone = studentsRepository.findZoneInOrgCity;
  const origStuLatestCode = studentsRepository.findLatestStudentCode;
  const origStuCreate = studentsRepository.create;
  const origSaveFile = fileStorage.save;
  const origDeleteFile = fileStorage.delete;

  afterEach(() => {
    vehiclesRepository.findById = origVehFindById;
    vehiclesRepository.findDuplicate = origVehFindDup;
    vehiclesRepository.update = origVehUpdate;
    driversRepository.findById = origDrvFindById;
    driversRepository.findByPhoneGlobal = origDrvFindPhone;
    driversRepository.create = origDrvCreate;
    studentsRepository.findById = origStuFindById;
    studentsRepository.findZoneInOrgCity = origStuFindZone;
    studentsRepository.findLatestStudentCode = origStuLatestCode;
    studentsRepository.create = origStuCreate;
    fileStorage.save = origSaveFile;
    fileStorage.delete = origDeleteFile;
  });

  it("enforces cross-org isolation with 404 for vehicles, drivers, and students", async () => {
    vehiclesRepository.findById = (async () => null) as unknown as typeof vehiclesRepository.findById;
    driversRepository.findById = (async () => null) as unknown as typeof driversRepository.findById;
    studentsRepository.findById = (async () => null) as unknown as typeof studentsRepository.findById;

    await assert.rejects(
      () => vehiclesService.getById("org-1", "other-org-veh"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
    await assert.rejects(
      () => driversService.getById("org-1", "driver", "other-org-drv"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
    await assert.rejects(
      () => studentsService.getById("org-1", "other-org-stu"),
      (err: unknown) => err instanceof NotFoundError && err.statusCode === 404
    );
  });

  it("enforces global phone uniqueness across drivers and coordinators (409)", async () => {
    driversRepository.findByPhoneGlobal = (async () => ({ id: "existing-drv" })) as unknown as typeof driversRepository.findByPhoneGlobal;

    await assert.rejects(
      () =>
        driversService.create("org-2", "coordinator", {
          name: "Sara",
          phone: "+201000000000",
          password: "password123",
          nationalId: "29901011234567",
        }),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("forces driver/coordinator type and omits license fields for coordinators", async () => {
    driversRepository.findByPhoneGlobal = (async () => null) as unknown as typeof driversRepository.findByPhoneGlobal;

    let capturedType: string | undefined;
    driversRepository.create = (async (_orgId: string, data: Record<string, unknown>) => {
      capturedType = data.type as string;
      return {
        id: "co-1",
        type: data.type,
        name: data.name,
        phone: data.phone,
        nationalId: data.nationalId,
        licenseExpiryDate: null,
        licenseImage: null,
        driverImage: null,
        nationalIdImage: null,
      };
    }) as unknown as typeof driversRepository.create;

    const created = await driversService.create("org-1", "coordinator", {
      name: "Sara",
      phone: "+201111111111",
      password: "password123",
      nationalId: "29901011234567",
    });

    assert.equal(capturedType, "coordinator");
    assert.equal("licenseExpiryDate" in created, false);
    assert.equal("licenseImage" in created, false);
  });

  it("generates STU-0001 studentCode and retries safely on P2002 collision", async () => {
    assert.equal(formatStudentCode(1), "STU-0001");
    assert.equal(parseNextStudentSequence(null), 1);
    assert.equal(parseNextStudentSequence("STU-0041"), 42);

    studentsRepository.findZoneInOrgCity = (async () => ({ id: "z1" })) as unknown as typeof studentsRepository.findZoneInOrgCity;
    studentsRepository.findLatestStudentCode = async () => "STU-0009";

    let attempts = 0;
    const codesTried: string[] = [];
    studentsRepository.create = (async (_orgId: string, data: Record<string, unknown>) => {
      attempts++;
      codesTried.push(data.studentCode as string);
      if (attempts === 1) {
        throw new Prisma.PrismaClientKnownRequestError("Unique constraint", {
          code: "P2002",
          clientVersion: "7.10.1",
        });
      }
      return {
        id: "stu-1",
        name: data.name,
        grade: data.grade,
        classroom: data.classroom,
        zoneId: data.zoneId,
        parentNum: data.parentNum,
        studentCode: data.studentCode,
        studentImage: null,
        parentNum2: null,
        parentLinks: [],
        walletBalance: new Prisma.Decimal("12.50"),
        zone: { name: "Nasr City", nameAr: "مدينة نصر" },
      };
    }) as unknown as typeof studentsRepository.create;

    const student = await studentsService.create("org-1", {
      name: "Ahmed",
      grade: "3",
      classroom: "A",
      zoneId: "z1",
      parentNum: "+201200000000",
    });

    assert.equal(attempts, 2);
    assert.deepEqual(codesTried, ["STU-0010", "STU-0011"]);
    assert.equal(student.studentCode, "STU-0011");
    // Contract v1.3 §6.2: read-only wallet as a number; v1.5: no bracelet field.
    assert.equal(student.walletBalance, 12.5);
    assert.ok(!("braceletNfcId" in student));
  });

  it("keeps existing vehicle images when omitted/null and replaces + deletes old file on FileUpload", async () => {
    const baseVehicle = {
      id: "v1",
      busNum: "12",
      plateNum: "ABC123",
      maxSeats: 30,
      licenseImage: "vehicles/old-lic.jpg",
      licenseExpiryDate: "2027-01-15",
      vehicleTypeId: "vt1",
      busImage: "vehicles/old-bus.png",
      vehicleType: { name: "Mini bus", nameAr: "ميني باص" },
    };

    vehiclesRepository.findById = (async () => baseVehicle) as unknown as typeof vehiclesRepository.findById;
    vehiclesRepository.findDuplicate = (async () => null) as unknown as typeof vehiclesRepository.findDuplicate;

    const deleted: string[] = [];
    fileStorage.save = async (_folder, _file, field) => `vehicles/new-${field}.png`;
    fileStorage.delete = async (p) => {
      if (p) deleted.push(p);
    };

    let capturedUpdate: Record<string, unknown> | undefined;
    vehiclesRepository.update = (async (_orgId: string, _id: string, data: Record<string, unknown>) => {
      capturedUpdate = data;
      return baseVehicle;
    }) as unknown as typeof vehiclesRepository.update;

    // 1. Omitted/null -> keep
    await vehiclesService.update("org-1", "v1", { maxSeats: 32, busImage: null });
    assert.equal(deleted.length, 0);
    assert.equal(capturedUpdate?.licenseImage, undefined);
    assert.equal(capturedUpdate?.busImage, undefined);

    // 2. Replace busImage -> save new and delete old
    await vehiclesService.update("org-1", "v1", {
      busImage: { fileName: "bus.png", mimeType: "image/png", base64: TINY_PNG_BASE64 },
    });
    assert.deepEqual(deleted, ["vehicles/old-bus.png"]);
    assert.equal(capturedUpdate?.busImage, "vehicles/new-busImage.png");
  });
});
