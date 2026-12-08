-- CreateTable
CREATE TABLE `idempotency_keys` (
    `id` VARCHAR(191) NOT NULL,
    `scope` VARCHAR(100) NOT NULL,
    `key` VARCHAR(128) NOT NULL,
    `endpoint` VARCHAR(255) NOT NULL,
    `request_hash` CHAR(64) NOT NULL,
    `response_status` INTEGER NULL,
    `response_body` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `idempotency_keys_expires_at_idx`(`expires_at`),
    UNIQUE INDEX `idempotency_keys_scope_key_key`(`scope`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `parent_plans` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `name_ar` VARCHAR(191) NOT NULL,
    `description` TEXT NOT NULL,
    `description_ar` TEXT NOT NULL,
    `price` DECIMAL(12, 2) NOT NULL,
    `duration_days` INTEGER NOT NULL,
    `includes_financial` BOOLEAN NOT NULL,
    `includes_tracking` BOOLEAN NOT NULL,
    `status` ENUM('active', 'inActive') NOT NULL DEFAULT 'active',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `parent_plans_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `parent_subscriptions` (
    `id` VARCHAR(191) NOT NULL,
    `parent_id` VARCHAR(191) NOT NULL,
    `parent_plan_id` VARCHAR(191) NULL,
    `payment_id` VARCHAR(191) NOT NULL,
    `plan_name` VARCHAR(191) NOT NULL,
    `plan_name_ar` VARCHAR(191) NOT NULL,
    `price` DECIMAL(12, 2) NOT NULL,
    `duration_days` INTEGER NOT NULL,
    `includes_financial` BOOLEAN NOT NULL,
    `includes_tracking` BOOLEAN NOT NULL,
    `status` ENUM('active', 'canceled') NOT NULL DEFAULT 'active',
    `start_date` VARCHAR(10) NOT NULL,
    `end_date` VARCHAR(10) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `parent_subscriptions_payment_id_key`(`payment_id`),
    INDEX `parent_subscriptions_parent_id_status_end_date_idx`(`parent_id`, `status`, `end_date`),
    INDEX `parent_subscriptions_parent_plan_id_status_end_date_idx`(`parent_plan_id`, `status`, `end_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` VARCHAR(191) NOT NULL,
    `parent_id` VARCHAR(191) NOT NULL,
    `purpose` ENUM('subscription', 'wallet') NOT NULL,
    `parent_plan_id` VARCHAR(191) NULL,
    `student_id` VARCHAR(191) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `currency` VARCHAR(3) NOT NULL DEFAULT 'EGP',
    `status` ENUM('pending', 'paid', 'failed', 'refunded') NOT NULL DEFAULT 'pending',
    `paymob_transaction_id` VARCHAR(64) NULL,
    `paymob_order_id` VARCHAR(64) NULL,
    `claimed_at` DATETIME(3) NULL,
    `claimed_ref` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `paid_at` DATETIME(3) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payments_paymob_transaction_id_key`(`paymob_transaction_id`),
    INDEX `payments_parent_id_status_idx`(`parent_id`, `status`),
    INDEX `payments_paymob_order_id_idx`(`paymob_order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `parent_subscriptions` ADD CONSTRAINT `parent_subscriptions_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `parents`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `parent_subscriptions` ADD CONSTRAINT `parent_subscriptions_parent_plan_id_fkey` FOREIGN KEY (`parent_plan_id`) REFERENCES `parent_plans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `parent_subscriptions` ADD CONSTRAINT `parent_subscriptions_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `parents`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_parent_plan_id_fkey` FOREIGN KEY (`parent_plan_id`) REFERENCES `parent_plans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

