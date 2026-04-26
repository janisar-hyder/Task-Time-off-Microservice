export interface HcmBalance {
  employeeId: string;
  leaveType: string;
  locationId: string;
  available: number;
}

export interface HcmDeductResult {
  success: boolean;
  reference: string;
}

export interface BatchSyncItem {
  employeeId: string;
  leaveType: string;
  locationId: string;
  totalEntitlement: number;
  usedInHcm: number;
}
