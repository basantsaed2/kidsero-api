/**
 * Visible parent push texts (extension, not in contract v2).
 * Chosen by the device language (default ar). `stopUpdated` is a silent
 * data-only push and has no text.
 *
 * child = the student's name; stop = the child's pickup point name
 * (pickupPointNameAr for ar, pickupPointName for en).
 */
export type PushLanguage = "ar" | "en";
export type VisibleAlertType = "driverComing" | "arrived";

export const PUSH_MESSAGES: Record<
  PushLanguage,
  Record<VisibleAlertType, { title: (child: string) => string; body: (child: string, stop: string) => string }>
> = {
  ar: {
    driverComing: {
      title: () => "الحافلة في الطريق",
      body: (child, stop) => `الحافلة في طريقها إلى محطة ${child}: ${stop}`,
    },
    arrived: {
      title: () => "وصلت الحافلة",
      body: (child, stop) => `الحافلة الآن في محطة ${child}: ${stop}`,
    },
  },
  en: {
    driverComing: {
      title: () => "Bus on the way",
      body: (child, stop) => `The bus is on its way to ${child}'s stop: ${stop}`,
    },
    arrived: {
      title: () => "Bus has arrived",
      body: (child, stop) => `The bus is now at ${child}'s stop: ${stop}`,
    },
  },
};

export const DEFAULT_PUSH_LANGUAGE: PushLanguage = "ar";
