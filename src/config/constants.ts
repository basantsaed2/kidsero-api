export const APP_TIMEZONE = "Africa/Cairo";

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
  { name: "vehicle_types", nameAr: "أنواع المركبات", actions: PERMISSION_ACTIONS },
  { name: "plans", nameAr: "الخطط", actions: PERMISSION_ACTIONS },
  { name: "settings", nameAr: "الإعدادات", actions: PERMISSION_ACTIONS },
  { name: "invoices", nameAr: "الفواتير", actions: ["view", "create"] },
  { name: "roles", nameAr: "الأدوار", actions: PERMISSION_ACTIONS },
  { name: "admins", nameAr: "المشرفون", actions: PERMISSION_ACTIONS },
  { name: "zones", nameAr: "المناطق", actions: PERMISSION_ACTIONS },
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
];
