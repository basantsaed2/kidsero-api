import { prisma, forTenant } from "../../prisma/client";
import { riderOfOrganizationWhere, schoolOrganizationWhere } from "../aboneh/aboneh-membership";

function buildDateFilter(startDate?: string, endDate?: string) {
  if (!startDate && !endDate) return undefined;
  return {
    ...(startDate ? { gte: new Date(`${startDate}T00:00:00.000Z`) } : {}),
    ...(endDate ? { lte: new Date(`${endDate}T23:59:59.999Z`) } : {}),
  };
}

export const dashboardRepository = {
  async getSuperAdminStats(opts: { startDate?: string | undefined; endDate?: string | undefined }) {
    const createdAt = buildDateFilter(opts.startDate, opts.endDate);
    const where = createdAt ? { createdAt } : {};

    // Contract v1.7: an Aboneh organization is not a school.
    const schools = { ...where, ...schoolOrganizationWhere };
    const [organizationNum, vehicleNum, driverNum, userNum, parentsNum, cities] = await Promise.all([
      prisma.organization.count({ where: schools }),
      prisma.vehicle.count({ where }),
      prisma.driver.count({ where }),
      prisma.student.count({ where }),
      prisma.parent.count({ where }),
      prisma.city.findMany({
        select: {
          id: true,
          name: true,
          nameAr: true,
          _count: {
            select: {
              organizations: { where: schools },
            },
          },
        },
        orderBy: { name: "asc" },
      }),
    ]);

    return {
      organizationNum,
      vehicleNum,
      driverNum,
      userNum,
      parentsNum,
      cities,
    };
  },

  async getOrganizationStats(
    organizationId: string,
    opts: { startDate?: string | undefined; endDate?: string | undefined }
  ) {
    const db = forTenant(organizationId);
    const createdAt = buildDateFilter(opts.startDate, opts.endDate);
    const createdWhere = createdAt ? { createdAt } : {};

    const tripWhere: Record<string, unknown> = {};
    if (opts.startDate) tripWhere.startDate = { gte: opts.startDate };
    if (opts.endDate) {
      tripWhere.OR = [
        { endDate: { lte: opts.endDate } },
        { endDate: null, startDate: { lte: opts.endDate } },
      ];
    }

    const [vehiclesNum, driversNum, coordinatorsNum, studentsNum, routesNum, trips] =
      await Promise.all([
        db.vehicle.count({ where: createdWhere }),
        db.driver.count({ where: { ...createdWhere, type: "driver" } }),
        db.driver.count({ where: { ...createdWhere, type: "coordinator" } }),
        // Contract v1.7: the subscribed students of an Aboneh organization.
        prisma.student.count({ where: { ...createdWhere, ...riderOfOrganizationWhere(organizationId) } }),
        db.route.count({ where: createdWhere }),
        db.trip.findMany({
          where: tripWhere,
          select: {
            id: true,
            rideType: true,
            frequency: true,
            isCanceled: true,
            runs: {
              orderBy: { date: "asc" },
              select: { date: true, status: true },
            },
          },
        }),
      ]);

    return {
      vehiclesNum,
      driversNum,
      coordinatorsNum,
      studentsNum,
      routesNum,
      trips,
    };
  },
};
