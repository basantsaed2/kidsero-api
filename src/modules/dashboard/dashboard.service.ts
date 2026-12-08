import { TripStatus } from "@prisma/client";
import { getTodayDate } from "../trips/trip-dates";
import { deriveTripStatus } from "../trips/trips.service";
import { dashboardRepository } from "./dashboard.repository";

export const dashboardService = {
  async getSuperAdminDashboard(query: {
    startDate?: string | undefined;
    endDate?: string | undefined;
  }) {
    const stats = await dashboardRepository.getSuperAdminStats(query);

    return {
      summary: {
        organizationNum: stats.organizationNum,
        vehicleNum: stats.vehicleNum,
        driverNum: stats.driverNum,
        userNum: stats.userNum,
        parentsNum: stats.parentsNum,
        cities: stats.cities.map((c) => ({
          cityId: c.id,
          cityName: c.name,
          cityNameAr: c.nameAr,
          organizationNum: c._count.organizations,
        })),
      },
    };
  },

  async getOrganizationDashboard(
    organizationId: string,
    query: {
      startDate?: string | undefined;
      endDate?: string | undefined;
      tripStatus?: TripStatus | undefined;
    }
  ) {
    const stats = await dashboardRepository.getOrganizationStats(organizationId, query);
    const today = getTodayDate();

    const tripsByStatus = {
      notStarted: 0,
      inProgress: 0,
      finished: 0,
      canceled: 0,
    };

    let morningRides = 0;
    let afternoonRides = 0;

    for (const trip of stats.trips) {
      const status = deriveTripStatus(trip, today);
      tripsByStatus[status]++;

      if (!query.tripStatus || status === query.tripStatus) {
        if (trip.rideType === "morning") morningRides++;
        else if (trip.rideType === "afternoon") afternoonRides++;
      }
    }

    return {
      vehiclesNum: stats.vehiclesNum,
      driversNum: stats.driversNum,
      coordinatorsNum: stats.coordinatorsNum,
      studentsNum: stats.studentsNum,
      activeRides: tripsByStatus.inProgress,
      completedRides: tripsByStatus.finished,
      routes: stats.routesNum,
      canceledRides: tripsByStatus.canceled,
      morningRides,
      afternoonRides,
      tripsByStatus,
    };
  },
};
