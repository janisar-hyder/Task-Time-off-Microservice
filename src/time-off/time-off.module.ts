import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

// Entities
import { EventEntity } from './entities/event.entity';
import { TimeOffRequestProjection } from './entities/time-off-request.projection';
import { EmployeeBalance } from './entities/employee-balance.entity';
import { ValidCombination } from './entities/valid-combination.entity';

// Controllers
import { TimeOffController } from './controllers/time-off.controller';
import { InternalSyncController } from './controllers/internal-sync.controller';

// Services
import { TimeOffService } from './services/time-off.service';
import { BalanceService } from './services/balance.service';
import { ApprovalSaga } from './services/approval.saga';
import { BatchReconciliationService } from './services/batch-reconciliation.service';
import { DimensionValidator } from './services/dimension-validator';
import { HcmClientService } from './services/hcm-client.service';

// Handlers
import { TimeOffEventHandler } from './handlers/time-off-event.handler';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EventEntity,
      TimeOffRequestProjection,
      EmployeeBalance,
      ValidCombination,
    ]),
  ],
  controllers: [TimeOffController, InternalSyncController],
  providers: [
    TimeOffService,
    BalanceService,
    ApprovalSaga,
    BatchReconciliationService,
    DimensionValidator,
    HcmClientService,
    TimeOffEventHandler,
  ],
  exports: [HcmClientService, BalanceService],
})
export class TimeOffModule {}
