import { Request } from "express";
import { UnauthorizedError } from "../../../core/errors/app-error";
import { AuditActor } from "../../../modules/audit/audit.repository";

/** The department id and its organization always come from the JWT (verified against the database). */
export function getDepartment(req: Request): { departmentId: string; organizationId: string; actor: AuditActor } {
  if (!req.user?.id || req.user.panel !== "financial" || !req.user.organizationId) {
    throw new UnauthorizedError("Financial department context required");
  }
  return {
    departmentId: req.user.id,
    organizationId: req.user.organizationId,
    actor: { panel: "financial", id: req.user.id },
  };
}
