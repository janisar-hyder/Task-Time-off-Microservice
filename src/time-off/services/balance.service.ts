import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EmployeeBalance } from '../entities/employee-balance.entity';
import { HcmClientService } from './hcm-client.service';
import { InsufficientBalanceException } from '../../common/interfaces/exceptions';

export interface BalanceView {
  leaveType: string;
  locationId: string;
  available: number;
  reserved: number;
  deductedHcm: number;
  totalHcmAvailable: number;
  lastSynced: Date;
}

@Injectable()
export class BalanceService {
  private readonly logger = new Logger(BalanceService.name);

  constructor(
    @InjectRepository(EmployeeBalance)
    private readonly balanceRepo: Repository<EmployeeBalance>,
    private readonly hcmClient: HcmClientService,
  ) {}

  /** Returns available balances for an employee. */
  async getBalances(employeeId: string): Promise<BalanceView[]> {
    const rows = await this.balanceRepo.find({ where: { employeeId } });
    return rows.map((r) => ({
      leaveType: r.leaveType,
      locationId: r.locationId,
      available: r.totalHcmAvailable - r.reserved - r.deductedHcm,
      reserved: r.reserved,
      deductedHcm: r.deductedHcm,
      totalHcmAvailable: r.totalHcmAvailable,
      lastSynced: r.lastSynced,
    }));
  }

  /**
   * Performs an optimistic-lock reservation.
   * 1. Fetches current HCM balance and updates totalHcmAvailable if it differs.
   * 2. Attempts the reservation in a single UPDATE statement.
   * 3. Throws InsufficientBalanceException if balance or version mismatch.
   */
  async reserve(
    employeeId: string,
    leaveType: string,
    locationId: string,
    quantity: number,
  ): Promise<EmployeeBalance> {
    // Fetch from HCM and sync
    const hcmBalance = await this.hcmClient.getBalance(employeeId, leaveType, locationId);
    let balance = await this.balanceRepo.findOne({ where: { employeeId, leaveType, locationId } });

    if (!balance) {
      // Auto-create the balance row from HCM data
      balance = this.balanceRepo.create({
        employeeId,
        leaveType,
        locationId,
        totalHcmAvailable: hcmBalance.available,
        reserved: 0,
        deductedHcm: 0,
        version: 0,
      });
      balance = await this.balanceRepo.save(balance);
    } else if (balance.totalHcmAvailable !== hcmBalance.available) {
      // Defensive: HCM has a different balance – update it before reserving
      this.logger.warn(
        `Balance drift detected for ${employeeId}/${leaveType}/${locationId}: ` +
          `stored=${balance.totalHcmAvailable} hcm=${hcmBalance.available}`,
      );
      await this.balanceRepo.update(balance.id, {
        totalHcmAvailable: hcmBalance.available,
      });
      balance.totalHcmAvailable = hcmBalance.available;
    }

    // Optimistic-lock reservation
    const result = await this.balanceRepo
      .createQueryBuilder()
      .update(EmployeeBalance)
      .set({
        reserved: () => `reserved + ${quantity}`,
        version: () => `version + 1`,
      })
      .where(
        'employeeId = :employeeId AND leaveType = :leaveType AND locationId = :locationId AND version = :version',
        { employeeId, leaveType, locationId, version: balance.version },
      )
      .andWhere('(totalHcmAvailable - reserved - deductedHcm) >= :quantity', { quantity })
      .execute();

    if (result.affected === 0) {
      throw new InsufficientBalanceException();
    }

    const updated = await this.balanceRepo.findOneOrFail({ where: { employeeId, leaveType, locationId } });
    return updated;
  }

  /**
   * Releases a previously-held reservation (used on rejection / approval failure).
   */
  async releaseReservation(
    employeeId: string,
    leaveType: string,
    locationId: string,
    quantity: number,
  ): Promise<void> {
    await this.balanceRepo
      .createQueryBuilder()
      .update(EmployeeBalance)
      .set({
        reserved: () => `MAX(0, reserved - ${quantity})`,
        version: () => `version + 1`,
      })
      .where('employeeId = :employeeId AND leaveType = :leaveType AND locationId = :locationId', {
        employeeId,
        leaveType,
        locationId,
      })
      .execute();
  }

  /**
   * Converts a reservation to a hard HCM deduction on the projection side.
   * (The actual HCM deduction is done by the saga via HcmClientService.)
   */
  async confirmDeduction(
    employeeId: string,
    leaveType: string,
    locationId: string,
    quantity: number,
  ): Promise<void> {
    await this.balanceRepo
      .createQueryBuilder()
      .update(EmployeeBalance)
      .set({
        reserved: () => `MAX(0, reserved - ${quantity})`,
        deductedHcm: () => `deductedHcm + ${quantity}`,
        version: () => `version + 1`,
      })
      .where('employeeId = :employeeId AND leaveType = :leaveType AND locationId = :locationId', {
        employeeId,
        leaveType,
        locationId,
      })
      .execute();
  }

  /** Used by batch reconciliation to upsert balance row. */
  async upsertBalance(
    employeeId: string,
    leaveType: string,
    locationId: string,
    totalHcmAvailable: number,
  ): Promise<EmployeeBalance> {
    let balance = await this.balanceRepo.findOne({ where: { employeeId, leaveType, locationId } });
    if (!balance) {
      balance = this.balanceRepo.create({ employeeId, leaveType, locationId, totalHcmAvailable, reserved: 0, deductedHcm: 0, version: 0 });
    } else {
      balance.totalHcmAvailable = totalHcmAvailable;
    }
    return this.balanceRepo.save(balance);
  }
}
