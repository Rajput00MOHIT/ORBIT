import { z } from 'zod';
import { UuidSchema } from '../common/identifiers.js';

export const BuyerProfileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().email().optional(),
  preferredLanguage: z.enum(['en', 'hi']).optional(),
  notifyPush: z.boolean().optional(),
  notifySms: z.boolean().optional(),
});

export const BuyerAddressInputSchema = z.object({
  label: z.enum(['Home', 'Work', 'Other']).default('Home'),
  flatFloor: z.string().trim().min(1).max(120),
  landmark: z.string().trim().max(160).optional(),
  addressLine: z.string().trim().min(3).max(300),
  pincode: z.string().trim().min(4).max(16),
  city: z.string().trim().max(80).optional(),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  receiverName: z.string().trim().min(1).max(120),
  receiverPhone: z.string().trim().min(8).max(20),
  isDefault: z.boolean().default(false),
});

export const PutCartSchema = z.object({
  warehouseId: UuidSchema,
  couponCode: z.string().trim().max(40).nullable().optional(),
  items: z
    .array(
      z.object({
        productId: UuidSchema,
        qty: z.coerce.number().int().min(0).max(50),
      }),
    )
    .max(100),
});

export const BuyerCheckoutSchema = z.object({
  addressId: UuidSchema,
  paymentMode: z.enum(['prepaid', 'cod']),
  tipInr: z.coerce.number().min(0).max(1000).default(0),
  deliveryInstructions: z.string().trim().max(240).optional(),
  couponCode: z.string().trim().max(40).optional(),
  ageConfirmed: z.boolean().default(false),
});

export const BuyerCancelOrderSchema = z.object({
  reason: z.string().trim().min(2).max(240).default('Cancelled by buyer'),
});

export const BuyerIssueSchema = z.object({
  orderLineId: UuidSchema.optional(),
  issueType: z.enum(['missing', 'wrong', 'damaged', 'expired']),
  description: z.string().trim().min(4).max(500),
  photoFileId: UuidSchema.optional(),
  claimAmountInr: z.coerce.number().min(0).max(100000).optional(),
});

export const BuyerRatingSchema = z.object({
  stars: z.coerce.number().int().min(1).max(5),
  tags: z.array(z.string().trim().max(40)).max(6).default([]),
  comment: z.string().trim().max(400).optional(),
});

export const BuyerSubstitutionResponseSchema = z.object({
  decision: z.enum(['accept', 'reject']),
});

export const BuyerWaitlistInputSchema = z.object({
  phone: z.string().trim().min(8).max(20),
  pincode: z.string().trim().min(4).max(16),
  city: z.string().trim().max(80).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

export const RiderShiftCheckSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

export const RiderPickupScanSchema = z.object({
  bagNumber: z.coerce.number().int().min(1).max(50),
});

export const RiderDeliverSchema = z.object({
  otp: z.string().regex(/^\d{4}$/).optional(),
  proofFileId: UuidSchema.optional(),
  codCollectedInr: z.coerce.number().min(0).default(0),
});

export const RiderFailDeliverySchema = z.object({
  reason: z.enum(['buyer_unreachable', 'address_wrong', 'refused', 'other']),
  notes: z.string().trim().max(240).optional(),
});

export const RiderLocationPingSchema = z.object({
  orderId: UuidSchema.optional(),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

export const RazorpayTestConfirmSchema = z.object({
  orderId: UuidSchema,
  gatewayOrderId: z.string().trim().min(1),
  gatewayPaymentId: z.string().trim().min(1).optional(),
});
