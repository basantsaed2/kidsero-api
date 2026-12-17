import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileStorage } from "../../../src/core/utils/file-storage";
import { driverAppRepository } from "../../../src/modules/drivers/driver-app.repository";
import { driverAppService } from "../../../src/modules/drivers/driver-app.service";

/** Contract v1.6 §18: the organization logo on the driver app. */
describe("Driver profile organization", () => {
  const original = { ...driverAppRepository };
  afterEach(() => Object.assign(driverAppRepository, original));

  it("GET and PUT /profile return the organization with its logo URL and keep organizationName", async () => {
    const row = {
      id: "d1", name: "Omar", phone: "+201", nationalId: "1", driverImage: null, type: "driver", organizationId: "o1",
      organization: { id: "o1", name: "Future", nameAr: "المستقبل", logo: "organizations/o1.png" },
    };
    driverAppRepository.findProfile = (async () => row) as unknown as typeof driverAppRepository.findProfile;
    driverAppRepository.updateProfile = (async () => row) as unknown as typeof driverAppRepository.updateProfile;
    for (const out of [await driverAppService.getProfile("d1"), await driverAppService.updateProfile("o1", "d1", { name: "Omar" })]) {
      assert.equal(out.organizationName, "Future");
      assert.deepEqual(out.organization, { id: "o1", name: "Future", nameAr: "المستقبل", logo: fileStorage.getPublicUrl("organizations/o1.png") });
    }
  });
});
