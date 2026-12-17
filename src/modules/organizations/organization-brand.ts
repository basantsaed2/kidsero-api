import { Prisma } from "@prisma/client";
import { fileStorage } from "../../core/utils/file-storage";

/** The organization shown on the app home screens (contract §18, "Organization logo on the home screens"). */
export const organizationBrandSelect = {
  id: true,
  name: true,
  nameAr: true,
  logo: true,
} satisfies Prisma.OrganizationSelect;

export function formatOrganizationBrand(o: { id: string; name: string; nameAr: string; logo: string | null }) {
  return { id: o.id, name: o.name, nameAr: o.nameAr, logo: fileStorage.getPublicUrl(o.logo) };
}
