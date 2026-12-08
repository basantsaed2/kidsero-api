/**
 * Visible parent push texts (extension, not in contract v2).
 * Chosen by the device language (default ar). `stopUpdated` is a silent
 * data-only push and has no text.
 *
 * child = the student's name; stop = the child's pickup point name
 * (pickupPointNameAr for ar, pickupPointName for en); organization = the
 * requesting organization of a transfer (nameAr for ar, name for en).
 */
export type PushLanguage = "ar" | "en";
export type VisibleAlertType =
  | "driverComing"
  | "arrived"
  | "absent"
  | "arrivedHome"
  | "transferRequest";

export interface PushTextContext {
  child: string;
  stop: string;
  organization: string;
}

export const PUSH_MESSAGES: Record<
  PushLanguage,
  Record<VisibleAlertType, { title: (ctx: PushTextContext) => string; body: (ctx: PushTextContext) => string }>
> = {
  ar: {
    driverComing: {
      title: () => "الحافلة في الطريق",
      body: ({ child, stop }) => `الحافلة في طريقها إلى محطة ${child}: ${stop}`,
    },
    arrived: {
      title: () => "وصلت الحافلة",
      body: ({ child, stop }) => `الحافلة الآن في محطة ${child}: ${stop}`,
    },
    absent: {
      title: () => "لم يركب الحافلة",
      body: ({ child }) => `تم تسجيل ${child} غائبًا عن هذه الرحلة`,
    },
    arrivedHome: {
      title: () => "وصل إلى المنزل",
      body: ({ child }) => `وصل ${child} إلى المنزل`,
    },
    transferRequest: {
      title: () => "طلب نقل",
      body: ({ child, organization }) => `تطلب ${organization} نقل ${child} إليها. افتح التطبيق للموافقة أو الرفض`,
    },
  },
  en: {
    driverComing: {
      title: () => "Bus on the way",
      body: ({ child, stop }) => `The bus is on its way to ${child}'s stop: ${stop}`,
    },
    arrived: {
      title: () => "Bus has arrived",
      body: ({ child, stop }) => `The bus is now at ${child}'s stop: ${stop}`,
    },
    absent: {
      title: () => "Not on the bus",
      body: ({ child }) => `${child} was marked absent for this trip`,
    },
    arrivedHome: {
      title: () => "Arrived home",
      body: ({ child }) => `${child} has arrived home`,
    },
    transferRequest: {
      title: () => "Transfer request",
      body: ({ child, organization }) =>
        `${organization} asked to transfer ${child}. Open the app to accept or reject`,
    },
  },
};

export const DEFAULT_PUSH_LANGUAGE: PushLanguage = "ar";
