import { Prisma } from "@prisma/client";
import { FakeFinanceDb } from "./fake-finance-db";

const D = (v: string | number) => new Prisma.Decimal(v);

/**
 * Phase 3 fixture.
 * oA: dIn (not outsource), dOut (outsource). oB: dB.
 * dIn catalog: cDrinks → pJuice (vSmall 10.10, vLarge 15.00, vOff inactive),
 *              cSnacks → pChips (vChips 7.25), pOff (inactive product, vPOff 3).
 * dB catalog:  cB → pB (vB 4).
 * Students: s1 (oA, NFC-1, wallet 50.00, parents par1 Pro-financial + par2 none),
 *           s2 (oA, NFC-2, wallet 100.00, parent par3 tracking-only), s3 (oB, NFC-3, wallet 20.00, parent par4 Pro).
 */
export function seedFinance(db: FakeFinanceDb) {
  db.seed("Organization", [
    { id: "oA", name: "Future School", nameAr: "مدرسة المستقبل", status: "active" },
    { id: "oB", name: "Nile School", nameAr: "مدرسة النيل", status: "active" },
  ]);
  db.seed("FinancialDepartment", [
    { id: "dIn", organizationId: "oA", name: "Market", nameAr: "ماركت", phone: "+201000000001", password: "x", isOutsource: false },
    { id: "dOut", organizationId: "oA", name: "Cafe", nameAr: "كافيه", phone: "+201000000002", password: "x", isOutsource: true },
    { id: "dB", organizationId: "oB", name: "Nile Shop", nameAr: "متجر النيل", phone: "+201000000003", password: "x", isOutsource: false },
  ]);
  db.seed("ProductCategory", [
    { id: "cDrinks", departmentId: "dIn", name: "Drinks", nameAr: "مشروبات" },
    { id: "cSnacks", departmentId: "dIn", name: "Snacks", nameAr: "سناكس" },
    { id: "cB", departmentId: "dB", name: "Other", nameAr: "أخرى" },
  ]);
  db.seed("Product", [
    { id: "pJuice", departmentId: "dIn", categoryId: "cDrinks", name: "Juice", nameAr: "عصير", isActive: true },
    { id: "pChips", departmentId: "dIn", categoryId: "cSnacks", name: "Chips", nameAr: "شيبسي", isActive: true },
    { id: "pOff", departmentId: "dIn", categoryId: "cSnacks", name: "Old", nameAr: "قديم", isActive: false },
    { id: "pB", departmentId: "dB", categoryId: "cB", name: "Pen", nameAr: "قلم", isActive: true },
  ]);
  db.seed("ProductVariation", [
    { id: "vSmall", productId: "pJuice", name: "Small", nameAr: "صغير", price: D("10.10"), isActive: true },
    { id: "vLarge", productId: "pJuice", name: "Large", nameAr: "كبير", price: D("15.00"), isActive: true },
    { id: "vOff", productId: "pJuice", name: "Old size", nameAr: "حجم قديم", price: D("5.00"), isActive: false },
    { id: "vChips", productId: "pChips", name: "Bag", nameAr: "كيس", price: D("7.25"), isActive: true },
    { id: "vPOff", productId: "pOff", name: "One", nameAr: "واحد", price: D("3.00"), isActive: true },
    { id: "vB", productId: "pB", name: "Blue", nameAr: "أزرق", price: D("4.00"), isActive: true },
  ]);
  db.seed("Student", [
    { id: "s1", organizationId: "oA", name: "Ahmed", studentCode: "STU-0001", braceletNfcId: "NFC-1", walletBalance: D("50.00") },
    { id: "s2", organizationId: "oA", name: "Mona", studentCode: "STU-0002", braceletNfcId: "NFC-2", walletBalance: D("100.00") },
    { id: "s3", organizationId: "oB", name: "Omar", studentCode: "STU-0003", braceletNfcId: "NFC-3", walletBalance: D("20.00") },
  ]);
  // Opening balances come from charges, so the ledgers reconcile.
  db.seed("WalletTransaction", [
    { studentId: "s1", type: "charge", amount: D("50.00"), paymentId: "pay-s1" },
    { studentId: "s2", type: "charge", amount: D("100.00"), paymentId: "pay-s2" },
    { studentId: "s3", type: "charge", amount: D("20.00"), paymentId: "pay-s3" },
  ]);
  db.seed("Parent", [
    { id: "par1", name: "Pro Parent", phone: "+2011" },
    { id: "par2", name: "Free Parent", phone: "+2012" },
    { id: "par3", name: "Tracking Parent", phone: "+2013" },
    { id: "par4", name: "Nile Parent", phone: "+2014" },
  ]);
  db.seed("ParentStudent", [
    { parentId: "par1", studentId: "s1" },
    { parentId: "par2", studentId: "s1" },
    { parentId: "par3", studentId: "s2" },
    { parentId: "par4", studentId: "s3" },
  ]);
  const sub = (parentId: string, includesFinancial: boolean, includesTracking: boolean) => ({
    parentId,
    status: "active",
    includesFinancial,
    includesTracking,
    startDate: "2026-01-01",
    endDate: "2999-12-31",
  });
  db.seed("ParentSubscription", [sub("par1", true, true), sub("par3", false, true), sub("par4", true, false)]);
}

export const money = (v: unknown) => new Prisma.Decimal(v as Prisma.Decimal.Value).toFixed(2);
