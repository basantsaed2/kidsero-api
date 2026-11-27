import { z } from "zod";

export const emailLoginSchema = z.object({
  email: z.string().trim().email("Email is invalid"),
  password: z.string().min(1, "Password is required"),
});

export const driverLoginSchema = z.object({
  phone: z.string().trim().min(1, "Phone is required"),
  password: z.string().min(1, "Password is required"),
});

export type EmailLoginInput = z.infer<typeof emailLoginSchema>;
export type DriverLoginInput = z.infer<typeof driverLoginSchema>;
