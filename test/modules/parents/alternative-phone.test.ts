import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { BadRequestError } from "../../../src/core/errors/app-error";
import { parentsRepository } from "../../../src/modules/parents/parents.repository";
import { parentSignupSchema, updateParentProfileSchema } from "../../../src/modules/parents/parents.schema";
import { parentsService } from "../../../src/modules/parents/parents.service";

/** Contract v1.6 §16. */
describe("Parent alternative phone (contract v1.6 §16)", () => {
  const original = { ...parentsRepository };
  let parent: Record<string, unknown>;

  beforeEach(() => {
    parent = { id: "par1", name: "Hassan", phone: "+201", alternativePhone: "+202", password: "x", image: null };
    parentsRepository.findById = (async () => ({ ...parent })) as unknown as typeof parentsRepository.findById;
    parentsRepository.findByPhone = (async () => null) as unknown as typeof parentsRepository.findByPhone;
    parentsRepository.update = (async (_id: string, data: Record<string, unknown>) => {
      Object.assign(parent, data);
      return { ...parent };
    }) as unknown as typeof parentsRepository.update;
  });
  afterEach(() => Object.assign(parentsRepository, original));

  const signup = { name: "Hassan", phone: "+201", password: "123456", studentCodes: ["STU-0001"] };

  it("signup: optional or null; the same value as phone → 400 on alternativePhone", () => {
    assert.ok(parentSignupSchema.safeParse(signup).success);
    assert.ok(parentSignupSchema.safeParse({ ...signup, alternativePhone: null }).success);
    assert.equal(parentSignupSchema.parse({ ...signup, alternativePhone: " +202 " }).alternativePhone, "+202");
    const same = parentSignupSchema.safeParse({ ...signup, alternativePhone: "+201 " });
    assert.deepEqual(same.error?.issues.map((i) => i.path.join(".")), ["alternativePhone"]);
  });

  it("profile: returned, changed, cleared with null, kept when omitted", async () => {
    assert.equal((await parentsService.getProfile("par1")).alternativePhone, "+202");
    const put = (b: unknown) => parentsService.updateProfile("par1", updateParentProfileSchema.parse(b));
    assert.equal((await put({ name: "H2" })).alternativePhone, "+202");
    assert.equal((await put({ alternativePhone: "+203" })).alternativePhone, "+203");
    assert.equal((await put({ alternativePhone: null })).alternativePhone, null);
  });

  it("profile: 400 when either phone would become equal to the other; swapping both is fine", async () => {
    const put = (b: unknown) => parentsService.updateProfile("par1", updateParentProfileSchema.parse(b));
    const onField = (e: unknown) => e instanceof BadRequestError && e.errors[0]!.field === "alternativePhone";
    await assert.rejects(() => put({ alternativePhone: "+201" }), onField);
    await assert.rejects(() => put({ phone: "+202" }), onField);
    const swapped = await put({ phone: "+202", alternativePhone: "+201" });
    assert.deepEqual([swapped.phone, swapped.alternativePhone], ["+202", "+201"]);
  });
});
