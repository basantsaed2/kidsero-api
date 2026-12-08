/** Socket.IO room names (contract v1.3 §0.10). */
export const organizationRoom = (organizationId: string) => `organization:${organizationId}`;
export const parentRoom = (parentId: string) => `parent:${parentId}`;
/** Internal: every socket of one token (jti), so a logout can disconnect them. */
export const sessionRoom = (jti: string) => `session:${jti}`;
/**
 * Internal: every socket bound to an organization (its users, whatever their
 * permissions, and its drivers), so a deactivation can disconnect them.
 */
export const organizationMembersRoom = (organizationId: string) => `org-members:${organizationId}`;
/** Internal: every socket of one account, for the per-user socket cap. */
export const userRoom = (panel: string, userId: string) => `user:${panel}:${userId}`;
