import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { BatchReconciliationService } from '../services/batch-reconciliation.service';
import { BatchSyncDto } from '../dto/batch-sync.dto';

@Controller('internal/sync')
export class InternalSyncController {
  constructor(private readonly batchService: BatchReconciliationService) {}

  /**
   * POST /internal/sync/batch
   * Accepts a full balance snapshot from HCM and reconciles the local state.
   * This endpoint should be protected by network policy or an API key in production.
   */
  @Post('batch')
  @HttpCode(HttpStatus.OK)
  async batchSync(@Body() dto: BatchSyncDto) {
    return this.batchService.reconcile(dto.items);
  }
}
