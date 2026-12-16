import type { importRowSchemas } from "./imports.schema";

export type ImportResource = keyof typeof importRowSchemas;

/** Lists a cell can be chosen from; the sheet shows names, the API stores ids. */
export type OptionSource = "countries" | "cities" | "orgTypes" | "plans" | "zones" | "roles" | "vehicleTypes";

export interface ImportColumn {
  /** The API key: the header of the column in the sheet. */
  key: string;
  type: "text" | "number" | "integer" | "date" | "boolean" | "choice" | "select";
  label: string;
  labelAr: string;
  required: boolean;
  example: string;
  /** type choice */
  choices?: readonly string[];
  /** type select */
  source?: OptionSource;
  /** type select: the column that narrows the list (it must come first). */
  dependsOn?: string;
  hint?: string;
  hintAr?: string;
  min?: number;
  max?: number;
}

type Extra = Partial<Omit<ImportColumn, "key" | "type" | "label" | "labelAr" | "example">>;

const column =
  (type: ImportColumn["type"]) =>
  (key: string, label: string, labelAr: string, example: string, extra: Extra = {}): ImportColumn => ({
    key,
    type,
    label,
    labelAr,
    example,
    required: true,
    ...extra,
  });

const text = column("text");
const number = column("number");
const integer = column("integer");
const date = column("date");
const boolean = column("boolean");
const choice = column("choice");
const select = column("select");

const optional = { required: false };
const withCountryCode = { hint: "With the country code", hintAr: "مع كود الدولة" };
const name = text("name", "Name", "الاسم", "Ahmed Ali");
const nameEn = (example: string) => text("name", "Name (English)", "الاسم بالإنجليزية", example);
const nameAr = (example: string) => text("nameAr", "Name (Arabic)", "الاسم بالعربية", example);
const email = text("email", "Email", "البريد الإلكتروني", "name@example.com", {
  hint: "Must not be used by another account",
  hintAr: "يجب ألا يكون مستخدمًا في حساب آخر",
});
const phone = text("phone", "Phone", "رقم الهاتف", "+201000000000", withCountryCode);
const password = text("password", "Password", "كلمة المرور", "Pass1234", {
  hint: "At least 6 characters",
  hintAr: "6 أحرف على الأقل",
});
const nationalId = text("nationalId", "National ID", "الرقم القومي", "29901010000000");
const licenseExpiryDate = date("licenseExpiryDate", "License expiry date", "تاريخ انتهاء الرخصة", "2028-01-31");
const zoneId = select("zoneId", "Zone", "المنطقة", "", { source: "zones" });
const roleId = select("roleId", "Role", "الدور", "", { source: "roles" });
const countryId = select("countryId", "Country", "الدولة", "", { source: "countries" });
const status = choice("status", "Status", "الحالة", "active", { choices: ["active", "inActive"] });

/** The sheet of every importable resource. Keys and required flags match importRowSchemas (tested). */
export const importColumns: Record<ImportResource, readonly ImportColumn[]> = {
  students: [
    name,
    text("grade", "Grade", "الصف", "G5"),
    text("classroom", "Classroom", "الفصل", "A"),
    zoneId,
    text("parentNum", "Parent phone", "رقم ولي الأمر", "+201222222222", withCountryCode),
  ],
  drivers: [name, phone, password, nationalId, licenseExpiryDate],
  coordinators: [name, phone, password, nationalId],
  vehicles: [
    text("busNum", "Bus number", "رقم الحافلة", "12"),
    text("plateNum", "Plate number", "رقم اللوحة", "ABC 123"),
    integer("maxSeats", "Number of seats", "عدد المقاعد", "20", { min: 1 }),
    licenseExpiryDate,
    select("vehicleTypeId", "Vehicle type", "نوع المركبة", "", { source: "vehicleTypes" }),
  ],
  pickupPoints: [
    text("pickupPointName", "Pickup point (English)", "نقطة التجمع بالإنجليزية", "Main Gate"),
    text("pickupPointNameAr", "Pickup point (Arabic)", "نقطة التجمع بالعربية", "البوابة الرئيسية", optional),
    text("address", "Address (English)", "العنوان بالإنجليزية", "12 Street, Nasr City"),
    text("addressAr", "Address (Arabic)", "العنوان بالعربية", "12 شارع، مدينة نصر", optional),
    number("lat", "Latitude", "خط العرض", "30.0561", { min: -90, max: 90 }),
    number("lng", "Longitude", "خط الطول", "31.3301", { min: -180, max: 180 }),
    zoneId,
  ],
  admins: [name, email, password, roleId],
  countries: [nameEn("Egypt"), nameAr("مصر")],
  cities: [nameEn("Cairo"), nameAr("القاهرة"), countryId],
  orgTypes: [nameEn("School"), nameAr("مدرسة")],
  vehicleTypes: [
    nameEn("Mini Bus"),
    nameAr("ميني باص"),
    integer("capacity", "Capacity", "السعة", "20", { min: 1 }),
    status,
  ],
  organizations: [
    nameEn("Future School"),
    nameAr("مدرسة المستقبل"),
    email,
    phone,
    text("address", "Address (English)", "العنوان بالإنجليزية", "12 Street"),
    text("addressAr", "Address (Arabic)", "العنوان بالعربية", "12 شارع"),
    password,
    countryId,
    select("cityId", "City", "المدينة", "", {
      source: "cities",
      dependsOn: "countryId",
      hint: "Choose the country first",
      hintAr: "اختر الدولة أولًا",
    }),
    select("orgTypeId", "Organization type", "نوع المؤسسة", "", { source: "orgTypes" }),
    select("planId", "Plan", "الخطة", "", { source: "plans" }),
    boolean("orgCollectCash", "Collects cash", "تحصيل نقدي", "false"),
    status,
    date("cuttingDate", "Cutting date", "تاريخ القطع", "2027-01-31", optional),
    integer("dueDuration", "Due duration (days)", "مدة الاستحقاق بالأيام", "10", { ...optional, min: 0 }),
    date("collectDate", "Collect date", "تاريخ التحصيل", "2027-02-10", optional),
  ],
};
