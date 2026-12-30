import { z } from 'zod';
import { UuidSchema } from '../common/identifiers.js';

export const CreateReceivingSlotSchema = z.object({
  warehouseId: UuidSchema,
  slotLabel: z.string().trim().min(2).max(64),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  maxAsnsPerSlot: z.coerce.number().int().min(1).max(100).default(5),
  maxUnitsPerSlot: z.coerce.number().int().min(10).max(100000).default(5000),
});

export const WalkInAsnInputSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  vehicleNumber: z.string().trim().min(2).max(48).default('WALK-IN'),
  driverName: z.string().trim().min(2).max(120).default('Walk-in Driver'),
  driverPhone: z.string().trim().max(32).default('0000000000'),
  lines: z
    .array(
      z.object({
        productId: UuidSchema,
        quantity: z.coerce.number().int().positive(),
        batchNumber: z.string().trim().max(100).optional(),
        expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .min(1),
});

export const CountReceiptLineInputSchema = z.object({
  goodQty: z.coerce.number().min(0),
  damagedQty: z.coerce.number().min(0).default(0),
  rejectedExpiryQty: z.coerce.number().min(0).default(0),
  rejectedTempQty: z.coerce.number().min(0).default(0),
  excessQty: z.coerce.number().min(0).default(0),
  batchNumber: z.string().trim().max(100).optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  measuredTempC: z.coerce.number().optional(),
  damagePhotoFileId: UuidSchema.optional(),
});

export const ConfirmPutawayTaskSchema = z.object({
  locationId: UuidSchema,
  qty: z.coerce.number().positive(),
  overrideReason: z.enum(['location_full', 'damaged_location', 'better_fit', 'other']).optional(),
  overrideNote: z.string().trim().max(300).optional(),
});

export const LogZoneTemperatureSchema = z.object({
  warehouseId: UuidSchema,
  zoneId: UuidSchema,
  tempC: z.coerce.number().min(-60).max(60),
  notes: z.string().trim().max(300).optional(),
});

export const StoreMovementSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  fromLocationId: UuidSchema,
  toLocationId: UuidSchema.optional(),
  action: z.enum(['transfer', 'damage_writeoff', 'expiry_remove', 'quarantine_release', 'rtv']),
  qty: z.coerce.number().positive(),
  batchNumber: z.string().trim().max(100).optional(),
  reason: z.string().trim().min(3).max(300),
});

export const PlaceDarkStoreOrderSchema = z.object({
  warehouseId: UuidSchema,
  buyerFirstName: z.string().trim().min(1).max(80).default('Aarav'),
  deliveryArea: z.string().trim().min(2).max(120).default('Indiranagar'),
  deliveryAddressSummary: z.string().trim().max(300).optional(),
  paymentMode: z.enum(['prepaid', 'cod']).default('prepaid'),
  notes: z.string().trim().max(300).optional(),
  lines: z
    .array(
      z.object({
        productId: UuidSchema,
        quantity: z.coerce.number().int().min(1),
      }),
    )
    .min(1),
});

export const ScanPickLineSchema = z.object({
  lineId: UuidSchema,
  scannedLocationCode: z.string().trim().min(1),
  scannedBatchNumber: z.string().trim().optional(),
  scannedEanOrSku: z.string().trim().optional(),
  qtyPicked: z.coerce.number().int().min(1),
  verificationMethod: z.enum(['scan', 'manual']).default('scan'),
  manualReason: z.string().trim().max(240).optional(),
  shortReason: z.string().trim().max(240).optional(),
});

export const PackStoreOrderSchema = z.object({
  bagCount: z.coerce.number().int().min(1).max(20),
});

export const CreateRiderSchema = z.object({
  warehouseId: UuidSchema,
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(32),
  vehicleNumber: z.string().trim().max(32).optional(),
});

export const AssignRiderSchema = z
  .object({
    riderId: UuidSchema.optional(),
    auto: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.riderId) || v.auto === true, {
    message: 'Provide riderId or set auto=true.',
  });

export const PickupScanBagSchema = z.object({
  bagNumber: z.coerce.number().int().min(1),
});

export const DeliverOrderSchema = z.object({
  otp: z.string().trim().min(4).max(8).optional(),
  codCollectedInr: z.coerce.number().min(0).optional(),
});

export const CodReconciliationSchema = z.object({
  warehouseId: UuidSchema,
  riderId: UuidSchema,
  collectedInr: z.coerce.number().min(0),
  notes: z.string().trim().max(300).optional(),
});

export const CreateStoreStaffSchema = z.object({
  warehouseId: UuidSchema,
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  role: z.enum(['store_manager', 'store_receiver', 'store_picker_packer', 'rider']),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits'),
  password: z.string().min(8).max(100).default('StoreOps@2026!'),
});

export const PinLoginSchema = z
  .object({
    warehouseId: UuidSchema.optional(),
    storeCode: z.string().trim().min(2).max(48).optional(),
    email: z.string().trim().email(),
    pin: z.string().regex(/^\d{4,6}$/),
  })
  .refine((v) => Boolean(v.warehouseId || v.storeCode), {
    message: 'Either warehouseId or storeCode is required.',
  });

export const PrintReceiptStickersSchema = z.object({
  unitCodes: z.array(z.string().trim().min(1)).max(500).optional(),
  format: z.enum(['zpl', 'html', 'svg']).default('zpl'),
  printerName: z.string().trim().max(80).optional(),
  isReprint: z.boolean().default(false),
  reprintReason: z
    .enum([
      'damaged_label',
      'scuffed_barcode',
      'printer_jam',
      'packaging_change',
      'lost_label',
      'quality_reinspection',
      'other',
    ])
    .optional(),
});

export const MarkOrderItemUnavailableSchema = z.object({
  reason: z.string().trim().min(2).max(200).default('Out of stock in bin'),
});
