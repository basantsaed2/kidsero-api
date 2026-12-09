-- Contract v1.4 decisions: parent notifications for manual payment decisions
-- (paymentApproved / paymentRejected, extension). A payment notification has
-- no student, so parent_notifications.student_id becomes nullable. Additive:
-- existing rows and the student foreign key (ON DELETE CASCADE) are unchanged.

-- AlterTable
ALTER TABLE `parent_notifications` MODIFY `student_id` VARCHAR(191) NULL,
    MODIFY `alert_type` ENUM('driverComing', 'arrived', 'stopUpdated', 'absent', 'arrivedHome', 'transferRequest', 'paymentApproved', 'paymentRejected') NOT NULL;
