import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { RoleSchema } from '../common/roles.js';

export const LoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(256),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserSchema = z.object({
  id: UuidSchema,
  email: z.string().email(),
  fullName: z.string(),
  roles: z.array(RoleSchema),
  hasGlobalWarehouseAccess: z.boolean(),
  warehouseIds: z.array(UuidSchema),
  storeIds: z.array(UuidSchema).optional(),
  clientIds: z.array(UuidSchema).optional(),
  sellerIds: z.array(UuidSchema).optional(),
  principalType: z.enum(['staff', 'seller', 'buyer', 'rider']).optional(),
  mustChangePassword: z.boolean().optional(),
  employeeId: z.string().nullable().optional(),
  department: z.string().nullable().optional(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const OtpRequestSchema = z.object({
  phone: z.string().trim().min(8).max(20),
  role: z.enum(['buyer', 'rider']).default('buyer'),
});
export type OtpRequest = z.infer<typeof OtpRequestSchema>;

export const OtpVerifyRequestSchema = z.object({
  phone: z.string().trim().min(8).max(20),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits'),
  role: z.enum(['buyer', 'rider']).default('buyer'),
  deviceLabel: z.string().trim().max(120).optional(),
  platform: z.enum(['android', 'ios', 'web', 'handheld']).default('android'),
  pushToken: z.string().trim().max(512).optional(),
});
export type OtpVerifyRequest = z.infer<typeof OtpVerifyRequestSchema>;

export const RefreshTokenRequestSchema = z.object({
  refreshToken: z.string().trim().min(16).max(512),
});
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequestSchema>;

export const OtpTokenDataSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresInSeconds: z.number().int().positive(),
  subjectId: UuidSchema,
  role: z.enum(['buyer', 'rider']),
});
export type OtpTokenData = z.infer<typeof OtpTokenDataSchema>;

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().email(),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z.string().min(8).max(128),
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(8).max(128),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const AcceptInviteRequestSchema = z.object({
  token: z.string().trim().min(16).max(256),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120).optional(),
});
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>;

export const AuthSessionDataSchema = z.object({
  user: AuthUserSchema,
  csrfToken: z.string(),
  expiresAt: IsoTimestampSchema,
  bearerToken: z.string().optional(),
});
export type AuthSessionData = z.infer<typeof AuthSessionDataSchema>;

export const AuthSessionResponseSchema = createApiSuccessSchema(AuthSessionDataSchema);
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;
