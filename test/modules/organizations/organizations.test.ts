import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { NextFunction, Request, Response } from "express";
import { env } from "../../../src/config/env";
import { prisma } from "../../../src/prisma/client";
import { fileStorage } from "../../../src/core/utils/file-storage";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from "../../../src/core/errors/app-error";
import { authenticate } from "../../../src/core/middlewares/auth.middleware";
import { authService } from "../../../src/modules/auth/auth.service";
import { authRepository } from "../../../src/modules/auth/auth.repository";
import { organizationsService } from "../../../src/modules/organizations/organizations.service";
import { organizationsRepository } from "../../../src/modules/organizations/organizations.repository";
import { createOrganizationSchema, updateOrganizationSchema } from "../../../src/modules/organizations/organizations.schema";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("Phase 6: Organizations", () => {
  const origFindEmailConflict = organizationsRepository.findEmailConflict;
  const origFindCityWithCountry = organizationsRepository.findCityWithCountry;
  const origOrgTypeExists = organizationsRepository.orgTypeExists;
  const origPlanExists = organizationsRepository.planExists;
  const origFindById = organizationsRepository.findById;
  const origUpdate = organizationsRepository.update;
  const origIsInUse = organizationsRepository.isInUse;
  const origFindGlobalSettings = organizationsRepository.findGlobalSettings;
  const origSaveFile = fileStorage.save;
  const origDeleteFile = fileStorage.delete;
  const origAuthFindOrg = authRepository.findOrganizationByEmail;
  const origRevokedToken = prisma.revokedToken;
  const origPrismaOrg = prisma.organization;

  afterEach(() => {
    organizationsRepository.findEmailConflict = origFindEmailConflict;
    organizationsRepository.findCityWithCountry = origFindCityWithCountry;
    organizationsRepository.orgTypeExists = origOrgTypeExists;
    organizationsRepository.planExists = origPlanExists;
    organizationsRepository.findById = origFindById;
    organizationsRepository.update = origUpdate;
    organizationsRepository.isInUse = origIsInUse;
    organizationsRepository.findGlobalSettings = origFindGlobalSettings;
    fileStorage.save = origSaveFile;
    fileStorage.delete = origDeleteFile;
    authRepository.findOrganizationByEmail = origAuthFindOrg;
    Object.defineProperty(prisma, "revokedToken", { value: origRevokedToken, configurable: true });
    Object.defineProperty(prisma, "organization", { value: origPrismaOrg, configurable: true });
  });

  it("rejects duplicate email across organizations and admins with 409", async () => {
    organizationsRepository.findEmailConflict = async () => true;

    await assert.rejects(
      () =>
        organizationsService.create({
          name: "Future School",
          nameAr: "مدرسة المستقبل",
          email: "taken@kidsero.com",
          phone: "+201000000000",
          address: "Street 1",
          addressAr: "شارع 1",
          password: "password123",
          cityId: "c1",
          countryId: "ctr1",
          orgTypeId: "t1",
          planId: "p1",
          orgCollectCash: true,
          status: "active",
        }),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("rejects city/country mismatch with 400", async () => {
    organizationsRepository.findEmailConflict = async () => false;
    organizationsRepository.findCityWithCountry = (async () => ({
      id: "c1",
      countryId: "ctr-other",
    })) as unknown as typeof organizationsRepository.findCityWithCountry;

    await assert.rejects(
      () =>
        organizationsService.create({
          name: "Future School",
          nameAr: "مدرسة المستقبل",
          email: "new@school.com",
          phone: "+201000000000",
          address: "Street 1",
          addressAr: "شارع 1",
          password: "password123",
          cityId: "c1",
          countryId: "ctr1",
          orgTypeId: "t1",
          planId: "p1",
          orgCollectCash: true,
          status: "active",
        }),
      (err: unknown) =>
        err instanceof BadRequestError &&
        err.statusCode === 400 &&
        err.errors.some((e) => e.field === "cityId")
    );
  });

  it("keeps logo when omitted/null on PUT, and replaces + deletes old logo when FileUpload is sent", async () => {
    const baseOrg = {
      id: "o1",
      name: "Future School",
      nameAr: "مدرسة المستقبل",
      email: "info@future.com",
      phone: "+201000000000",
      address: "Street 1",
      addressAr: "شارع 1",
      logo: "organizations/old-logo.png",
      cityId: "c1",
      countryId: "ctr1",
      orgTypeId: "t1",
      planId: null,
      orgCollectCash: true,
      status: "active" as const,
      cuttingDate: null,
      dueDuration: null,
      collectDate: null,
      city: { name: "Cairo", nameAr: "القاهرة" },
      country: { name: "Egypt", nameAr: "مصر" },
      orgType: { name: "School", nameAr: "مدرسة" },
      plan: null,
    };

    organizationsRepository.findById = (async () => baseOrg) as unknown as typeof organizationsRepository.findById;
    organizationsRepository.findCityWithCountry = (async () => ({
      id: "c1",
      countryId: "ctr1",
    })) as unknown as typeof organizationsRepository.findCityWithCountry;
    organizationsRepository.findGlobalSettings = (async () => ({
      cuttingDate: "2026-12-25",
      dueDuration: 10,
      collectDate: "2026-12-28",
    })) as unknown as typeof organizationsRepository.findGlobalSettings;

    let deletedPaths: string[] = [];
    let savedCount = 0;
    fileStorage.save = async () => {
      savedCount++;
      return "organizations/new-logo.png";
    };
    fileStorage.delete = async (p) => {
      if (p) deletedPaths.push(p);
    };

    let capturedUpdateData: Record<string, unknown> | undefined;
    organizationsRepository.update = (async (_id: string, data: Record<string, unknown>) => {
      capturedUpdateData = data;
      return baseOrg;
    }) as unknown as typeof organizationsRepository.update;

    // 1. Omitted / null -> keep old logo
    await organizationsService.update("o1", { name: "Updated", logo: null });
    assert.equal(savedCount, 0);
    assert.equal(deletedPaths.length, 0);
    assert.equal(capturedUpdateData?.logo, undefined);

    // 2. FileUpload -> save new & delete old
    await organizationsService.update("o1", {
      logo: {
        fileName: "new.png",
        mimeType: "image/png",
        base64: TINY_PNG_BASE64,
      },
    });
    assert.equal(savedCount, 1);
    assert.deepEqual(deletedPaths, ["organizations/old-logo.png"]);
    assert.equal(capturedUpdateData?.logo, "organizations/new-logo.png");
  });

  it("returns 409 on delete when organization has related records", async () => {
    organizationsRepository.findById = (async () => ({
      id: "o1",
      logo: null,
    })) as unknown as typeof organizationsRepository.findById;
    organizationsRepository.isInUse = async () => true;

    await assert.rejects(
      () => organizationsService.remove("o1"),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it("blocks inactive organizations from logging in (403) and using existing tokens (401)", async () => {
    const hashedPassword = await bcrypt.hash("123456", 10);
    authRepository.findOrganizationByEmail = (async () => ({
      id: "o1",
      name: "Future School",
      email: "info@future.com",
      password: hashedPassword,
      status: "inActive",
    })) as unknown as typeof authRepository.findOrganizationByEmail;

    await assert.rejects(
      () => authService.loginOrganization({ email: "info@future.com", password: "123456" }),
      (err: unknown) => err instanceof ForbiddenError && err.statusCode === 403
    );

    Object.defineProperty(prisma, "revokedToken", {
      value: { findUnique: async () => null },
      configurable: true,
    });
    Object.defineProperty(prisma, "organization", {
      value: { findUnique: async () => ({ id: "o1", status: "inActive" }) },
      configurable: true,
    });

    const token = jwt.sign(
      { sub: "o1", panel: "organization", organizationId: "o1", jti: "jti-1" },
      env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    let caught: unknown;
    const next: NextFunction = (err?: unknown) => {
      caught = err;
    };
    await authenticate(req, {} as Response, next);
    assert.ok(caught instanceof UnauthorizedError && caught.statusCode === 401);
  });

  it("v1.4 §10: planId is required on create (missing/empty → 400 planId), unknown → 400 planId; PUT planId optional, null → 400", async () => {
    const body = {
      name: "S", nameAr: "S", email: "a@b.com", phone: "1", address: "a", addressAr: "a", password: "password123",
      cityId: "c1", countryId: "ctr1", orgTypeId: "t1", planId: "p1", orgCollectCash: true, status: "active",
    };
    const fieldsOf = (r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[] }> } }) => (r.success ? [] : r.error!.issues.map((i) => i.path.join(".")));
    assert.ok(createOrganizationSchema.safeParse(body).success);
    const { planId: _p, ...missing } = body;
    assert.deepEqual(fieldsOf(createOrganizationSchema.safeParse(missing)), ["planId"]);
    assert.deepEqual(fieldsOf(createOrganizationSchema.safeParse({ ...body, planId: " " })), ["planId"]);
    assert.deepEqual(fieldsOf(createOrganizationSchema.safeParse({ ...body, planId: null })), ["planId"]);
    assert.ok(updateOrganizationSchema.safeParse({ name: "x" }).success);
    assert.deepEqual(fieldsOf(updateOrganizationSchema.safeParse({ planId: null })), ["planId"]);

    organizationsRepository.findEmailConflict = async () => false;
    organizationsRepository.findCityWithCountry = (async () => ({ id: "c1", countryId: "ctr1" })) as unknown as typeof organizationsRepository.findCityWithCountry;
    organizationsRepository.orgTypeExists = (async () => true) as unknown as typeof organizationsRepository.orgTypeExists;
    organizationsRepository.planExists = (async () => null) as unknown as typeof organizationsRepository.planExists;
    await assert.rejects(
      () => organizationsService.create({ ...body, status: "active" as const }),
      (err: unknown) => err instanceof BadRequestError && err.errors.some((e) => e.field === "planId")
    );
  });
});
