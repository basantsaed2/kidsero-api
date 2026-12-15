import { PaidStatus, Prisma } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../core/errors/app-error";
import { invoicesRepository } from "./invoices.repository";

/**
 * Provisional invoice calculation formula (pending team confirmation):
 * cash = max(0, studentCount - freeStudentLimit) * pricePerStudent
 *      + max(0, vehicleCount - freeVehicleLimit) * pricePerVehicle
 */
export function calculateInvoiceCash(params: {
  studentCount: number;
  vehicleCount: number;
  freeStudentLimit: number;
  freeVehicleLimit: number;
  pricePerStudent: number;
  pricePerVehicle: number;
}): number {
  const billableStudents = Math.max(0, params.studentCount - params.freeStudentLimit);
  const billableVehicles = Math.max(0, params.vehicleCount - params.freeVehicleLimit);
  const total =
    billableStudents * params.pricePerStudent +
    billableVehicles * params.pricePerVehicle;
  return Math.round(total * 100) / 100;
}

export function formatInvoiceNum(year: string, seq: number): string {
  return `INV-${year}-${String(seq).padStart(4, "0")}`;
}

export function parseNextInvoiceSequence(latestNum: string | null, year: string): number {
  if (!latestNum) return 1;
  const regex = new RegExp(`^INV-${year}-(\\d+)$`);
  const match = latestNum.match(regex);
  if (!match || !match[1]) return 1;
  return Number.parseInt(match[1], 10) + 1;
}

function formatInvoice(inv: {
  invoiceNum: string;
  startDate: string;
  endDate: string;
  paidStatus: PaidStatus;
  totalStudents: number;
  totalVehicles: number;
  cash: unknown;
  remainingCash: unknown;
  note?: string | null;
  organization: { name: string; nameAr: string };
}) {
  return {
    invoiceNum: inv.invoiceNum,
    orgName: inv.organization.name,
    orgNameAr: inv.organization.nameAr,
    startDate: inv.startDate,
    endDate: inv.endDate,
    paidStatus: inv.paidStatus,
    summary: {
      totalStudents: inv.totalStudents,
      totalVehicles: inv.totalVehicles,
    },
    cash: Number(inv.cash),
    remainingCash: Number(inv.remainingCash),
    note: inv.note ?? null,
  };
}

export const invoicesService = {
  async listForOrg(
    organizationId: string,
    query: { startDate?: string | undefined; endDate?: string | undefined }
  ) {
    const org = await invoicesRepository.findOrgWithPlan(organizationId);
    if (!org) throw new NotFoundError("Organization not found");

    const rows = await invoicesRepository.findManyForOrg(organizationId, query);
    return rows.map(formatInvoice);
  },

  async generateForOrg(
    organizationId: string,
    query: { startDate: string; endDate: string },
    note: string | null = null
  ) {
    if (query.endDate < query.startDate) {
      throw new BadRequestError("Validation failed", [
        { field: "endDate", message: "endDate must be on or after startDate" },
      ]);
    }

    const org = await invoicesRepository.findOrgWithPlan(organizationId);
    if (!org) throw new NotFoundError("Organization not found");

    if (!org.planId || !org.plan) {
      throw new ConflictError("Organization does not have an assigned plan");
    }

    const { studentCount, vehicleCount } = await invoicesRepository.countOrgBillables(organizationId);

    const pricePerStudent = Number(org.plan.pricePerStudent);
    const pricePerVehicle = Number(org.plan.pricePerVehicle);
    const freeStudentLimit = org.plan.freeStudentLimit;
    const freeVehicleLimit = org.plan.freeVehicleLimit;

    const cash = calculateInvoiceCash({
      studentCount,
      vehicleCount,
      freeStudentLimit,
      freeVehicleLimit,
      pricePerStudent,
      pricePerVehicle,
    });

    const year = query.startDate.slice(0, 4);
    const prefix = `INV-${year}-`;
    const maxRetries = 5;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const latest = await invoicesRepository.findLatestInvoiceNum(prefix);
        const nextSeq = parseNextInvoiceSequence(latest, year) + attempt;
        const invoiceNum = formatInvoiceNum(year, nextSeq);

        const created = await invoicesRepository.create(organizationId, {
          invoiceNum,
          startDate: query.startDate,
          endDate: query.endDate,
          totalStudents: studentCount,
          totalVehicles: vehicleCount,
          pricePerStudent,
          pricePerVehicle,
          freeStudentLimit,
          freeVehicleLimit,
          cash,
          remainingCash: cash,
          note,
        });

        return formatInvoice(created);
      } catch (err) {
        const isUnique =
          err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
        if (isUnique && attempt < maxRetries - 1) {
          continue;
        }
        throw err;
      }
    }

    throw new ConflictError("Failed to generate unique invoice number, please retry");
  },
};
