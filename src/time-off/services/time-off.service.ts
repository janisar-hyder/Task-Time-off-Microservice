import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { v4 as uuidv4 } from 'uuid';
import { EventEntity } from '../entities/event.entity';
import { TimeOffRequestProjection, RequestStatus } from '../entities/time-off-request.projection';
import { DimensionValidator } from './dimension-validator';
import { BalanceService } from './balance.service';
import { SubmitRequestDto } from '../dto/submit-request.dto';
import { RequestSubmittedEvent } from '../events/request-submitted.event';
import { ReservationConfirmedEvent } from '../events/reservation-confirmed.event';
import { RequestRejectedEvent } from '../events/request-rejected.event';
import {
  DuplicateRequestException,
  RequestNotFoundException,
  RequestStateException,
} from '../../common/interfaces/exceptions';

@Injectable()
export class TimeOffService {
  private readonly logger = new Logger(TimeOffService.name);

  constructor(
    @InjectRepository(EventEntity)
    private readonly eventRepo: Repository<EventEntity>,
    @InjectRepository(TimeOffRequestProjection)
    private readonly projectionRepo: Repository<TimeOffRequestProjection>,
    private readonly dimensionValidator: DimensionValidator,
    private readonly balanceService: BalanceService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  // ─── Event Store ──────────────────────────────────────────────────────────

  async appendEvent(
    aggregateId: string,
    version: number,
    event: object & { eventType: string },
  ): Promise<EventEntity> {
    const entity = this.eventRepo.create({
      id: uuidv4(),
      aggregateId,
      version,
      eventType: event.eventType,
      payload: JSON.stringify(event),
    });
    return this.eventRepo.save(entity);
  }

  // ─── Commands ─────────────────────────────────────────────────────────────

  async submitRequest(dto: SubmitRequestDto): Promise<TimeOffRequestProjection> {
    // Idempotency: check for existing request with same key
    const existing = await this.projectionRepo.findOne({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existing) {
      throw new DuplicateRequestException(existing.id);
    }

    // Validate dimensions
    await this.dimensionValidator.validate(dto.leaveType, dto.locationId);

    // Reserve balance (optimistic lock + HCM sync)
    const updatedBalance = await this.balanceService.reserve(
      dto.employeeId,
      dto.leaveType,
      dto.locationId,
      dto.quantity,
    );

    const requestId = uuidv4();
    const available = updatedBalance.totalHcmAvailable - updatedBalance.reserved - updatedBalance.deductedHcm;

    // Append events
    const submittedEvent = new RequestSubmittedEvent(
      requestId,
      dto.employeeId,
      dto.leaveType,
      dto.locationId,
      dto.fromDate,
      dto.toDate,
      dto.quantity,
      dto.idempotencyKey,
    );
    await this.appendEvent(requestId, 1, submittedEvent);

    const reservedEvent = new ReservationConfirmedEvent(requestId, available);
    await this.appendEvent(requestId, 2, reservedEvent);

    // Emit domain events (handler will build projection)
    this.eventEmitter.emit(RequestSubmittedEvent.EVENT_TYPE, submittedEvent);
    this.eventEmitter.emit(ReservationConfirmedEvent.EVENT_TYPE, reservedEvent);

    // Return projection (handler has already created it synchronously)
    const projection = await this.projectionRepo.findOne({ where: { id: requestId } });
    return projection!;
  }

  async rejectRequest(requestId: string, reason = 'MANUALLY_REJECTED'): Promise<TimeOffRequestProjection> {
    const projection = await this.projectionRepo.findOne({ where: { id: requestId } });
    if (!projection) throw new RequestNotFoundException(requestId);
    if (projection.status !== 'PENDING') {
      throw new RequestStateException(`Request ${requestId} is not in PENDING state (current: ${projection.status})`);
    }

    await this.balanceService.releaseReservation(
      projection.employeeId,
      projection.leaveType,
      projection.locationId,
      projection.quantity,
    );

    const evt = new RequestRejectedEvent(requestId, reason);
    await this.appendEvent(requestId, projection.eventVersion + 1, evt);
    this.eventEmitter.emit(RequestRejectedEvent.EVENT_TYPE, evt);

    const updated = await this.projectionRepo.findOne({ where: { id: requestId } });
    return updated!;
  }

  async getRequests(employeeId?: string, status?: string): Promise<TimeOffRequestProjection[]> {
    const where: FindOptionsWhere<TimeOffRequestProjection> = {};
    if (employeeId) where.employeeId = employeeId;
    if (status) where.status = status as RequestStatus;
    return this.projectionRepo.find({ where, order: { createdAt: 'DESC' } });
  }
}
