import { z } from "zod";

/** GET /api/parents/departments/{id}/products (contract v1.3 §9.3). */
export const parentProductsQuerySchema = z.object({
  studentId: z.string({ error: "studentId is required" }).trim().min(1, "studentId is required"),
  categoryId: z.string().trim().min(1).optional(),
});

export type ParentProductsQuery = z.infer<typeof parentProductsQuerySchema>;
