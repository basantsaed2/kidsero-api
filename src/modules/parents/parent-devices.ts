/**
 * Parent FCM devices (extension, not in contract v2).
 *
 * `registerParentDevice` is the ONE upsert used by PUT /devices, login and
 * signup: upsert by token; a token that belongs to another parent moves to
 * this parent (two parents on one phone, or a re-login).
 */
import { DeviceLanguage, DevicePlatform, Prisma } from "@prisma/client";
import { maskToken } from "../../services/notifications/fcm-client";

export interface DeviceInput {
  token: string;
  platform: DevicePlatform;
  /** Omitted → "ar" on create, unchanged on update. */
  language?: DeviceLanguage | undefined;
}

type DeviceDb = Pick<Prisma.TransactionClient, "parentDevice">;

export async function registerParentDevice(
  db: DeviceDb,
  parentId: string,
  device: DeviceInput
): Promise<void> {
  const now = new Date();
  await db.parentDevice.upsert({
    where: { token: device.token },
    create: {
      parentId,
      token: device.token,
      platform: device.platform,
      language: device.language ?? "ar",
      lastSeenAt: now,
    },
    update: {
      parentId,
      platform: device.platform,
      ...(device.language ? { language: device.language } : {}),
      lastSeenAt: now,
    },
  });
}

/**
 * Login/signup variant: a device failure is logged (masked token) and
 * swallowed so it never blocks signing in.
 */
export async function registerParentDeviceSafely(
  db: DeviceDb,
  parentId: string,
  device: DeviceInput
): Promise<void> {
  try {
    await registerParentDevice(db, parentId, device);
  } catch (err) {
    const code = err instanceof Prisma.PrismaClientKnownRequestError ? err.code : "unknown";
    console.error(
      `[push] device registration failed for token ${maskToken(device.token)} (code ${code})`
    );
  }
}

/** Removes one device of THIS parent only (logout with fcmToken). */
export async function removeParentDevice(
  db: DeviceDb,
  parentId: string,
  token: string
): Promise<number> {
  const res = await db.parentDevice.deleteMany({ where: { parentId, token } });
  return res.count;
}
