import { Prisma } from "@prisma/client";
import { fileStorage } from "../../core/utils/file-storage";
import { moneyToNumber } from "../../core/utils/money";
import { formatOrganizationBrand } from "../organizations/organization-brand";

/** User object of the financial app (contract v1.3 §8.1). */
export function formatFinancialUser(d: {
  id: string;
  name: string;
  nameAr: string;
  phone: string;
  logo: string | null;
  isOutsource: boolean;
  organization: Parameters<typeof formatOrganizationBrand>[0];
}) {
  return {
    id: d.id,
    name: d.name,
    nameAr: d.nameAr,
    phone: d.phone,
    logo: fileStorage.getPublicUrl(d.logo),
    isOutsource: d.isOutsource,
    organization: formatOrganizationBrand(d.organization),
  };
}

export function formatDepartmentWallet(d: { availableBalance: Prisma.Decimal; pendingPayout: Prisma.Decimal }) {
  return {
    availableBalance: moneyToNumber(d.availableBalance),
    pendingPayout: moneyToNumber(d.pendingPayout),
  };
}

/** Organization panel resource (contract v1.3 §6.1). The password is never returned. */
export function formatFinancialDepartment(d: {
  id: string;
  name: string;
  nameAr: string;
  phone: string;
  isOutsource: boolean;
  logo: string | null;
  availableBalance: Prisma.Decimal;
  pendingPayout: Prisma.Decimal;
  createdAt: Date;
}) {
  return {
    id: d.id,
    name: d.name,
    nameAr: d.nameAr,
    phone: d.phone,
    isOutsource: d.isOutsource,
    logo: fileStorage.getPublicUrl(d.logo),
    wallet: formatDepartmentWallet(d),
    createdAt: d.createdAt,
  };
}
