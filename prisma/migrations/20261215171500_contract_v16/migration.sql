-- Contract v1.6 (additive, existing rows kept):
-- §15 an imported vehicle has no license image until it is edited;
-- §16 parent alternative phone; §17 daily purchase limit and stored rejected
-- purchases (every existing purchase is accepted); §18 invoice note.

-- AlterTable
ALTER TABLE `invoices` ADD COLUMN `note` VARCHAR(1000) NULL;

-- AlterTable
ALTER TABLE `parents` ADD COLUMN `alternative_phone` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `purchases` ADD COLUMN `reject_reason` VARCHAR(100) NULL,
    ADD COLUMN `status` ENUM('accepted', 'rejected') NOT NULL DEFAULT 'accepted';

-- AlterTable
ALTER TABLE `students` ADD COLUMN `daily_purchase_limit` DECIMAL(12, 2) NULL;

-- AlterTable
ALTER TABLE `vehicles` MODIFY `license_image` VARCHAR(191) NULL;
