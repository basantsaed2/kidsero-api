import { z } from "zod";
import { fileUploadSchema } from "../../core/utils/file-storage";
import { positiveMoneySchema } from "../../core/utils/money";

const listBase = {
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().optional(),
};

/** Contract v1.3 §8.3. */
export const categoryListQuerySchema = z.object(listBase);
export const createCategorySchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
});
export const updateCategorySchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
});

/** Contract v1.3 §8.4: filters categoryId, isActive. */
export const productListQuerySchema = z.object({
  ...listBase,
  categoryId: z.string().trim().min(1).optional(),
  isActive: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});

const variationSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1, "Variation name is required"),
  nameAr: z.string().trim().min(1, "Variation Arabic name is required"),
  price: positiveMoneySchema("Price"),
  isActive: z.boolean({ error: "isActive must be a boolean" }),
});

const uniqueVariationIds = (vs: Array<{ id?: string | undefined }>) => {
  const ids = vs.map((v) => v.id).filter((id): id is string => !!id);
  return new Set(ids).size === ids.length;
};

const variationsSchema = z
  .array(variationSchema)
  .min(1, "At least one variation is required")
  .max(50, "At most 50 variations")
  .refine(uniqueVariationIds, "A variation id is repeated");

export const createProductSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  nameAr: z.string().trim().min(1, "Arabic name is required"),
  categoryId: z.string().trim().min(1, "categoryId is required"),
  isActive: z.boolean({ error: "isActive must be a boolean" }),
  image: fileUploadSchema.nullable().optional(),
  variations: variationsSchema,
});

/**
 * PUT (partial, §0.4). When `variations` is sent: with id → update, without id
 * → create, omitted → delete (409 if it was sold). When not sent: unchanged.
 */
export const updateProductSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  nameAr: z.string().trim().min(1, "Arabic name cannot be empty").optional(),
  categoryId: z.string().trim().min(1, "categoryId cannot be empty").optional(),
  isActive: z.boolean({ error: "isActive must be a boolean" }).optional(),
  image: fileUploadSchema.nullable().optional(),
  variations: variationsSchema.optional(),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type ProductListQuery = z.infer<typeof productListQuerySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
