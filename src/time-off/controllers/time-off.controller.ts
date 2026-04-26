import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import { TimeOffService } from '../services/time-off.service';
import { BalanceService } from '../services/balance.service';
import { ApprovalSaga } from '../services/approval.saga';
import { SubmitRequestDto } from '../dto/submit-request.dto';
import { ApproveRequestDto } from '../dto/approve-request.dto';

@Controller('timeoff')
export class TimeOffController {
  constructor(
    private readonly timeOffService: TimeOffService,
    private readonly balanceService: BalanceService,
    private readonly approvalSaga: ApprovalSaga,
  ) {}

  /**
   * GET /timeoff/balances?employeeId=emp1
   * Returns available leave balances for an employee.
   */
  @Get('balances')
  async getBalances(@Query('employeeId') employeeId: string) {
    const balances = await this.balanceService.getBalances(employeeId);
    return balances;
  }

  /**
   * POST /timeoff/requests
   * Submit a new time-off request.
   */
  @Post('requests')
  @HttpCode(HttpStatus.CREATED)
  async submitRequest(@Body() dto: SubmitRequestDto) {
    return this.timeOffService.submitRequest(dto);
  }

  /**
   * GET /timeoff/requests?employeeId=emp1&status=PENDING
   * List time-off requests with optional filters.
   */
  @Get('requests')
  async getRequests(
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
  ) {
    return this.timeOffService.getRequests(employeeId, status);
  }

  /**
   * PUT /timeoff/requests/:id/approve
   * Trigger the approval saga for a pending request.
   */
  @Put('requests/:id/approve')
  async approveRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() _dto: ApproveRequestDto,
  ) {
    return this.approvalSaga.run(id);
  }

  /**
   * PUT /timeoff/requests/:id/reject
   * Manually reject a pending request.
   */
  @Put('requests/:id/reject')
  async rejectRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('reason') reason?: string,
  ) {
    return this.timeOffService.rejectRequest(id, reason ?? 'MANUALLY_REJECTED');
  }
}
