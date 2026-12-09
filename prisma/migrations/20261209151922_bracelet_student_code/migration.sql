-- Contract v1.5 §12: bracelet payment uses the student's studentCode, so the
-- separate bracelet id is removed. Only this column and its unique index are
-- dropped; every other student value (code, wallet balance, placement) is kept.
-- Bracelets that were programmed with an old braceletNfcId must be reprogrammed
-- with the student's studentCode.

-- DropIndex
DROP INDEX `students_bracelet_nfc_id_key` ON `students`;

-- AlterTable
ALTER TABLE `students` DROP COLUMN `bracelet_nfc_id`;
