export const APP_TIMEZONE = "Africa/Cairo";

/** Built-in organization type of Aboneh organizations (contract v1.7 §19). */
export const ABONEH_ORG_TYPE_CODE = "aboneh";

export const DEFAULT_SETTINGS = {
  cuttingDate: "2026-12-25",
  dueDuration: 10,
  collectDate: "2026-12-28",
} as const;

export const PERMISSION_ACTIONS = ["view", "create", "update", "delete"] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export interface PermissionDefinition {
  name: string;
  nameAr: string;
  actions: readonly PermissionAction[];
}

export const SUPERADMIN_PERMISSIONS: readonly PermissionDefinition[] = [
  { name: "dashboard", nameAr: "لوحة التحكم", actions: ["view"] },
  { name: "countries", nameAr: "الدول", actions: PERMISSION_ACTIONS },
  { name: "cities", nameAr: "المدن", actions: PERMISSION_ACTIONS },
  { name: "organization_types", nameAr: "أنواع المؤسسات", actions: PERMISSION_ACTIONS },
  { name: "organizations", nameAr: "المؤسسات", actions: PERMISSION_ACTIONS },
  { name: "aboneh", nameAr: "مؤسسات أبونيه", actions: PERMISSION_ACTIONS },
  { name: "vehicle_types", nameAr: "أنواع المركبات", actions: PERMISSION_ACTIONS },
  { name: "plans", nameAr: "الخطط", actions: PERMISSION_ACTIONS },
  { name: "subscribers", nameAr: "المشتركون", actions: ["view", "update"] },
  { name: "settings", nameAr: "الإعدادات", actions: PERMISSION_ACTIONS },
  { name: "invoices", nameAr: "الفواتير", actions: ["view", "create"] },
  { name: "roles", nameAr: "الأدوار", actions: PERMISSION_ACTIONS },
  { name: "admins", nameAr: "المشرفون", actions: PERMISSION_ACTIONS },
  { name: "zones", nameAr: "المناطق", actions: PERMISSION_ACTIONS },
  { name: "parents", nameAr: "أولياء الأمور", actions: ["view"] },
  { name: "students", nameAr: "الطلاب", actions: ["view"] },
  { name: "parent_plans", nameAr: "باقات أولياء الأمور", actions: PERMISSION_ACTIONS },
  { name: "payouts", nameAr: "طلبات السحب", actions: ["view", "update"] },
  { name: "payment_methods", nameAr: "طرق الدفع", actions: PERMISSION_ACTIONS },
  { name: "parent_payments", nameAr: "مدفوعات أولياء الأمور", actions: ["view", "update"] },
];

export const ORGANIZATION_PERMISSIONS: readonly PermissionDefinition[] = [
  { name: "dashboard", nameAr: "لوحة التحكم", actions: ["view"] },
  { name: "roles", nameAr: "الأدوار", actions: PERMISSION_ACTIONS },
  { name: "admins", nameAr: "المشرفون", actions: PERMISSION_ACTIONS },
  { name: "vehicles", nameAr: "المركبات", actions: PERMISSION_ACTIONS },
  { name: "drivers", nameAr: "السائقون", actions: PERMISSION_ACTIONS },
  { name: "coordinators", nameAr: "المشرفات", actions: PERMISSION_ACTIONS },
  { name: "students", nameAr: "الطلاب", actions: PERMISSION_ACTIONS },
  { name: "zones", nameAr: "المناطق", actions: ["view", "update"] },
  { name: "invoices", nameAr: "الفواتير", actions: ["view"] },
  { name: "pickup_points", nameAr: "نقاط التجمع", actions: PERMISSION_ACTIONS },
  { name: "routes", nameAr: "الخطوط", actions: PERMISSION_ACTIONS },
  { name: "trips", nameAr: "الرحلات", actions: PERMISSION_ACTIONS },
  { name: "student_transfers", nameAr: "طلبات نقل الطلاب", actions: ["view", "delete"] },
  { name: "financial_departments", nameAr: "الأقسام المالية", actions: PERMISSION_ACTIONS },
  { name: "payouts", nameAr: "طلبات السحب", actions: ["view", "create"] },
];

/**
 * Permissions of an Aboneh organization (contract v1.7 §20): the school ones
 * without the paths it cannot use, plus its own.
 */
const SCHOOL_ONLY_PERMISSIONS = ["invoices", "student_transfers", "financial_departments", "payouts"];
export const ABONEH_PERMISSIONS: readonly PermissionDefinition[] = [
  ...ORGANIZATION_PERMISSIONS.filter((p) => !SCHOOL_ONLY_PERMISSIONS.includes(p.name)).map((p) =>
    p.name === "students" ? { ...p, actions: ["view"] as const } : p
  ),
  { name: "subscription_requests", nameAr: "طلبات الاشتراك", actions: ["view", "update"] },
  { name: "ride_offers", nameAr: "عروض الرحلات", actions: ["view", "create"] },
  { name: "driver_wallets", nameAr: "محافظ السائقين", actions: ["view", "create"] },
];

/**
 * Paymob hosts. Constants on purpose: the server never calls a host supplied by
 * an admin (the payment method only holds credentials, never a base URL).
 */
export const PAYMOB_API_ORIGIN = "https://accept.paymob.com";
/** Unified Checkout page (Egypt region in Paymob's docs). */
export const PAYMOB_UNIFIED_CHECKOUT_PAGE = "https://eg.checkout.paymob.com/";
