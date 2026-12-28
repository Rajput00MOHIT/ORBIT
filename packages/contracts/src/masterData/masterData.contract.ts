import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { createPaginatedResponseSchema } from '../common/pagination.js';

export const StickerModeSchema = z.enum(['per_unit', 'per_case', 'none_if_ean']);
export type StickerMode = z.infer<typeof StickerModeSchema>;

export const CommissionPctSchema = z
  .number()
  .min(0)
  .max(50)
  .refine((v) => Math.round(v * 100) === v * 100 || Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
    message: 'Commission percentage supports at most 2 decimal places.',
  });

export const ZoneTypeSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(80),
  requiresTemp: z.boolean(),
  defaultTempMinC: z.number().nullable(),
  defaultTempMaxC: z.number().nullable(),
  defaultColor: z.string(),
  isSystem: z.boolean(),
  isActive: z.boolean(),
});
export type ZoneType = z.infer<typeof ZoneTypeSchema>;

export const CreateZoneTypeSchema = z.object({
  code: z.string().trim().min(2).max(32).regex(/^[a-z0-9_]+$/),
  name: z.string().trim().min(2).max(80),
  requiresTemp: z.boolean().default(false),
  defaultTempMinC: z.number().nullable().optional(),
  defaultTempMaxC: z.number().nullable().optional(),
  defaultColor: z.string().trim().min(4).max(16).default('#1677FF'),
});

export const StorageUnitTypeSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(80),
  defaultLevels: z.number().int().min(1).max(20),
  defaultSlotsPerLevel: z.number().int().min(1).max(50),
  defaultLengthCm: z.number().positive(),
  defaultWidthCm: z.number().positive(),
  defaultHeightCm: z.number().positive(),
  defaultMaxWeightKg: z.number().positive(),
  isSystem: z.boolean(),
  isActive: z.boolean(),
});
export type StorageUnitType = z.infer<typeof StorageUnitTypeSchema>;

export const CreateStorageUnitTypeSchema = z.object({
  code: z.string().trim().min(2).max(32).regex(/^[a-z0-9_]+$/),
  name: z.string().trim().min(2).max(80),
  defaultLevels: z.number().int().min(1).max(20).default(4),
  defaultSlotsPerLevel: z.number().int().min(1).max(50).default(5),
  defaultLengthCm: z.number().positive().default(120),
  defaultWidthCm: z.number().positive().default(60),
  defaultHeightCm: z.number().positive().default(40),
  defaultMaxWeightKg: z.number().positive().default(50),
});

// Category Master (FR-1.20 - FR-1.24)
export const CategorySchema = z.object({
  id: UuidSchema,
  parentId: UuidSchema.nullable(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  name: z.string(),
  slug: z.string(),
  defaultZoneType: z.string().nullable(),
  storageConditionText: z.string().nullable(),
  trackExpiry: z.boolean().nullable(),
  minRemainingShelfLifePct: z.number().nullable(),
  minRemainingShelfLifeDays: z.number().int().nullable(),
  nearExpiryDays: z.number().int().nullable(),
  returnable: z.boolean().nullable(),
  returnWindowHours: z.number().int().nullable(),
  ageRestricted: z.boolean().nullable(),
  hsnCode: z.string().nullable(),
  gstRate: z.number().nullable(),
  stickerMode: StickerModeSchema.nullable(),
  imageUrl: z.string().nullable(),
  sortOrder: z.number().int(),
  status: z.enum(['active', 'inactive']),
});
export type Category = z.infer<typeof CategorySchema>;

export const EffectiveCategorySettingsSchema = z.object({
  categoryId: UuidSchema,
  defaultZoneType: z.string(),
  storageConditionText: z.string().nullable(),
  trackExpiry: z.boolean(),
  minRemainingShelfLifePct: z.number().nullable(),
  minRemainingShelfLifeDays: z.number().int().nullable(),
  nearExpiryDays: z.number().int(),
  returnable: z.boolean(),
  returnWindowHours: z.number().int(),
  ageRestricted: z.boolean(),
  hsnCode: z.string().nullable(),
  gstRate: z.number(),
  stickerMode: StickerModeSchema,
});
export type EffectiveCategorySettings = z.infer<typeof EffectiveCategorySettingsSchema>;

export const CreateCategorySchema = z.object({
  parentId: UuidSchema.nullable().optional(),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(140).regex(/^[a-z0-9-]+$/).optional(),
  defaultZoneType: z.string().trim().min(2).max(32).nullable().optional(),
  storageConditionText: z.string().trim().max(200).nullable().optional(),
  trackExpiry: z.boolean().nullable().optional(),
  minRemainingShelfLifePct: z.number().min(0).max(100).nullable().optional(),
  minRemainingShelfLifeDays: z.number().int().min(0).nullable().optional(),
  nearExpiryDays: z.number().int().min(0).nullable().optional(),
  returnable: z.boolean().nullable().optional(),
  returnWindowHours: z.number().int().min(0).nullable().optional(),
  ageRestricted: z.boolean().nullable().optional(),
  hsnCode: z.string().trim().max(16).nullable().optional(),
  gstRate: z.number().min(0).max(28).nullable().optional(),
  stickerMode: StickerModeSchema.nullable().optional(),
  imageUrl: z.string().trim().max(512).nullable().optional(),
  sortOrder: z.number().int().default(0),
});
export type CreateCategoryInput = z.infer<typeof CreateCategorySchema>;

export const UpdateCategorySchema = CreateCategorySchema.partial().extend({
  status: z.enum(['active', 'inactive']).optional(),
});
export type UpdateCategoryInput = z.infer<typeof UpdateCategorySchema>;

// Dark Store Wizard (FR-1.01 - FR-1.14)
export const StoreWizardStepNameSchema = z.enum([
  'basic',
  'service-area',
  'zones',
  'bays',
  'units',
  'category-map',
  'devices',
]);
export type StoreWizardStepName = z.infer<typeof StoreWizardStepNameSchema>;

export const CreateDarkStoreDraftSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(32).optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  addressLine1: z.string().trim().min(2).max(200),
  postalCode: z.string().trim().min(3).max(20),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  contactPhone: z.string().trim().max(32).optional(),
  managerUserId: UuidSchema.nullable().optional(),
});
export type CreateDarkStoreDraftInput = z.infer<typeof CreateDarkStoreDraftSchema>;

export const StoreBasicStepSchema = CreateDarkStoreDraftSchema.partial().extend({
  openingHours: z.record(z.string(), z.unknown()).optional(),
});

export const GeoJsonPolygonSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z.array(z.array(z.tuple([z.number(), z.number()])).min(4)).min(1),
});

export const StoreServiceAreaStepSchema = z.object({
  serviceRadiusKm: z.number().positive().max(50).nullable().optional(),
  serviceAreaGeojson: GeoJsonPolygonSchema.nullable().optional(),
  servicePincodes: z.array(z.string().trim().min(4).max(12)).default([]),
  slaMinutes: z.number().int().min(5).max(180).default(15),
  maxOrdersPerHour: z.number().int().min(1).default(250),
  maxConcurrentRiders: z.number().int().min(1).default(25),
});

export const StoreZoneSpecSchema = z.object({
  code: z.string().trim().min(1).max(24),
  name: z.string().trim().min(2).max(120),
  zoneTypeCode: z.string().trim().min(2).max(32),
  tempMinC: z.number().nullable().optional(),
  tempMaxC: z.number().nullable().optional(),
  areaSqft: z.number().positive().nullable().optional(),
  color: z.string().trim().max(16).nullable().optional(),
});

export const StoreZonesStepSchema = z.object({
  zones: z.array(StoreZoneSpecSchema).min(1),
});

export const StoreBaySpecSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  pickSequence: z.number().int().min(1),
  floorX: z.number().int().nullable().optional(),
  floorY: z.number().int().nullable().optional(),
});

export const StoreBaysStepSchema = z.object({
  zoneId: UuidSchema,
  bays: z.array(StoreBaySpecSchema).optional(),
  bulkRange: z
    .object({
      prefix: z.string().trim().min(1).max(12),
      startNumber: z.number().int().min(1).max(999),
      endNumber: z.number().int().min(1).max(999),
      startPickSequence: z.number().int().min(1),
    })
    .optional(),
});

export const StorageUnitGroupSpecSchema = z.object({
  bayId: UuidSchema,
  storageUnitTypeCode: z.string().trim().min(2).max(32),
  quantity: z.number().int().min(1).max(500),
  levels: z.number().int().min(1).max(20),
  slotsPerLevel: z.number().int().min(1).max(50),
  lengthCm: z.number().positive().default(120),
  widthCm: z.number().positive().default(60),
  heightCm: z.number().positive().default(40),
  maxWeightKg: z.number().positive().default(50),
  maxUnitsPerSlot: z.number().int().positive().nullable().optional(),
});
export type StorageUnitGroupSpec = z.infer<typeof StorageUnitGroupSpecSchema>;

export const GenerateLocationsInputSchema = z.object({
  dryRun: z.boolean().default(false),
  codePattern: z.string().trim().default('{store}-{zone}-{bay}-{unit}{n}-{level}{slot}'),
  specs: z.array(StorageUnitGroupSpecSchema).min(1),
});
export type GenerateLocationsInput = z.infer<typeof GenerateLocationsInputSchema>;

export const StoreCategoryMapStepSchema = z.object({
  mappings: z
    .array(
      z.object({
        categoryId: UuidSchema,
        zoneId: UuidSchema,
        preferredBayIds: z.array(UuidSchema).default([]),
      }),
    )
    .min(1),
});

export const StoreDevicesStepSchema = z.object({
  devices: z.array(
    z.object({
      assetTag: z.string().trim().min(2).max(48),
      name: z.string().trim().min(2).max(120),
      category: z.enum(['printer', 'handheld', 'tablet']),
    }),
  ),
});

export const CloneStoreInputSchema = z.object({
  code: z.string().trim().min(2).max(32),
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  addressLine1: z.string().trim().min(2).max(200).optional(),
  postalCode: z.string().trim().min(3).max(20).optional(),
});

// Commission Defaults & Contracts (FR-1.40 - FR-1.44)
export const UpdateCommissionDefaultsSchema = z.object({
  items: z
    .array(
      z.object({
        categoryId: UuidSchema,
        commissionPct: CommissionPctSchema,
        effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .min(1),
});

export const CreateSellerCommissionContractSchema = z.object({
  contractNumber: z.string().trim().min(3).max(64).optional(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  autoRenew: z.boolean().default(true),
  payoutCycle: z.enum(['weekly', 'fortnightly']).default('weekly'),
  paymentTermsDays: z.number().int().min(0).max(60).default(2),
  rates: z
    .array(
      z.object({
        categoryId: UuidSchema,
        commissionPct: CommissionPctSchema,
      }),
    )
    .default([]),
  fees: z
    .array(
      z.object({
        feeType: z.enum(['listing_per_sku', 'storage_per_bay_month', 'handling_per_line']),
        amount: z.number().min(0),
        unit: z.string().trim().min(1).max(32),
      }),
    )
    .default([]),
  activateImmediately: z.boolean().default(false),
});
export type CreateSellerCommissionContractInput = z.infer<typeof CreateSellerCommissionContractSchema>;

export const AcceptSellerContractSchema = z.object({
  acceptedBy: z.string().trim().min(2).max(120),
  signedFileId: UuidSchema.optional(),
});

// Seller Invites & Review (FR-1.30 - FR-1.35)
export const CreateSellerInviteSchema = z.object({
  companyName: z.string().trim().max(160).optional(),
  contactName: z.string().trim().max(120).optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().min(8).max(20).optional(),
  expiryDays: z.number().int().min(1).max(30).default(7),
});
export type CreateSellerInviteInput = z.infer<typeof CreateSellerInviteSchema>;

export const SellerReviewDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'request_changes']),
  reason: z.string().trim().max(500).optional(),
  comments: z.record(z.string(), z.string()).optional(),
  approvedStoreIds: z.array(UuidSchema).optional(),
});
export type SellerReviewDecisionInput = z.infer<typeof SellerReviewDecisionSchema>;

// Geo & Waitlist (FR-1.51)
export const JoinWaitlistSchema = z.object({
  phone: z.string().trim().min(8).max(20),
  pincode: z.string().trim().min(4).max(12),
  city: z.string().trim().max(80).optional(),
});

export const DarkStoreSummarySchema = z.object({
  id: UuidSchema,
  code: z.string(),
  name: z.string(),
  warehouseType: z.string(),
  status: z.string(),
  city: z.string(),
  state: z.string(),
  postalCode: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  slaMinutes: z.number().int(),
  zoneCount: z.number().int().nonnegative(),
  bayCount: z.number().int().nonnegative(),
  locationCount: z.number().int().nonnegative(),
  isPaused: z.boolean(),
  createdAt: IsoTimestampSchema,
});
export type DarkStoreSummary = z.infer<typeof DarkStoreSummarySchema>;
export const DarkStoreListResponseSchema = createPaginatedResponseSchema(DarkStoreSummarySchema);
export const CategoryListResponseSchema = createApiSuccessSchema(z.array(CategorySchema));
