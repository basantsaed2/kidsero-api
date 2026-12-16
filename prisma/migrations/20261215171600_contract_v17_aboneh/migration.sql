-- Contract v1.7 Aboneh (additive, existing rows kept). The last statement adds the
-- built-in organization type with code 'aboneh' (§19).

-- AlterTable
ALTER TABLE `drivers` ADD COLUMN `wallet_balance` DECIMAL(12, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `organizations` ADD COLUMN `billing_model` ENUM('fixed', 'percentage') NULL,
    ADD COLUMN `fixed_amount` DECIMAL(12, 2) NULL,
    ADD COLUMN `fixed_period` ENUM('monthly', 'annual') NULL,
    ADD COLUMN `percentage` DECIMAL(5, 2) NULL;

-- AlterTable
ALTER TABLE `parent_notifications` MODIFY `alert_type` ENUM('driverComing', 'arrived', 'stopUpdated', 'absent', 'arrivedHome', 'transferRequest', 'paymentApproved', 'paymentRejected', 'schoolBusRequest') NOT NULL;

-- AlterTable
ALTER TABLE `organization_types` ADD COLUMN `code` VARCHAR(32) NULL;

-- AlterTable
ALTER TABLE `trips` ADD COLUMN `price` DECIMAL(12, 2) NULL;

-- CreateTable
CREATE TABLE `aboneh_subscriptions` (
    `id` VARCHAR(191) NOT NULL,
    `organization_id` VARCHAR(191) NOT NULL,
    `student_id` VARCHAR(191) NOT NULL,
    `parent_id` VARCHAR(191) NOT NULL,
    `trip_id` VARCHAR(191) NULL,
    `ride_offer_id` VARCHAR(191) NULL,
    `driver_id` VARCHAR(191) NULL,
    `vehicle_id` VARCHAR(191) NULL,
    `status` ENUM('pending', 'accepted', 'rejected', 'canceled') NOT NULL DEFAULT 'pending',
    `price` DECIMAL(12, 2) NOT NULL,
    `fee_percentage` DECIMAL(5, 2) NULL,
    `platform_fee` DECIMAL(12, 2) NULL,
    `reject_reason` VARCHAR(500) NULL,
    `decided_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `aboneh_subscriptions_ride_offer_id_key`(`ride_offer_id`),
    INDEX `aboneh_subscriptions_organization_id_status_created_at_idx`(`organization_id`, `status`, `created_at`),
    INDEX `aboneh_subscriptions_student_id_status_idx`(`student_id`, `status`),
    INDEX `aboneh_subscriptions_parent_id_created_at_idx`(`parent_id`, `created_at`),
    INDEX `aboneh_subscriptions_trip_id_status_idx`(`trip_id`, `status`),
    INDEX `aboneh_subscriptions_driver_id_idx`(`driver_id`),
    INDEX `aboneh_subscriptions_vehicle_id_idx`(`vehicle_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ride_offers` (
    `id` VARCHAR(191) NOT NULL,
    `parent_id` VARCHAR(191) NOT NULL,
    `student_id` VARCHAR(191) NOT NULL,
    `pickup_address` VARCHAR(500) NOT NULL,
    `pickup_lat` DOUBLE NOT NULL,
    `pickup_lng` DOUBLE NOT NULL,
    `destination_address` VARCHAR(500) NOT NULL,
    `destination_lat` DOUBLE NOT NULL,
    `destination_lng` DOUBLE NOT NULL,
    `suggested_price` DECIMAL(12, 2) NOT NULL,
    `date` VARCHAR(191) NOT NULL,
    `time` VARCHAR(191) NOT NULL,
    `status` ENUM('open', 'accepted', 'closed') NOT NULL DEFAULT 'open',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ride_offers_parent_id_created_at_idx`(`parent_id`, `created_at`),
    INDEX `ride_offers_student_id_idx`(`student_id`),
    INDEX `ride_offers_status_date_idx`(`status`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ride_offer_replies` (
    `id` VARCHAR(191) NOT NULL,
    `offer_id` VARCHAR(191) NOT NULL,
    `organization_id` VARCHAR(191) NOT NULL,
    `driver_id` VARCHAR(191) NULL,
    `vehicle_id` VARCHAR(191) NULL,
    `price` DECIMAL(12, 2) NOT NULL,
    `note` VARCHAR(500) NULL,
    `status` ENUM('pending', 'accepted', 'declined', 'rejected') NOT NULL DEFAULT 'pending',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ride_offer_replies_organization_id_created_at_idx`(`organization_id`, `created_at`),
    INDEX `ride_offer_replies_driver_id_idx`(`driver_id`),
    INDEX `ride_offer_replies_vehicle_id_idx`(`vehicle_id`),
    UNIQUE INDEX `ride_offer_replies_offer_id_organization_id_key`(`offer_id`, `organization_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `school_bus_requests` (
    `id` VARCHAR(191) NOT NULL,
    `trip_id` VARCHAR(191) NOT NULL,
    `student_id` VARCHAR(191) NOT NULL,
    `pickup_point_id` VARCHAR(191) NULL,
    `status` ENUM('pending', 'accepted', 'rejected', 'canceled') NOT NULL DEFAULT 'pending',
    `decided_by_parent_id` VARCHAR(191) NULL,
    `decided_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `school_bus_requests_trip_id_status_idx`(`trip_id`, `status`),
    INDEX `school_bus_requests_student_id_status_idx`(`student_id`, `status`),
    INDEX `school_bus_requests_pickup_point_id_idx`(`pickup_point_id`),
    INDEX `school_bus_requests_decided_by_parent_id_idx`(`decided_by_parent_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `driver_wallet_transactions` (
    `id` VARCHAR(191) NOT NULL,
    `driver_id` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `note` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `driver_wallet_transactions_driver_id_created_at_idx`(`driver_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `organization_types_code_key` ON `organization_types`(`code`);

-- AddForeignKey
ALTER TABLE `aboneh_subscriptions` ADD CONSTRAINT `aboneh_subscriptions_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `aboneh_subscriptions` ADD CONSTRAINT `aboneh_subscriptions_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `aboneh_subscriptions` ADD CONSTRAINT `aboneh_subscriptions_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `parents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `aboneh_subscriptions` ADD CONSTRAINT `aboneh_subscriptions_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `aboneh_subscriptions` ADD CONSTRAINT `aboneh_subscriptions_ride_offer_id_fkey` FOREIGN KEY (`ride_offer_id`) REFERENCES `ride_offers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `aboneh_subscriptions` ADD CONSTRAINT `aboneh_subscriptions_driver_id_fkey` FOREIGN KEY (`driver_id`) REFERENCES `drivers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `aboneh_subscriptions` ADD CONSTRAINT `aboneh_subscriptions_vehicle_id_fkey` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ride_offers` ADD CONSTRAINT `ride_offers_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `parents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ride_offers` ADD CONSTRAINT `ride_offers_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ride_offer_replies` ADD CONSTRAINT `ride_offer_replies_offer_id_fkey` FOREIGN KEY (`offer_id`) REFERENCES `ride_offers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ride_offer_replies` ADD CONSTRAINT `ride_offer_replies_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ride_offer_replies` ADD CONSTRAINT `ride_offer_replies_driver_id_fkey` FOREIGN KEY (`driver_id`) REFERENCES `drivers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ride_offer_replies` ADD CONSTRAINT `ride_offer_replies_vehicle_id_fkey` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `school_bus_requests` ADD CONSTRAINT `school_bus_requests_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `school_bus_requests` ADD CONSTRAINT `school_bus_requests_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `school_bus_requests` ADD CONSTRAINT `school_bus_requests_pickup_point_id_fkey` FOREIGN KEY (`pickup_point_id`) REFERENCES `pickup_points`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `school_bus_requests` ADD CONSTRAINT `school_bus_requests_decided_by_parent_id_fkey` FOREIGN KEY (`decided_by_parent_id`) REFERENCES `parents`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `driver_wallet_transactions` ADD CONSTRAINT `driver_wallet_transactions_driver_id_fkey` FOREIGN KEY (`driver_id`) REFERENCES `drivers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


-- Built-in organization type (cannot be renamed or deleted)
INSERT INTO `organization_types` (`id`, `code`, `name`, `name_ar`, `created_at`, `updated_at`)
VALUES (UUID(), 'aboneh', 'Aboneh', 'أبونيه', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
