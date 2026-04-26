import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TimeOffRequestProjection } from '../entities/time-off-request.projection';
import { RequestSubmittedEvent } from '../events/request-submitted.event';
import { ReservationConfirmedEvent } from '../events/reservation-confirmed.event';
import { ApprovalStartedEvent } from '../events/approval-started.event';
import { HcmDeductedEvent } from '../events/hcm-deducted.event';
import { HcmDeductionFailedEvent } from '../events/hcm-deduction-failed.event';
import { RequestApprovedEvent } from '../events/request-approved.event';
import { RequestRejectedEvent } from '../events/request-rejected.event';
import { BalanceReconciledEvent } from '../events/balance-reconciled.event';

@Injectable()
export class TimeOffEventHandler {
  private readonly logger = new Logger(TimeOffEventHandler.name);

  constructor(
    @InjectRepository(TimeOffRequestProjection)
    private readonly projectionRepo: Repository<TimeOffRequestProjection>,
  ) {}

  @OnEvent(RequestSubmittedEvent.EVENT_TYPE, { async: false })
  async onRequestSubmitted(event: RequestSubmittedEvent): Promise<void> {
    this.logger.debug(`Handling ${event.eventType} for request ${event.requestId}`);
    const projection = this.projectionRepo.create({
      id: event.requestId,
      employeeId: event.employeeId,
      leaveType: event.leaveType,
      locationId: event.locationId,
      fromDate: event.fromDate,
      toDate: event.toDate,
      quantity: event.quantity,
      status: 'PENDING',
      idempotencyKey: event.idempotencyKey,
      hcmReference: null,
      rejectionReason: null,
      eventVersion: 1,
    });
    await this.projectionRepo.save(projection);
  }

  @OnEvent(ReservationConfirmedEvent.EVENT_TYPE, { async: false })
  async onReservationConfirmed(event: ReservationConfirmedEvent): Promise<void> {
    this.logger.debug(`Handling ${event.eventType} for request ${event.requestId}`);
    await this.projectionRepo.update(event.requestId, { eventVersion: 2 });
  }

  @OnEvent(ApprovalStartedEvent.EVENT_TYPE, { async: false })
  async onApprovalStarted(event: ApprovalStartedEvent): Promise<void> {
    this.logger.debug(`Handling ${event.eventType} for request ${event.requestId}`);
    await this.projectionRepo.update(event.requestId, { eventVersion: (await this.getVersion(event.requestId)) + 1 });
  }

  @OnEvent(HcmDeductedEvent.EVENT_TYPE, { async: false })
  async onHcmDeducted(event: HcmDeductedEvent): Promise<void> {
    this.logger.debug(`Handling ${event.eventType} for request ${event.requestId}`);
    await this.projectionRepo.update(event.requestId, { hcmReference: event.hcmReference });
  }

  @OnEvent(HcmDeductionFailedEvent.EVENT_TYPE, { async: false })
  async onHcmDeductionFailed(event: HcmDeductionFailedEvent): Promise<void> {
    this.logger.log(`Handling ${event.eventType} for request ${event.requestId}: ${event.reason}`);
    await this.projectionRepo.update(event.requestId, {
      status: 'APPROVAL_FAILED',
      rejectionReason: event.reason,
    });
  }

  @OnEvent(RequestApprovedEvent.EVENT_TYPE, { async: false })
  async onRequestApproved(event: RequestApprovedEvent): Promise<void> {
    this.logger.log(`Handling ${event.eventType} for request ${event.requestId}`);
    await this.projectionRepo.update(event.requestId, { status: 'APPROVED' });
  }

  @OnEvent(RequestRejectedEvent.EVENT_TYPE, { async: false })
  async onRequestRejected(event: RequestRejectedEvent): Promise<void> {
    this.logger.log(`Handling ${event.eventType} for request ${event.requestId}: ${event.reason}`);
    await this.projectionRepo.update(event.requestId, {
      status: 'REJECTED',
      rejectionReason: event.reason,
    });
  }

  @OnEvent(BalanceReconciledEvent.EVENT_TYPE, { async: false })
  onBalanceReconciled(event: BalanceReconciledEvent): void {
    this.logger.log(
      `Balance reconciled for ${event.employeeId}/${event.leaveType}/${event.locationId}: ` +
        `newAvailable=${event.newTotalHcmAvailable}, adjustments=${event.adjustmentsApplied}`,
    );
  }

  private async getVersion(requestId: string): Promise<number> {
    const proj = await this.projectionRepo.findOne({ where: { id: requestId } });
    return proj?.eventVersion ?? 0;
  }
}
