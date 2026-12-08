import { z } from "zod";

const optionalId = z.string().trim().min(1).nullable().optional();

/** POST /api/parents/blocks (contract v1.3 §9.4): exactly one of categoryId / productId. */
export const createBlockSchema = z
  .object({
    studentId: z.string({ error: "studentId is required" }).trim().min(1, "studentId is required"),
    categoryId: optionalId,
    productId: optionalId,
  })
  .strict()
  .refine((v) => !!v.categoryId !== !!v.productId, {
    message: "Send either categoryId or productId, and the other as null",
    path: ["categoryId"],
  });

/** GET /api/parents/blocks (§9.4). */
export const blockListQuerySchema = z.object({
  studentId: z.string({ error: "studentId is required" }).trim().min(1, "studentId is required"),
});

export type CreateBlockInput = z.infer<typeof createBlockSchema>;
