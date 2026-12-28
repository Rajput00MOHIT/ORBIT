import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { createPaginatedResponseSchema, PaginationQuerySchema } from '../common/pagination.js';
import { RoleSchema } from '../common/roles.js';

export const GovernanceReasonSchema = z
  .string({ required_error: 'Reason is required' })
  .trim()
  .min(10, 'Reason must be at least 10 characters.');

export const AdminDashboardSchema = z.object({
  storesByStatus: z.record(z.string(), z.number().int().nonnegative()),
  sellersByStatus: z.record(z.string(), z.number().int().nonnegative()),
  totalBuyers: z.number().int().nonnegative(),
  activeBuyers: z.number().int().nonnegative(),
  blockedBuyers: z.number().int().nonnegative(),
  todaysOrders: z.number().int().nonnegative(),
  todaysGmvInr: z.number().nonnegative(),
  commissionEarnedInr: z.number().nonnegative(),
  ordersByStatus: z.record(z.string(), z.number().int().nonnegative()),
  slaCompliancePct: z.number().min(0).max(100),
  alerts: z.array(
    z.object({
      id: z.string(),
      severity: z.enum(['info', 'warning', 'critical']),
      category: z.enum(['store_paused', 'low_stock', 'sla_breach', 'governance']),
      title: z.string(),
      message: z.string(),
      entityId: z.string().nullable().optional(),
      createdAt: IsoTimestampSchema,
    }),
  ),
});
export type AdminDashboard = z.infer<typeof AdminDashboardSchema>;
export const AdminDashboardResponseSchema = createApiSuccessSchema(AdminDashboardSchema);

export const MdaUserSchema = z.object({
  id: UuidSchema,
  email: z.string().email(),
  fullName: z.string(),
  isActive: z.boolean(),
  isReadOnly: z.boolean(),
  assignedCities: z.array(z.string()),
  mustChangePassword: z.boolean(),
  lastLoginAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type MdaUser = z.infer<typeof MdaUserSchema>;
export const MdaListResponseSchema = createPaginatedResponseSchema(MdaUserSchema);

export const CreateMdaInputSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(2).max(120),
  assignedCities: z.array(z.string().trim().min(2).max(32)).default([]),
  isReadOnly: z.boolean().default(false),
  onboardingMode: z.enum(['invite', 'temporary_password']).default('invite'),
  temporaryPassword: z.string().min(8).max(128).optional(),
});
export type CreateMdaInput = z.infer<typeof CreateMdaInputSchema>;

export const UpdateMdaInputSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  assignedCities: z.array(z.string().trim().min(2).max(32)).optional(),
  isActive: z.boolean().optional(),
  isReadOnly: z.boolean().optional(),
});
export type UpdateMdaInput = z.infer<typeof UpdateMdaInputSchema>;

export const AdminSellerSummarySchema = z.object({
  id: UuidSchema,
  code: z.string(),
  legalName: z.string(),
  displayName: z.string(),
  status: z.string(),
  billingEmail: z.string(),
  city: z.string().nullable().optional(),
  governanceReason: z.string().nullable().optional(),
  productCount: z.number().int().nonnegative(),
  storeCount: z.number().int().nonnegative(),
  contractCount: z.number().int().nonnegative(),
  totalSalesInr: z.number().nonnegative(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type AdminSellerSummary = z.infer<typeof AdminSellerSummarySchema>;
export const AdminSellerListResponseSchema = createPaginatedResponseSchema(AdminSellerSummarySchema);

export const AdminSellerDetailSchema = AdminSellerSummarySchema.extend({
  billingAddress: z.string(),
  taxIdentifier: z.string().nullable(),
  contacts: z.array(
    z.object({
      id: UuidSchema,
      name: z.string(),
      role: z.string(),
      email: z.string(),
      phone: z.string().nullable(),
      isPrimary: z.boolean(),
    }),
  ),
  products: z.array(
    z.object({
      id: UuidSchema,
      skuCode: z.string(),
      name: z.string(),
      category: z.string().nullable(),
      status: z.string(),
    }),
  ),
  contracts: z.array(
    z.object({
      id: UuidSchema,
      contractNumber: z.string(),
      version: z.number().int(),
      status: z.string(),
      effectiveDate: z.string(),
      expiryDate: z.string().nullable(),
    }),
  ),
  governanceHistory: z.array(
    z.object({
      id: UuidSchema,
      action: z.string(),
      reason: z.string(),
      beforeStatus: z.string().nullable(),
      afterStatus: z.string().nullable(),
      actorId: UuidSchema,
      createdAt: IsoTimestampSchema,
    }),
  ),
});
export type AdminSellerDetail = z.infer<typeof AdminSellerDetailSchema>;

export const SellerGovernanceActionSchema = z.object({
  action: z.enum(['approve', 'reject', 'suspend', 'reactivate', 'reset_password']),
  reason: GovernanceReasonSchema,
});
export type SellerGovernanceAction = z.infer<typeof SellerGovernanceActionSchema>;

export const AdminBuyerSummarySchema = z.object({
  id: UuidSchema,
  phoneMasked: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  status: z.enum(['active', 'blocked', 'deletion_pending', 'deleted']),
  blockedReason: z.string().nullable(),
  orderCount: z.number().int().nonnegative(),
  complaintCount: z.number().int().nonnegative(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type AdminBuyerSummary = z.infer<typeof AdminBuyerSummarySchema>;
export const AdminBuyerListResponseSchema = createPaginatedResponseSchema(AdminBuyerSummarySchema);

export const AdminBuyerDetailSchema = AdminBuyerSummarySchema.extend({
  addresses: z.array(z.record(z.string(), z.unknown())),
  orders: z.array(z.record(z.string(), z.unknown())),
  complaints: z.array(z.record(z.string(), z.unknown())),
  governanceHistory: z.array(
    z.object({
      id: UuidSchema,
      action: z.string(),
      reason: z.string(),
      beforeStatus: z.string().nullable(),
      afterStatus: z.string().nullable(),
      actorId: UuidSchema,
      createdAt: IsoTimestampSchema,
    }),
  ),
});
export type AdminBuyerDetail = z.infer<typeof AdminBuyerDetailSchema>;

export const BuyerGovernanceActionSchema = z.object({
  action: z.enum(['block', 'unblock']),
  reason: GovernanceReasonSchema,
});
export type BuyerGovernanceAction = z.infer<typeof BuyerGovernanceActionSchema>;

export const AdminStoreOversightSchema = z.object({
  id: UuidSchema,
  code: z.string(),
  name: z.string(),
  warehouseType: z.string(),
  status: z.string(),
  city: z.string(),
  state: z.string(),
  isPaused: z.boolean(),
  pauseReason: z.string().nullable(),
  pauseUntil: IsoTimestampSchema.nullable(),
  locationCount: z.number().int().nonnegative(),
  utilizationPct: z.number().min(0).max(100),
  slaCompliancePct: z.number().min(0).max(100),
});
export type AdminStoreOversight = z.infer<typeof AdminStoreOversightSchema>;

export const StorePauseInputSchema = z.object({
  paused: z.boolean().default(true),
  reason: GovernanceReasonSchema,
  pauseUntil: IsoTimestampSchema.optional(),
});
export type StorePauseInput = z.infer<typeof StorePauseInputSchema>;

export const PlatformSettingEntrySchema = z.object({
  settingKey: z.string(),
  value: z.record(z.string(), z.unknown()),
  version: z.number().int().min(1),
  effectiveFrom: IsoTimestampSchema,
  updatedBy: UuidSchema.nullable(),
  reason: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type PlatformSettingEntry = z.infer<typeof PlatformSettingEntrySchema>;

export const UpdatePlatformSettingsSchema = z.object({
  reason: GovernanceReasonSchema,
  settings: z.record(z.string().min(1), z.record(z.string(), z.unknown())),
});
export type UpdatePlatformSettings = z.infer<typeof UpdatePlatformSettingsSchema>;

export const AdminReportTypeSchema = z.enum([
  'gmv',
  'orders',
  'commission',
  'payouts',
  'store_performance',
]);
export type AdminReportType = z.infer<typeof AdminReportTypeSchema>;

export const AdminReportQuerySchema = z.object({
  format: z.enum(['json', 'csv', 'xlsx']).default('json'),
  from: z.string().optional(),
  to: z.string().optional(),
});

export const AdminAuditLogQuerySchema = PaginationQuerySchema.extend({
  entityType: z.string().optional(),
  actorId: UuidSchema.optional(),
  action: z.string().optional(),
  search: z.string().optional(),
});

export const AdminAuditLogEntrySchema = z.object({
  id: UuidSchema,
  source: z.enum(['audit_logs', 'governance_actions']),
  entityType: z.string(),
  entityId: z.string(),
  action: z.string(),
  actorId: z.string(),
  actorRole: z.string(),
  actorIp: z.string().nullable(),
  reason: z.string().nullable(),
  previousValue: z.unknown().nullable(),
  newValue: z.unknown().nullable(),
  createdAt: IsoTimestampSchema,
});
export type AdminAuditLogEntry = z.infer<typeof AdminAuditLogEntrySchema>;
export const AdminAuditLogListResponseSchema = createPaginatedResponseSchema(AdminAuditLogEntrySchema);

export const MasterLookupsSchema = z.object({
  states: z.array(z.object({ id: UuidSchema, code: z.string(), name: z.string(), countryCode: z.string() })),
  cities: z.array(
    z.object({
      id: UuidSchema,
      stateId: UuidSchema,
      code: z.string(),
      name: z.string(),
      isServiceable: z.boolean(),
      codEnabled: z.boolean(),
    }),
  ),
  pincodes: z.array(
    z.object({
      code: z.string(),
      cityId: UuidSchema,
      areaName: z.string().nullable(),
      lat: z.number().nullable(),
      lng: z.number().nullable(),
      isServiceable: z.boolean(),
    }),
  ),
  uoms: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      dimension: z.string(),
      baseUnitCode: z.string().nullable(),
      conversionFactor: z.number(),
    }),
  ),
  gstSlabs: z.array(z.object({ rate: z.number(), label: z.string() })),
  hsnCodes: z.array(z.object({ code: z.string(), description: z.string(), gstRate: z.number() })),
  roles: z.array(RoleSchema),
});
export type MasterLookups = z.infer<typeof MasterLookupsSchema>;
export const MasterLookupsResponseSchema = createApiSuccessSchema(MasterLookupsSchema);
