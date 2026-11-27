import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/prisma/client";
import { DEFAULT_SETTINGS } from "../src/config/constants";

async function main() {
  const superAdminEmail = process.env.SEED_SUPERADMIN_EMAIL || "admin@kidsero.com";
  const superAdminPassword = process.env.SEED_SUPERADMIN_PASSWORD || "123456";
  const superAdminName = process.env.SEED_SUPERADMIN_NAME || "Super Admin";

  // 1. Idempotent Super Admin role (organizationId = null, empty permissions = full access)
  let superAdminRole = await prisma.role.findFirst({
    where: { organizationId: null, name: "Super Admin" },
  });

  if (!superAdminRole) {
    superAdminRole = await prisma.role.create({
      data: {
        organizationId: null,
        name: "Super Admin",
        nameAr: "مدير النظام",
      },
    });
  }

  // 2. Idempotent first Super Admin user
  const existingAdmin = await prisma.admin.findUnique({
    where: { email: superAdminEmail },
  });

  if (!existingAdmin) {
    const hashedPassword = await bcrypt.hash(superAdminPassword, 10);
    await prisma.admin.create({
      data: {
        organizationId: null,
        name: superAdminName,
        email: superAdminEmail,
        password: hashedPassword,
        roleId: superAdminRole.id,
      },
    });
  }

  // 3. Idempotent initial Settings singleton row
  const existingSettings = await prisma.settings.findFirst();
  if (!existingSettings) {
    await prisma.settings.create({
      data: {
        cuttingDate: DEFAULT_SETTINGS.cuttingDate,
        dueDuration: DEFAULT_SETTINGS.dueDuration,
        collectDate: DEFAULT_SETTINGS.collectDate,
      },
    });
  }

  console.log("Seed completed successfully.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
