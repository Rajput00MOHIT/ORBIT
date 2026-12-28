import { z } from 'zod';

export const RoleSchema = z.enum([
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
export type Role = z.infer<typeof RoleSchema>;

export const LEGACY_ROLE_MAP: Readonly<Record<string, Role>> = {
  warehouse_admin: 'super_admin',
  warehouse_owner: 'super_admin',
  warehouse_manager: 'store_manager',
  finance_manager: 'finance_admin',
  operations_supervisor: 'store_manager',
  inventory_controller: 'store_manager',
  receiving_operator: 'store_receiver',
  picking_operator: 'store_picker_packer',
  viewer: 'master_data_admin',
  client_user: 'seller_owner',
};

export function normalizeRole(raw: string): Role | null {
  const trimmed = raw.trim();
  const parsed = RoleSchema.safeParse(trimmed);
  if (parsed.success) return parsed.data;
  return LEGACY_ROLE_MAP[trimmed] ?? null;
}

// Phase 0 canonical WKQC role sets (TC-07)
export const ADMIN_ROLES: readonly Role[] = ['super_admin'];
export const MASTER_DATA_ROLES: readonly Role[] = ['master_data_admin'];
export const MASTER_DATA_NAV_ROLES: readonly Role[] = ['master_data_admin', 'super_admin'];
export const FINANCE_ADMIN_ROLES: readonly Role[] = ['finance_admin'];
export const SELLER_ROLES: readonly Role[] = ['seller_owner', 'seller_staff'];
export const STORE_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];
export const STORE_WRITE_ROLES: readonly Role[] = ['master_data_admin', 'store_manager'];
export const RECEIVING_ROLES: readonly Role[] = [
  'master_data_admin',
  'store_manager',
  'store_receiver',
];
export const PICK_PACK_ROLES: readonly Role[] = ['store_manager', 'store_picker_packer'];
export const RIDER_ROLES: readonly Role[] = ['rider'];
export const BUYER_ROLES: readonly Role[] = ['buyer'];

export const INTERNAL_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];

export const WH01_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];

export const WH01_WRITE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];

export const WH01_STATUS_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH02_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
];

export const WH02_WRITE_ROLES: readonly Role[] = [
  'master_data_admin',
  'finance_admin',
  'store_manager',
];

export const WH02_APPROVE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'finance_admin'];

export const WH03_READ_ROLES: readonly Role[] = INTERNAL_ROLES;

export const WH03_WRITE_ROLES: readonly Role[] = [
  'master_data_admin',
  'seller_owner',
  'seller_staff',
  'store_manager',
];

export const WH03_STATUS_ROLES: readonly Role[] = ['master_data_admin', 'store_manager'];

export const WH03_IMPORT_ROLES: readonly Role[] = [
  'master_data_admin',
  'seller_owner',
  'seller_staff',
  'store_manager',
];

export const WH03_GLOBAL_TEMPLATE_WRITE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH04_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
  'store_receiver',
];

export const WH04_PLAN_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'seller_owner',
];

export const WH04_RECEIVE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
];

export const WH04_BLIND_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH04_APPROVE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH05_READ_ROLES: readonly Role[] = WH01_READ_ROLES;

export const WH05_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];

export const WH05_MANAGE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH06_READ_ROLES: readonly Role[] = WH01_READ_ROLES;

export const WH06_POST_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH06_MANAGE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH06_COUNT_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];

export const WH07_READ_ROLES: readonly Role[] = WH01_READ_ROLES;

export const WH07_MANAGE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH07_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_picker_packer',
  'store_receiver',
];

export const WH08_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
];

export const WH08_MANAGE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH08_APPROVE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH09_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_picker_packer',
];

export const WH09_MANAGE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH09_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_picker_packer',
];

export const WH10_READ_ROLES: readonly Role[] = WH09_READ_ROLES;
export const WH10_MANAGE_ROLES: readonly Role[] = WH09_MANAGE_ROLES;
export const WH10_EXECUTE_ROLES: readonly Role[] = WH09_EXECUTE_ROLES;

export const WH11_READ_ROLES: readonly Role[] = WH10_READ_ROLES;
export const WH11_MANAGE_ROLES: readonly Role[] = WH10_MANAGE_ROLES;
export const WH11_EXECUTE_ROLES: readonly Role[] = WH10_EXECUTE_ROLES;

export const WH12_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
];

export const WH12_MANAGE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH12_READ_ROLES: readonly Role[] = [...WH12_EXECUTE_ROLES, 'finance_admin'];

export const WH13_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
];

export const WH13_PREPARE_ROLES: readonly Role[] = [
  'super_admin',
  'finance_admin',
  'store_manager',
];

export const WH13_APPROVE_ROLES: readonly Role[] = ['super_admin', 'finance_admin'];

// Workspace navigation & page-guard role sets
export const WH01_NAV_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH02_NAV_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
];

export const WH03_NAV_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];

export const WH04_NAV_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
];

export const WH05_NAV_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];

export const WH06_NAV_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
];

export const WH07_NAV_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_picker_packer',
  'store_receiver',
];

export const WH08_NAV_ROLES: readonly Role[] = WH08_READ_ROLES;
export const WH09_NAV_ROLES: readonly Role[] = WH09_READ_ROLES;
export const WH10_NAV_ROLES: readonly Role[] = WH10_READ_ROLES;
export const WH11_NAV_ROLES: readonly Role[] = WH11_READ_ROLES;
export const WH12_NAV_ROLES: readonly Role[] = WH12_READ_ROLES;
export const WH13_NAV_ROLES: readonly Role[] = WH13_READ_ROLES;

export const GATE_READ_ROLES: readonly Role[] = INTERNAL_ROLES;
export const GATE_MANAGE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];
export const GATE_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];
export const GATE_NAV_ROLES: readonly Role[] = INTERNAL_ROLES;

export const LABOUR_READ_ROLES: readonly Role[] = INTERNAL_ROLES;
export const LABOUR_MANAGE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];
export const LABOUR_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];
export const LABOUR_NAV_ROLES: readonly Role[] = INTERNAL_ROLES;

export const EQUIPMENT_READ_ROLES: readonly Role[] = INTERNAL_ROLES;
export const EQUIPMENT_MANAGE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];
export const EQUIPMENT_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];
export const EQUIPMENT_NAV_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];

export const LABEL_READ_ROLES: readonly Role[] = INTERNAL_ROLES;
export const LABEL_MANAGE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];
export const LABEL_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];
export const LABEL_NAV_ROLES: readonly Role[] = INTERNAL_ROLES;

export const DAMAGE_READ_ROLES: readonly Role[] = INTERNAL_ROLES;
export const DAMAGE_REPORT_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_receiver',
  'store_picker_packer',
];
export const DAMAGE_INSPECT_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];
export const DAMAGE_APPROVE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];
export const DAMAGE_EXECUTE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];
export const DAMAGE_NAV_ROLES: readonly Role[] = INTERNAL_ROLES;

export const PORTAL_READ_ROLES: readonly Role[] = [
  'seller_owner',
  'seller_staff',
  'super_admin',
  'master_data_admin',
  'finance_admin',
  'store_manager',
];

export const PORTAL_ORDER_CREATE_ROLES: readonly Role[] = [
  'seller_owner',
  'seller_staff',
  'master_data_admin',
  'store_manager',
];

export const PORTAL_ASN_CREATE_ROLES: readonly Role[] = [
  'seller_owner',
  'seller_staff',
  'master_data_admin',
  'store_manager',
];

export const PORTAL_RMA_CREATE_ROLES: readonly Role[] = [
  'seller_owner',
  'seller_staff',
  'master_data_admin',
  'store_manager',
];

export const PORTAL_ADMIN_ROLES: readonly Role[] = [
  'master_data_admin',
  'finance_admin',
  'store_manager',
];

export const SELLER_PORTAL_ROLES: readonly Role[] = [
  'seller_owner',
  'seller_staff',
  'master_data_admin',
  'super_admin',
];

export const STORE_MANAGER_ROLES: readonly Role[] = [
  'store_manager',
  'super_admin',
  'master_data_admin',
];

export const STORE_RECEIVING_ROLES: readonly Role[] = [
  'store_manager',
  'store_receiver',
  'master_data_admin',
  'super_admin',
];

export const STORE_PICKPACK_ROLES: readonly Role[] = [
  'store_manager',
  'store_picker_packer',
  'master_data_admin',
  'super_admin',
];

export const STORE_OPERATIONS_ROLES: readonly Role[] = [
  'store_manager',
  'store_receiver',
  'store_picker_packer',
  'finance_admin',
  'master_data_admin',
  'super_admin',
];

export const PORTAL_NAV_ROLES: readonly Role[] = PORTAL_READ_ROLES;

export const CARRIER_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
  'store_picker_packer',
];
export const CARRIER_MANAGE_ROLES: readonly Role[] = ['super_admin', 'master_data_admin', 'store_manager'];
export const CARRIER_EXECUTE_ROLES: readonly Role[] = [
  'super_admin',
  'store_manager',
  'store_picker_packer',
];

export const DEV_TOOL_ROLES: readonly Role[] = ['super_admin'];

export const USER_READ_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];
export const USER_MANAGE_ROLES: readonly Role[] = [
  'super_admin',
  'master_data_admin',
  'store_manager',
];
export const USER_NAV_ROLES: readonly Role[] = USER_READ_ROLES;

export function resolveDefaultLandingPath(hasRole: (roles: readonly Role[]) => boolean): string {
  if (hasRole(['super_admin'])) {
    return '/admin';
  }
  if (hasRole(['master_data_admin'])) {
    return '/master-data/stores';
  }
  if (hasRole(['seller_owner', 'seller_staff'])) {
    return '/portal';
  }
  if (hasRole(['store_receiver']) && !hasRole(['store_manager', 'store_picker_packer'])) {
    return '/store/receiving';
  }
  if (hasRole(['store_manager', 'store_picker_packer', 'finance_admin'])) {
    return '/store/orders';
  }
  return '/dashboard';
}
