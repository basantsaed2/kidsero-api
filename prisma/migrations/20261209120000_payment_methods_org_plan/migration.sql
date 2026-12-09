-- Contract v1.4: payment methods (section 11) and the parent payment flow
-- (manual receipt + approval, gateway callback). Additive only: existing payments
-- keep their rows and status values (the status enum only gains values), the new
-- columns are NULL on old rows. organizations.plan_id stays nullable (section 10:
-- organizations created before v1.4 have no plan until a PUT sets one).
-- AlterTable
ALTER TABLE `payments` ADD COLUMN `decided_at` DATETIME(3) NULL,
    ADD COLUMN `decided_by_admin_id` VARCHAR(191) NULL,
    ADD COLUMN `duration_days` INTEGER NULL,
    ADD COLUMN `includes_financial` BOOLEAN NULL,
    ADD COLUMN `includes_tracking` BOOLEAN NULL,
    ADD COLUMN `payment_method_id` VARCHAR(191) NULL,
    ADD COLUMN `plan_name` VARCHAR(191) NULL,
    ADD COLUMN `plan_name_ar` VARCHAR(191) NULL,
    ADD COLUMN `receipt` VARCHAR(255) NULL,
    ADD COLUMN `reject_reason` TEXT NULL,
    MODIFY `status` ENUM('pending', 'approved', 'rejected', 'processing', 'paid', 'failed', 'refunded') NOT NULL DEFAULT 'pending';

-- CreateTable
CREATE TABLE `payment_methods` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `name_ar` VARCHAR(191) NOT NULL,
    `logo` VARCHAR(191) NULL,
    `type` ENUM('manual', 'integration') NOT NULL,
    `is_active` BOOLEAN NOT NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `default_slot` BOOLEAN NULL,
    `environment` ENUM('test', 'live') NULL,
    `secret_key_encrypted` TEXT NULL,
    `hmac_encrypted` TEXT NULL,
    `public_key` VARCHAR(255) NULL,
    `integration_id` VARCHAR(64) NULL,
    `callback_url` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_methods_default_slot_key`(`default_slot`),
    INDEX `payment_methods_type_is_active_idx`(`type`, `is_active`),
    INDEX `payment_methods_is_active_created_at_idx`(`is_active`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `payments_payment_method_id_status_idx` ON `payments`(`payment_method_id`, `status`);

-- CreateIndex
CREATE INDEX `payments_purpose_status_created_at_idx` ON `payments`(`purpose`, `status`, `created_at`);

-- CreateIndex
CREATE INDEX `payments_decided_by_admin_id_idx` ON `payments`(`decided_by_admin_id`);

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_payment_method_id_fkey` FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_decided_by_admin_id_fkey` FOREIGN KEY (`decided_by_admin_id`) REFERENCES `admins`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

