import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
} from 'typeorm';

@Entity('employee_balances')
export class EmployeeBalance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('varchar')
  employeeId: string;

  @Column('varchar')
  leaveType: string;

  @Column('varchar')
  locationId: string;

  /** Raw entitlement from HCM (totalEntitlement - usedInHcm) */
  @Column('float', { default: 0 })
  totalHcmAvailable: number;

  /** Quantity reserved by PENDING requests in this service */
  @Column('float', { default: 0 })
  reserved: number;

  /** Quantity already hard-deducted in HCM after approval */
  @Column('float', { default: 0 })
  deductedHcm: number;

  /** Optimistic-lock version counter */
  @Column('integer', { default: 0 })
  version: number;

  @UpdateDateColumn()
  lastSynced: Date;
}
