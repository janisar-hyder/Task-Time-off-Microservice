import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { v4 as uuidv4 } from 'uuid';
import { EmployeeBalance } from '../entities/employee-balance.entity';
import { TimeOffRequestProjection } from '../entities/time-off-request.projection';
import { EventEntity } from '../entities/event.entity';
import { HcmClientService } from './hcm-client.service';
import { BatchSyncItemDto } from '../dto/batch-sync.dto';
import { BalanceReconciledEvent } from '../events/balance-reconciled.event';
import { RequestRejectedEvent } from '../events/request-rejected.event';

export interface BatchSyncResult {
  processed: number;
  autoRejected: number;
  summary: Array<{
    employeeId: string;
    leaveType: string;
    locationId: string;
    newAvailable: number;
    autoRejected: number;
  }>;
}

@Injectable()
export class BatchReconciliationService {
  private readonly logger = new Logger(BatchReconciliationService.name);

  constructor(
    @InjectRepository(EmployeeBalance)
    private readonly balanceRepo: Repository<EmployeeBalance>,
    @InjectRepository(TimeOffRequestProjection)
    private readonly projectionRepo: Repository<TimeOffRequestProjection>,
    @InjectRepository(EventEntity)
    private readonly eventRepo: Repository<EventEntity>,
    private readonly hcmClient: HcmClientService,
    private readonly eventEmitter: EventEmitter2,
    private readonly dataSource: DataSource,
  ) {}

  async reconcile(items: BatchSyncItemDto[]): Promise<BatchSyncResult> {
    const result: BatchSyncResult = {
      processed: items.length,
      autoRejected: 0,
      summary: [],
    };

    for (const item of items) {
      const newTotalHcmAvailable = item.totalEntitlement - item.usedInHcm;

      await this.dataSource.transaction(async (manager) => {
        // 1. Upsert balance
        let balance = await manager.findOne(EmployeeBalance, {
          where: { employeeId: item.employeeId, leaveType: item.leaveType, locationId: item.locationId },
        });

        if (!balance) {
          balance = manager.create(EmployeeBalance, {
            employeeId: item.employeeId,
            leaveType: item.leaveType,
            locationId: item.locationId,
            totalHcmAvailable: newTotalHcmAvailable,
            reserved: 0,
            deductedHcm: 0,
            version: 0,
          });
        } else {
          balance.totalHcmAvailable = newTotalHcmAvailable;
        }
        balance = await manager.save(EmployeeBalance, balance);

        // 2. Load pending requests for this dimension
        const pendingRequests = await manager.find(TimeOffRequestProjection, {
          where: {
            employeeId: item.employeeId,
            leaveType: item.leaveType,
            locationId: item.locationId,
            status: 'PENDING',
          },
          order: { createdAt: 'ASC' }, // oldest first for auto-rejection
        });

        const totalPending = pendingRequests.reduce((sum, r) => sum + r.quantity, 0);
        let expectedAvailable = newTotalHcmAvailable - totalPending;

        // 3. Auto-reject oldest pending until expectedAvailable >= 0
        let autoRejectedCount = 0;
        for (const req of pendingRequests) {
          if (expectedAvailable >= 0) break;

          this.logger.warn(
            `Batch sync auto-rejecting request ${req.id} (employeeId=${req.employeeId}) ` +
              `due to balance decrease. Expected available: ${expectedAvailable}`,
          );

          // Update projection
          req.status = 'REJECTED';
          req.rejectionReason = 'BALANCE_DECREASED_DUE_TO_SYNC';
          await manager.save(TimeOffRequestProjection, req);

          // Release reservation on balance
          balance.reserved = Math.max(0, balance.reserved - req.quantity);
          await manager.save(EmployeeBalance, balance);

          // Append event
          const evt = new RequestRejectedEvent(req.id, 'BALANCE_DECREASED_DUE_TO_SYNC');
          const eventEntity = manager.create(EventEntity, {
            id: uuidv4(),
            aggregateId: req.id,
            version: req.eventVersion + 1,
            eventType: RequestRejectedEvent.EVENT_TYPE,
            payload: JSON.stringify(evt),
          });
          await manager.save(EventEntity, eventEntity);
          this.eventEmitter.emit(RequestRejectedEvent.EVENT_TYPE, evt);

          expectedAvailable += req.quantity;
          autoRejectedCount++;
        }

        // 4. Also update HCM mock internal state
        this.hcmClient.setBatchBalance(item.employeeId, item.leaveType, item.locationId, newTotalHcmAvailable);

        // 5. Emit BalanceReconciledEvent
        const reconciledEvt = new BalanceReconciledEvent(
          item.employeeId,
          item.leaveType,
          item.locationId,
          newTotalHcmAvailable,
          autoRejectedCount,
        );
        const reconciledEntity = manager.create(EventEntity, {
          id: uuidv4(),
          aggregateId: `${item.employeeId}:${item.leaveType}:${item.locationId}`,
          version: 1,
          eventType: BalanceReconciledEvent.EVENT_TYPE,
          payload: JSON.stringify(reconciledEvt),
        });
        await manager.save(EventEntity, reconciledEntity);
        this.eventEmitter.emit(BalanceReconciledEvent.EVENT_TYPE, reconciledEvt);

        result.autoRejected += autoRejectedCount;
        result.summary.push({
          employeeId: item.employeeId,
          leaveType: item.leaveType,
          locationId: item.locationId,
          newAvailable: expectedAvailable,
          autoRejected: autoRejectedCount,
        });
      });
    }

    return result;
  }
}
