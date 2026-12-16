/**
 * Visible parent push texts (extension, not in contract v2).
 * Chosen by the device language (default ar). `stopUpdated` is a silent
 * data-only push and has no text.
 *
 * child = the student's name; stop = the child's pickup point name
 * (pickupPointNameAr for ar, pickupPointName for en); organization = the
 * requesting organization of a transfer (nameAr for ar, name for en);
 * plan = the paid parent plan of a payment notification (planNameAr for ar);
 * empty for a wallet charge, whose text names the child instead.
 * paymentRejected never carries the reason: the app reads it from
 * GET /api/parents/payments/{referenceId}.
 */
export type PushLanguage = "ar" | "en";
export type VisibleAlertType =
  | "driverComing"
  | "arrived"
  | "absent"
  | "arrivedHome"
  | "transferRequest"
  | "paymentApproved"
  | "paymentRejected"
  | "schoolBusRequest"
  | "braceletUsedByOther";

export interface PushTextContext {
  child: string;
  stop: string;
  organization: string;
  plan: string;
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
    paymentApproved: {
      title: () => "تم قبول الدفع",
      body: ({ plan, child }) =>
        plan ? `تم قبول دفعتك وبدأ اشتراكك في ${plan}` : `تم قبول دفعتك وشحن محفظة ${child}`,
    },
    paymentRejected: {
      title: () => "تم رفض الدفع",
      body: ({ plan, child }) =>
        `تم رفض دفعتك ${plan ? `لاشتراك ${plan}` : `لشحن محفظة ${child}`}. افتح التطبيق لمعرفة السبب`,
    },
    schoolBusRequest: {
      title: () => "طلب حافلة المدرسة",
      body: ({ child, organization }) => `تريد ${organization} إضافة ${child} إلى حافلتها. افتح التطبيق للموافقة أو الرفض`,
    },
    braceletUsedByOther: {
      title: () => "تنبيه بخصوص الإسورة",
      body: ({ child }) => `حاول شخص آخر استخدام إسورة ${child}. تم رفض العملية ولم يُخصم أي مبلغ`,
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
    paymentApproved: {
      title: () => "Payment approved",
      body: ({ plan, child }) =>
        plan
          ? `Your payment was approved and your ${plan} subscription has started`
          : `Your payment was approved and ${child}'s wallet has been charged`,
    },
    paymentRejected: {
      title: () => "Payment rejected",
      body: ({ plan, child }) =>
        `Your payment for ${plan || `${child}'s wallet`} was rejected. Open the app to see the reason`,
    },
    schoolBusRequest: {
      title: () => "School bus request",
      body: ({ child, organization }) =>
        `${organization} wants to add ${child} to its bus. Open the app to accept or reject`,
    },
    braceletUsedByOther: {
      title: () => "Bracelet alert",
      body: ({ child }) => `Someone else tried to use ${child}'s bracelet. The sale was refused and no money was taken`,
    },
  },
};

export const DEFAULT_PUSH_LANGUAGE: PushLanguage = "ar";
