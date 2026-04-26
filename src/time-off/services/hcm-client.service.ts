import { Injectable, Logger } from '@nestjs/common';
import { HcmBusinessException } from '../../common/interfaces/exceptions';
import { HcmBalance, HcmDeductResult } from '../../common/interfaces/hcm.interfaces';

interface DeductRecord {
  success: boolean;
  reference: string;
}

/** In-memory mock of an HCM (Workday/SAP) real-time API. */
@Injectable()
export class HcmClientService {
  private readonly logger = new Logger(HcmClientService.name);

  /**
   * Represents `(totalEntitlement - usedInHcm)` per dimension key.
   * Key: `${employeeId}:${leaveType}:${locationId}`
   */
  private readonly balances = new Map<string, number>([
    ['emp1:Annual Leave:Location1', 20],
    ['emp1:Sick Leave:Location1', 10],
    ['emp2:Annual Leave:Location1', 15],
    ['emp2:Annual Leave:Location2', 8],
    ['emp3:Annual Leave:Location1', 0],
  ]);

  /** Idempotency store for deductions */
  private readonly deductRecords = new Map<string, DeductRecord>();

  private key(employeeId: string, leaveType: string, locationId: string): string {
    return `${employeeId}:${leaveType}:${locationId}`;
  }

  async getBalance(employeeId: string, leaveType: string, locationId: string): Promise<HcmBalance> {
    const k = this.key(employeeId, leaveType, locationId);
    const available = this.balances.get(k) ?? 0;
    this.logger.debug(`HCM getBalance [${k}] = ${available}`);
    return { employeeId, leaveType, locationId, available };
  }

  async deduct(
    idempotencyKey: string,
    employeeId: string,
    leaveType: string,
    locationId: string,
    quantity: number,
  ): Promise<HcmDeductResult> {
    // Idempotency check
    if (this.deductRecords.has(idempotencyKey)) {
      this.logger.log(`HCM deduct idempotent hit [key=${idempotencyKey}]`);
      const record = this.deductRecords.get(idempotencyKey)!;
      return record;
    }

    const k = this.key(employeeId, leaveType, locationId);
    const available = this.balances.get(k) ?? 0;

    if (available < quantity) {
      this.logger.warn(`HCM deduct INSUFFICIENT_BALANCE [${k}] available=${available} requested=${quantity}`);
      throw new HcmBusinessException('INSUFFICIENT_BALANCE', `HCM balance insufficient: ${available} < ${quantity}`);
    }

    this.balances.set(k, available - quantity);
    const reference = `HCM-REF-${Date.now()}`;
    const result: DeductRecord = { success: true, reference };
    this.deductRecords.set(idempotencyKey, result);

    this.logger.log(`HCM deduct OK [${k}] qty=${quantity} ref=${reference}`);
    return result;
  }

  /**
   * Called by batch sync to reset the underlying entitlement for a dimension.
   * Simulates the HCM doing a full balance refresh.
   */
  setBatchBalance(employeeId: string, leaveType: string, locationId: string, newAvailable: number): void {
    const k = this.key(employeeId, leaveType, locationId);
    this.balances.set(k, newAvailable);
    this.logger.debug(`HCM batch balance set [${k}] = ${newAvailable}`);
  }
}
