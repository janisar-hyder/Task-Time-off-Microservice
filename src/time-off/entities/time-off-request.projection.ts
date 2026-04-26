import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export type RequestStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'APPROVAL_FAILED';

@Entity('time_off_request_projections')
export class TimeOffRequestProjection {
  @PrimaryColumn('varchar')
  id: string;

  @Column('varchar')
  employeeId: string;

  @Column('varchar')
  leaveType: string;

  @Column('varchar')
  locationId: string;

  @Column('varchar')
  fromDate: string;

  @Column('varchar')
  toDate: string;

  @Column('float')
  quantity: number;

  @Column('varchar')
  status: RequestStatus;

  @Column('varchar', { nullable: true })
  idempotencyKey: string;

  @Column('varchar', { nullable: true })
  hcmReference: string | null;

  @Column('varchar', { nullable: true })
  rejectionReason: string | null;

  @Column('integer', { default: 0 })
  eventVersion: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
