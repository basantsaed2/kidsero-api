import { handler } from "../../../core/utils/handler";
import { sendSuccess } from "../../../core/utils/response";
import { driverAppService } from "../../../modules/drivers/driver-app.service";
import { trackingService } from "../../../modules/tracking/tracking.service";
import { attendanceService } from "../../../modules/attendance/attendance.service";
import { getDriverContext } from "./context";

export const driverTripController = {
  list: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await driverAppService.listTrips(
      organizationId,
      userId,
      (req.validatedQuery ?? req.query) as { startDate?: string; endDate?: string }
    );
    sendSuccess(res, data);
  }),

  getById: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await driverAppService.getTripDetail(
      organizationId,
      userId,
      req.params.id as string
    );
    sendSuccess(res, data);
  }),

  start: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await driverAppService.startTrip(
      organizationId,
      userId,
      req.body.tripId,
      req.body.studentIds
    );
    sendSuccess(res, data);
  }),

  end: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await driverAppService.endTrip(organizationId, userId, req.body.tripId);
    sendSuccess(res, data);
  }),

  history: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await driverAppService.getHistory(organizationId, userId, req.query);
    sendSuccess(res, data);
  }),

  track: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await trackingService.getDriverTrack(
      organizationId,
      userId,
      req.params.id as string
    );
    sendSuccess(res, data);
  }),

  alerts: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const q = (req.validatedQuery ?? req.query) as { pickupPointId?: string };
    const data = await trackingService.getDriverAlerts(
      organizationId,
      userId,
      req.params.id as string,
      q.pickupPointId
    );
    sendSuccess(res, data);
  }),

  arrive: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await trackingService.arriveStop(
      organizationId,
      userId,
      req.body.tripId,
      req.body.pickupPointId
    );
    sendSuccess(res, data);
  }),

  complete: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await trackingService.completeStop(
      organizationId,
      userId,
      req.body.tripId,
      req.body.pickupPointId
    );
    sendSuccess(res, data);
  }),

  boarding: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await attendanceService.saveBoarding(
      organizationId,
      userId,
      req.body.tripId,
      req.body.pickupPointId,
      req.body.studentIds
    );
    sendSuccess(res, data);
  }),

  arrivedHome: handler(async (req, res) => {
    const { userId, organizationId } = getDriverContext(req);
    const data = await attendanceService.markArrivedHome(
      organizationId,
      userId,
      req.body.tripId,
      req.body.studentIds
    );
    sendSuccess(res, data);
  }),
};
