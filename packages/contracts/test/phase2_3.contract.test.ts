import { describe, expect, it } from 'vitest';
import {
  AssignRiderSchema,
  computeGstinCheckDigit,
  CreateSellerProductSchema,
  GstinSchema,
  isValidGstin,
  PackStoreOrderSchema,
  SellerOnboardingBankStepSchema,
} from '../src/index.js';

describe('Phase 2 & 3 Seller and Dark Store contracts', () => {
  it('validates GSTIN format + weighted checksum (AC-2.02)', () => {
    const check = computeGstinCheckDigit('29ABCDE1234F1Z');
    const valid = `29ABCDE1234F1Z${check}`;
    const wrongCheck = check === 'Z' ? '0' : 'Z';
    expect(isValidGstin(valid)).toBe(true);
    expect(() => GstinSchema.parse(`29ABCDE1234F1Z${wrongCheck}`)).toThrow(/15-character GSTIN/);
    expect(() => GstinSchema.parse('BADGSTIN')).toThrow(/15-character GSTIN/);
  });

  it('blocks sellingPrice > MRP (AC-2.07) and validates bank account match', () => {
    expect(() =>
      CreateSellerProductSchema.parse({
        name: 'Fresh Milk 500ml',
        categoryId: '00000000-0000-4000-8000-000000001003',
        mrp: 100,
        sellingPrice: 120,
      }),
    ).toThrow(/Selling price can't exceed MRP/);

    expect(() =>
      SellerOnboardingBankStepSchema.parse({
        accountHolder: 'Fresh Foods',
        accountNumber: '1234567890',
        confirmAccountNumber: '1234567891',
        ifsc: 'HDFC0001234',
      }),
    ).toThrow(/do not match/);
  });

  it('validates pack bag counts and rider assignment options', () => {
    expect(PackStoreOrderSchema.parse({ bagCount: 2 }).bagCount).toBe(2);
    expect(AssignRiderSchema.parse({ auto: true }).auto).toBe(true);
    expect(() => AssignRiderSchema.parse({})).toThrow();
  });
});
