-- CreateIndex
CREATE INDEX `students_organization_id_grade_classroom_idx` ON `students`(`organization_id`, `grade`, `classroom`);

-- CreateIndex
CREATE INDEX `trips_organization_id_ride_type_idx` ON `trips`(`organization_id`, `ride_type`);

-- CreateIndex
CREATE INDEX `trips_organization_id_start_date_idx` ON `trips`(`organization_id`, `start_date`);

-- CreateIndex
CREATE INDEX `vehicle_types_status_idx` ON `vehicle_types`(`status`);

-- AddIndex: add an explicit named index on student_id.
-- Note: we do NOT drop the FK-backing index `trip_students_student_id_fkey` because
-- MySQL forbids dropping an index that is the sole backing index for an FK constraint.
-- MySQL will use whichever index is most efficient; both coexist safely.
CREATE INDEX IF NOT EXISTS `trip_students_student_id_idx` ON `trip_students`(`student_id`);
