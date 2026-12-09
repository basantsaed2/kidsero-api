-- AlterTable
ALTER TABLE `parent_notifications` ADD COLUMN `reference_id` VARCHAR(36) NULL,
    MODIFY `run_id` VARCHAR(191) NULL,
    MODIFY `trip_id` VARCHAR(191) NULL,
    MODIFY `pickup_point_id` VARCHAR(191) NULL,
    MODIFY `alert_type` ENUM('driverComing', 'arrived', 'stopUpdated', 'absent', 'arrivedHome', 'transferRequest') NOT NULL;

-- AlterTable
ALTER TABLE `trip_run_pickup_points` ADD COLUMN `boarding_saved_at` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `trip_attendances` (
    `id` VARCHAR(191) NOT NULL,
    `run_id` VARCHAR(191) NOT NULL,
    `student_id` VARCHAR(191) NOT NULL,
    `pickup_point_id` VARCHAR(191) NULL,
    `status` ENUM('boarded', 'absent', 'toBeDropped', 'arrivedHome', 'notRiding') NOT NULL,
    `marked_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `trip_attendances_student_id_marked_at_idx`(`student_id`, `marked_at`),
    INDEX `trip_attendances_pickup_point_id_idx`(`pickup_point_id`),
    UNIQUE INDEX `trip_attendances_run_id_student_id_key`(`run_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `student_transfer_requests` (
    `id` VARCHAR(191) NOT NULL,
    `student_id` VARCHAR(191) NOT NULL,
    `from_organization_id` VARCHAR(191) NULL,
    `to_organization_id` VARCHAR(191) NOT NULL,
    `grade` VARCHAR(191) NOT NULL,
    `classroom` VARCHAR(191) NOT NULL,
    `zone_id` VARCHAR(191) NULL,
    `status` ENUM('pending', 'accepted', 'rejected', 'canceled') NOT NULL DEFAULT 'pending',
    `decided_by_parent_id` VARCHAR(191) NULL,
    `decided_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `student_transfer_requests_to_organization_id_status_created__idx`(`to_organization_id`, `status`, `created_at`),
    INDEX `student_transfer_requests_student_id_status_idx`(`student_id`, `status`),
    INDEX `student_transfer_requests_from_organization_id_idx`(`from_organization_id`),
    INDEX `student_transfer_requests_zone_id_idx`(`zone_id`),
    INDEX `student_transfer_requests_decided_by_parent_id_idx`(`decided_by_parent_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `parent_notifications_run_id_idx` ON `parent_notifications`(`run_id`);

-- CreateIndex
CREATE INDEX `parent_notifications_trip_id_idx` ON `parent_notifications`(`trip_id`);

-- CreateIndex
CREATE INDEX `parent_notifications_pickup_point_id_idx` ON `parent_notifications`(`pickup_point_id`);

-- AddForeignKey
ALTER TABLE `trip_attendances` ADD CONSTRAINT `trip_attendances_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `trip_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_attendances` ADD CONSTRAINT `trip_attendances_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trip_attendances` ADD CONSTRAINT `trip_attendances_pickup_point_id_fkey` FOREIGN KEY (`pickup_point_id`) REFERENCES `pickup_points`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_transfer_requests` ADD CONSTRAINT `student_transfer_requests_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_transfer_requests` ADD CONSTRAINT `student_transfer_requests_from_organization_id_fkey` FOREIGN KEY (`from_organization_id`) REFERENCES `organizations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_transfer_requests` ADD CONSTRAINT `student_transfer_requests_to_organization_id_fkey` FOREIGN KEY (`to_organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_transfer_requests` ADD CONSTRAINT `student_transfer_requests_zone_id_fkey` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_transfer_requests` ADD CONSTRAINT `student_transfer_requests_decided_by_parent_id_fkey` FOREIGN KEY (`decided_by_parent_id`) REFERENCES `parents`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

