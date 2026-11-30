-- v1.2 Pickup-point tracking migration
-- Adds: PickupPointStatus and AlertType enums, trip_students.pickup_point_id,
--       trip_run_pickup_points, trip_alerts, trip_alert_students

-- New enums
ALTER TABLE `trip_students` ADD COLUMN `pickup_point_id` VARCHAR(191) NULL;
ALTER TABLE `trip_students` ADD CONSTRAINT `trip_students_pickup_point_id_fkey`
  FOREIGN KEY (`pickup_point_id`) REFERENCES `pickup_points`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX `trip_students_pickup_point_id_idx` ON `trip_students`(`pickup_point_id`);

-- CreateTable: trip_run_pickup_points
CREATE TABLE `trip_run_pickup_points` (
    `id`              VARCHAR(191) NOT NULL,
    `run_id`          VARCHAR(191) NOT NULL,
    `pickup_point_id` VARCHAR(191) NOT NULL,
    `order`           INTEGER NOT NULL,
    `status`          ENUM('pending','approaching','arrived','completed') NOT NULL DEFAULT 'pending',
    `arrived_at`      DATETIME(3) NULL,
    `completed_at`    DATETIME(3) NULL,

    UNIQUE INDEX `trip_run_pickup_points_run_id_pickup_point_id_key`(`run_id`, `pickup_point_id`),
    UNIQUE INDEX `trip_run_pickup_points_run_id_order_key`(`run_id`, `order`),
    INDEX `trip_run_pickup_points_run_id_status_idx`(`run_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `trip_run_pickup_points` ADD CONSTRAINT `trip_run_pickup_points_run_id_fkey`
  FOREIGN KEY (`run_id`) REFERENCES `trip_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `trip_run_pickup_points` ADD CONSTRAINT `trip_run_pickup_points_pickup_point_id_fkey`
  FOREIGN KEY (`pickup_point_id`) REFERENCES `pickup_points`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateTable: trip_alerts
CREATE TABLE `trip_alerts` (
    `id`              VARCHAR(191) NOT NULL,
    `run_id`          VARCHAR(191) NOT NULL,
    `trip_id`         VARCHAR(191) NOT NULL,
    `pickup_point_id` VARCHAR(191) NOT NULL,
    `alert_type`      ENUM('approaching','arrived') NOT NULL,
    `created_at`      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `trip_alerts_run_id_created_at_idx`(`run_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `trip_alerts` ADD CONSTRAINT `trip_alerts_run_id_fkey`
  FOREIGN KEY (`run_id`) REFERENCES `trip_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `trip_alerts` ADD CONSTRAINT `trip_alerts_trip_id_fkey`
  FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `trip_alerts` ADD CONSTRAINT `trip_alerts_pickup_point_id_fkey`
  FOREIGN KEY (`pickup_point_id`) REFERENCES `pickup_points`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateTable: trip_alert_students
CREATE TABLE `trip_alert_students` (
    `id`         VARCHAR(191) NOT NULL,
    `alert_id`   VARCHAR(191) NOT NULL,
    `student_id` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `trip_alert_students_alert_id_student_id_key`(`alert_id`, `student_id`),
    INDEX `trip_alert_students_alert_id_idx`(`alert_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `trip_alert_students` ADD CONSTRAINT `trip_alert_students_alert_id_fkey`
  FOREIGN KEY (`alert_id`) REFERENCES `trip_alerts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `trip_alert_students` ADD CONSTRAINT `trip_alert_students_student_id_fkey`
  FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
