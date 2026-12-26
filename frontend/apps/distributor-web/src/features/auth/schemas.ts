import { z } from 'zod';

/** Zod messages are i18n keys, translated when rendered. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const emailField = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .max(254, 'validation.email')
  .regex(EMAIL, 'validation.email');

export const newPasswordField = z
  .string()
  .min(1, 'validation.required')
  .min(10, 'validation.passwordMin')
  .max(200, 'validation.passwordMin');

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, 'validation.required').max(200),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const forgotSchema = z.object({ email: emailField });
export type ForgotValues = z.infer<typeof forgotSchema>;

export const resetSchema = z
  .object({ newPassword: newPasswordField, confirmPassword: z.string() })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: 'validation.passwordMatch',
    path: ['confirmPassword'],
  });
export type ResetValues = z.infer<typeof resetSchema>;
