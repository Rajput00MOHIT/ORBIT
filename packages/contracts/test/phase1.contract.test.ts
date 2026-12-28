import { describe, expect, it } from 'vitest';
import {
  CommissionPctSchema,
  CreateDarkStoreDraftSchema,
  GenerateLocationsInputSchema,
  MASTER_DATA_NAV_ROLES,
  MASTER_DATA_ROLES,
  SellerReviewDecisionSchema,
} from '../src/index.js';

describe('Phase 1 Master Data contracts', () => {
  it('enforces commission percentage range (0-50) and max 2 decimal places (BRL-1.06)', () => {
    expect(CommissionPctSchema.parse(12.5)).toBe(12.5);
    expect(CommissionPctSchema.parse(0)).toBe(0);
    expect(CommissionPctSchema.parse(50)).toBe(50);
    expect(() => CommissionPctSchema.parse(50.01)).toThrow();
    expect(() => CommissionPctSchema.parse(12.345)).toThrow();
    expect(() => CommissionPctSchema.parse(-1)).toThrow();
  });

  it('validates dark store draft and batch location generation payloads', () => {
    const draft = CreateDarkStoreDraftSchema.parse({
      name: 'Indiranagar 10-Min Store',
      city: 'Bengaluru',
      state: 'Karnataka',
      addressLine1: '100 Feet Road, Indiranagar',
      postalCode: '560038',
      lat: 12.9784,
      lng: 77.6408,
    });
    expect(draft.city).toBe('Bengaluru');

    const gen = GenerateLocationsInputSchema.parse({
      dryRun: true,
      specs: [
        {
          bayId: '00000000-0000-4000-8000-000000000001',
          storageUnitTypeCode: 'rack',
          quantity: 10,
          levels: 4,
          slotsPerLevel: 5,
        },
      ],
    });
    expect(gen.codePattern).toBe('{store}-{zone}-{bay}-{unit}{n}-{level}{slot}');
  });

  it('restricts write roles to master_data_admin while allowing super_admin read access', () => {
    expect(MASTER_DATA_ROLES).toEqual(['master_data_admin']);
    expect(MASTER_DATA_NAV_ROLES).toEqual(['master_data_admin', 'super_admin']);
    expect(() =>
      SellerReviewDecisionSchema.parse({ decision: 'approve', approvedStoreIds: ['00000000-0000-4000-8000-000000000001'] }),
    ).not.toThrow();
  });
});
