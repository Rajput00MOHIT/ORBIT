import { describe, expect, it } from 'vitest';
import {
  ADMIN_ROLES,
  BuyerGovernanceActionSchema,
  CreateMdaInputSchema,
  LEGACY_ROLE_MAP,
  MASTER_DATA_ROLES,
  OtpRequestSchema,
  OtpVerifyRequestSchema,
  RoleSchema,
  SellerGovernanceActionSchema,
  StorePauseInputSchema,
  UpdatePlatformSettingsSchema,
  generateZplLabel,
  normalizeRole,
  renderLabelHtml,
  resolveDefaultLandingPath,
} from '../src/index.js';

describe('Phase 0 Contracts', () => {
  it('defines canonical WKQC roles and normalizes legacy roles', () => {
    expect(RoleSchema.options).toEqual([
      'super_admin',
      'master_data_admin',
      'finance_admin',
      'seller_owner',
      'seller_staff',
      'store_manager',
      'store_receiver',
      'store_picker_packer',
      'rider',
      'buyer',
    ]);
    expect(ADMIN_ROLES).toEqual(['super_admin']);
    expect(MASTER_DATA_ROLES).toEqual(['master_data_admin']);
    expect(LEGACY_ROLE_MAP.warehouse_admin).toBe('super_admin');
    expect(normalizeRole('warehouse_manager')).toBe('store_manager');
    expect(normalizeRole('client_user')).toBe('seller_owner');
    expect(normalizeRole('unknown_role')).toBeNull();
    expect(resolveDefaultLandingPath((r) => r.includes('super_admin'))).toBe('/admin');
    expect(resolveDefaultLandingPath((r) => r.includes('seller_owner'))).toBe('/portal');
  });

  it('enforces >= 10 character reason for governance and settings mutations', () => {
    expect(
      SellerGovernanceActionSchema.safeParse({ action: 'suspend', reason: 'short' }).success,
    ).toBe(false);
    expect(
      SellerGovernanceActionSchema.safeParse({
        action: 'suspend',
        reason: 'Repeated cold-chain violations at Bengaluru stores',
      }).success,
    ).toBe(true);
    expect(
      BuyerGovernanceActionSchema.safeParse({ action: 'block', reason: 'too short' }).success,
    ).toBe(false);
    expect(
      StorePauseInputSchema.safeParse({ paused: true, reason: 'Emergency power outage' }).success,
    ).toBe(true);
    expect(
      UpdatePlatformSettingsSchema.safeParse({
        reason: 'Update min order value for festival week',
        settings: { min_order_value: { amountInr: 149 } },
      }).success,
    ).toBe(true);
  });

  it('validates MDA creation and mobile OTP payloads', () => {
    expect(
      CreateMdaInputSchema.safeParse({
        email: 'mda1@ops.local',
        fullName: 'City MDA',
        assignedCities: ['BLR', 'MUM'],
      }).success,
    ).toBe(true);

    expect(OtpRequestSchema.safeParse({ phone: '+919876543210', role: 'buyer' }).success).toBe(true);
    expect(
      OtpVerifyRequestSchema.safeParse({
        phone: '+919876543210',
        otp: '123456',
        role: 'rider',
      }).success,
    ).toBe(true);
    expect(
      OtpVerifyRequestSchema.safeParse({
        phone: '+919876543210',
        otp: '123',
        role: 'buyer',
      }).success,
    ).toBe(false);
  });

  it('generates 50x25mm unit sticker and 100x50mm location label ZPL/HTML', () => {
    const unitZpl = generateZplLabel({
      entityType: 'unit_sticker',
      reference: 'UBLR01-0001',
      title: 'Amul Butter 500g',
      subtitle: 'EXP 2027-01-15',
      barcode: 'UBLR01-0001',
      size: '50x25mm',
    });
    expect(unitZpl).toContain('^PW400');
    expect(unitZpl).toContain('^LL200');
    expect(unitZpl).toContain('UBLR01-0001');

    const locHtml = renderLabelHtml({
      title: 'BLR01-CH-B01-R1-S1',
      reference: 'BLR01-CH-B01-R1-S1',
      entityType: 'location',
      size: '100x50mm',
      barcodeSvg: '<svg></svg>',
    });
    expect(locHtml).toContain('100mm 50mm');
  });
});
