import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { TimeOffRequestProjection } from '../entities/time-off-request.projection';
import { EventEntity } from '../entities/event.entity';
import { BalanceService } from './balance.service';
import { HcmClientService } from './hcm-client.service';
import { DimensionValidator } from './dimension-validator';
import { ApprovalStartedEvent } from '../events/approval-started.event';
import { HcmDeductedEvent } from '../events/hcm-deducted.event';
import { HcmDeductionFailedEvent } from '../events/hcm-deduction-failed.event';
import { RequestApprovedEvent } from '../events/request-approved.event';
import { RequestRejectedEvent } from '../events/request-rejected.event';
import { HcmBusinessException, RequestNotFoundException, RequestStateException } from '../../common/interfaces/exceptions';

@Injectable()
export class ApprovalSaga {
  private readonly logger = new Logger(ApprovalSaga.name);

  constructor(
    @InjectRepository(TimeOffRequestProjection)
    private readonly projectionRepo: Repository<TimeOffRequestProjection>,
    @InjectRepository(EventEntity)
    private readonly eventRepo: Repository<EventEntity>,
    private readonly balanceService: BalanceService,
    private readonly hcmClient: HcmClientService,
    private readonly dimensionValidator: DimensionValidator,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async run(requestId: string): Promise<TimeOffRequestProjection> {
    // Step 1: Load projection and validate state
    const projection = await this.projectionRepo.findOne({ where: { id: requestId } });
    if (!projection) throw new RequestNotFoundException(requestId);
    if (projection.status !== 'PENDING') {
      throw new RequestStateException(
        `Request ${requestId} cannot be approved in state '${projection.status}'`,
      );
    }

    // Step 2: Re-validate dimensions (defensive)
    await this.dimensionValidator.validate(projection.leaveType, projection.locationId);

    // Step 3: Re-check HCM balance before deducting
    const hcmBalance = await this.hcmClient.getBalance(
      projection.employeeId,
      projection.leaveType,
      projection.locationId,
    );

    if (hcmBalance.available < projection.quantity) {
      this.logger.warn(
        `Approval saga: HCM balance insufficient at approval time for request ${requestId}. ` +
          `HCM available: ${hcmBalance.available}, needed: ${projection.quantity}`,
      );
      await this.handleDeductionFailure(projection, 'HCM_BALANCE_INSUFFICIENT_AT_APPROVAL');
      const updated = await this.projectionRepo.findOne({ where: { id: requestId } });
      return updated!;
    }

    // Step 4: Emit ApprovalStartedEvent
    const startedEvt = new ApprovalStartedEvent(requestId);
    await this.appendEvent(requestId, projection.eventVersion + 1, startedEvt);
    this.eventEmitter.emit(ApprovalStartedEvent.EVENT_TYPE, startedEvt);

    // Step 5: Call HCM to deduct
    try {
      const result = await this.hcmClient.deduct(
        requestId, // use requestId as idempotency key
        projection.employeeId,
        projection.leaveType,
        projection.locationId,
        projection.quantity,
      );

      // Step 6: Success — emit HcmDeducted and RequestApproved
      const deductedEvt = new HcmDeductedEvent(requestId, result.reference);
      await this.appendEvent(requestId, projection.eventVersion + 2, deductedEvt);
      this.eventEmitter.emit(HcmDeductedEvent.EVENT_TYPE, deductedEvt);

      const approvedEvt = new RequestApprovedEvent(requestId);
      await this.appendEvent(requestId, projection.eventVersion + 3, approvedEvt);
      this.eventEmitter.emit(RequestApprovedEvent.EVENT_TYPE, approvedEvt);

      // Convert reservation → hard deduction on local balance
      await this.balanceService.confirmDeduction(
        projection.employeeId,
        projection.leaveType,
        projection.locationId,
        projection.quantity,
      );
    } catch (err) {
      if (err instanceof HcmBusinessException && err.code === 'INSUFFICIENT_BALANCE') {
        // Step 7: HCM business rejection — release and mark APPROVAL_FAILED
        await this.handleDeductionFailure(projection, `HCM_INSUFFICIENT_BALANCE: ${err.message}`);
      } else {
        // Step 8: Network / transient error — propagate to let caller retry
        this.logger.error(`Approval saga transient error for request ${requestId}`, err);
        throw err;
      }
    }

    const updated = await this.projectionRepo.findOne({ where: { id: requestId } });
    return updated!;
  }

  private async handleDeductionFailure(projection: TimeOffRequestProjection, reason: string): Promise<void> {
    // Release reservation
    await this.balanceService.releaseReservation(
      projection.employeeId,
      projection.leaveType,
      projection.locationId,
      projection.quantity,
    );

    const failedEvt = new HcmDeductionFailedEvent(projection.id, reason);
    await this.appendEvent(projection.id, projection.eventVersion + 2, failedEvt);
    this.eventEmitter.emit(HcmDeductionFailedEvent.EVENT_TYPE, failedEvt);
  }

  private async appendEvent(
    aggregateId: string,
    version: number,
    event: object & { eventType: string },
  ): Promise<void> {
    const { v4: uuidv4 } = await import('uuid');
    const entity = this.eventRepo.create({
      id: uuidv4(),
      aggregateId,
      version,
      eventType: event.eventType,
      payload: JSON.stringify(event),
    });
    await this.eventRepo.save(entity);
  }
}
