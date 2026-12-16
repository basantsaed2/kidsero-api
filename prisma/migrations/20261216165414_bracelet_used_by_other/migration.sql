-- Contract §8.5: POST /api/financial/pay/reject alerts the linked parents. Additive.
ALTER TABLE `parent_notifications` MODIFY `alert_type` ENUM('driverComing', 'arrived', 'stopUpdated', 'absent', 'arrivedHome', 'transferRequest', 'paymentApproved', 'paymentRejected', 'schoolBusRequest', 'braceletUsedByOther') NOT NULL;
