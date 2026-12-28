import { z } from 'zod';
import { UuidSchema } from '../common/identifiers.js';

const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function computeGstinCheckDigit(prefix14: string): string {
  const clean = prefix14.trim().toUpperCase();
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const codePoint = GSTIN_CHARSET.indexOf(clean[i]!);
    if (codePoint < 0) return '';
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  const remainder = sum % 36;
  return GSTIN_CHARSET[(36 - remainder) % 36]!;
}

/**
 * Validates Indian 15-character GSTIN format + weighted mod-36 checksum (AC-2.02).
 */
export function isValidGstin(raw: string): boolean {
  const gstin = raw.trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
    return false;
  }
  return gstin[14] === computeGstinCheckDigit(gstin.slice(0, 14));
}

export const GstinSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine(isValidGstin, { message: 'Enter a valid 15-character GSTIN' });

export const SellerOnboardingStepNameSchema = z.enum([
  'account',
  'company',
  'bank',
  'documents',
  'stores',
  'categories',
  'contract',
]);
export type SellerOnboardingStepName = z.infer<typeof SellerOnboardingStepNameSchema>;

export const SellerOnboardingCompanyStepSchema = z.object({
  legalName: z.string().trim().min(2).max(160),
  displayName: z.string().trim().min(2).max(120).optional(),
  brandNames: z.array(z.string().trim().min(1)).default([]),
  companyType: z.enum(['proprietorship', 'partnership', 'llp', 'pvt_ltd', 'other']),
  registeredAddress: z.string().trim().min(4).max(300),
  gstin: GstinSchema,
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid 10-character PAN'),
  fssaiNumber: z.string().trim().max(20).optional(),
  fssaiExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  signatory: z.string().trim().min(2).max(120),
});

export const SellerOnboardingBankStepSchema = z
  .object({
    accountHolder: z.string().trim().min(2).max(120),
    accountNumber: z.string().trim().min(6).max(24),
    confirmAccountNumber: z.string().trim().min(6).max(24),
    ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC code'),
  })
  .refine((v) => v.accountNumber === v.confirmAccountNumber, {
    path: ['confirmAccountNumber'],
    message: 'Bank account numbers do not match.',
  });

export const CreateSellerProductSchema = z
  .object({
    skuCode: z.string().trim().min(2).max(64).optional(),
    name: z.string().trim().min(2).max(200),
    brand: z.string().trim().max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    categoryId: UuidSchema,
    mrp: z.coerce.number().positive(),
    sellingPrice: z.coerce.number().positive(),
    gstRate: z.coerce.number().min(0).max(28).optional(),
    hsnCode: z.string().trim().max(16).optional(),
    baseUom: z.enum(['unit', 'kg', 'litre']).default('unit'),
    packSize: z.string().trim().max(64).optional(),
    ean: z.string().trim().max(32).optional(),
    weightKg: z.coerce.number().positive().optional(),
    lengthCm: z.coerce.number().positive().optional(),
    widthCm: z.coerce.number().positive().optional(),
    heightCm: z.coerce.number().positive().optional(),
    shelfLifeDays: z.coerce.number().int().positive().optional(),
    vegFlag: z.enum(['veg', 'non_veg', 'na']).default('na'),
    countryOfOrigin: z.string().trim().max(64).default('India'),
    ingredients: z.string().trim().max(2000).optional(),
    allergens: z.string().trim().max(500).optional(),
    maxOrderQty: z.coerce.number().int().min(1).optional(),
    parentProductId: UuidSchema.optional(),
    variantLabel: z.string().trim().max(80).optional(),
    imageUrls: z.array(z.string().trim()).max(6).default([]),
    submitForApproval: z.boolean().default(false),
  })
  .refine((v) => v.sellingPrice <= v.mrp, {
    path: ['sellingPrice'],
    message: "Selling price can't exceed MRP",
  });
export type CreateSellerProductInput = z.infer<typeof CreateSellerProductSchema>;

export const UpdateSellerProductSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    brand: z.string().trim().max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    mrp: z.coerce.number().positive().optional(),
    sellingPrice: z.coerce.number().positive().optional(),
    gstRate: z.coerce.number().min(0).max(28).optional(),
    hsnCode: z.string().trim().max(16).optional(),
    packSize: z.string().trim().max(64).optional(),
    approvalStatus: z.enum(['draft', 'submitted', 'live', 'inactive']).optional(),
  })
  .refine(
    (v) => v.mrp === undefined || v.sellingPrice === undefined || v.sellingPrice <= v.mrp,
    { path: ['sellingPrice'], message: "Selling price can't exceed MRP" },
  );

export const BulkImportProductsSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(2000),
});

export const UpsertStoreListingSchema = z.object({
  warehouseId: UuidSchema,
  isListed: z.boolean(),
  storeSellingPrice: z.coerce.number().positive().nullable().optional(),
});

export const CreateSellerAsnSchema = z.object({
  warehouseId: UuidSchema,
  receivingSlotId: UuidSchema,
  expectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vehicleNumber: z.string().trim().min(3).max(48),
  driverName: z.string().trim().min(2).max(120),
  driverPhone: z.string().trim().min(8).max(32),
  notes: z.string().trim().max(500).optional(),
  lines: z
    .array(
      z.object({
        productId: UuidSchema,
        quantity: z.coerce.number().int().positive(),
        batchNumber: z.string().trim().max(100).optional(),
        mfgDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .min(1),
});
export type CreateSellerAsnInput = z.infer<typeof CreateSellerAsnSchema>;

export const CreateSellerTeamMemberSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  teamRole: z.enum(['catalogue_manager', 'inventory_manager', 'finance_viewer']).default('catalogue_manager'),
  password: z.string().min(8).max(100).optional(),
});

export const CreateSettlementDisputeSchema = z.object({
  reason: z.string().trim().min(10).max(1000),
});
