import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { TimeOffService } from '../services/time-off.service';
import { BalanceService } from '../services/balance.service';
import { DimensionValidator } from '../services/dimension-validator';
import { HcmClientService } from '../services/hcm-client.service';
import { EventEntity } from '../entities/event.entity';
import { TimeOffRequestProjection } from '../entities/time-off-request.projection';
import { EmployeeBalance } from '../entities/employee-balance.entity';
import { ApprovalSaga } from '../services/approval.saga';
import { BatchReconciliationService } from '../services/batch-reconciliation.service';
import {
  InsufficientBalanceException,
  InvalidDimensionException,
} from '../../common/interfaces/exceptions';
import { SubmitRequestDto } from '../dto/submit-request.dto';
import { BatchSyncItemDto } from '../dto/batch-sync.dto';

// ─── Helpers ───────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mockRepo(): any {
  return {
    find: jest.fn(),
    findOne: jest.fn(),
    findOneOrFail: jest.fn(),
    create: jest.fn((data: unknown) => data),
    save: jest.fn(async (entity: unknown) => entity),
    update: jest.fn(),
    count: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
}

// ─── TimeOffService unit tests ─────────────────────────────────────────────

describe('TimeOffService', () => {
  let service: TimeOffService;
  let balanceService: { reserve: jest.Mock; releaseReservation: jest.Mock };
  let dimensionValidator: { validate: jest.Mock };
  let eventEmitter: { emit: jest.Mock };
  let eventRepo: ReturnType<typeof mockRepo>;
  let projectionRepo: ReturnType<typeof mockRepo>;

  beforeEach(async () => {
    eventRepo = mockRepo();
    projectionRepo = mockRepo();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TimeOffService,
        { provide: getRepositoryToken(EventEntity), useValue: eventRepo },
        { provide: getRepositoryToken(TimeOffRequestProjection), useValue: projectionRepo },
        { provide: DimensionValidator, useValue: { validate: jest.fn() } },
        { provide: BalanceService, useValue: { reserve: jest.fn(), releaseReservation: jest.fn() } },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
      ],
    }).compile();

    service = module.get<TimeOffService>(TimeOffService);
    balanceService = module.get(BalanceService);
    dimensionValidator = module.get(DimensionValidator);
    eventEmitter = module.get(EventEmitter2);
  });

  const dto: SubmitRequestDto = {
    employeeId: 'emp1',
    leaveType: 'Annual Leave',
    locationId: 'Location1',
    fromDate: '2025-06-01',
    toDate: '2025-06-05',
    quantity: 5,
    idempotencyKey: 'idem-001',
  };

  describe('submitRequest', () => {
    it('should submit a request successfully', async () => {
      const fakeBalance: EmployeeBalance = {
        id: 'bal-1',
        employeeId: 'emp1',
        leaveType: 'Annual Leave',
        locationId: 'Location1',
        totalHcmAvailable: 20,
        reserved: 5,
        deductedHcm: 0,
        version: 1,
        lastSynced: new Date(),
      };

      const fakeProjection: TimeOffRequestProjection = {
        id: 'req-001',
        employeeId: dto.employeeId,
        leaveType: dto.leaveType,
        locationId: dto.locationId,
        fromDate: dto.fromDate,
        toDate: dto.toDate,
        quantity: dto.quantity,
        status: 'PENDING',
        idempotencyKey: dto.idempotencyKey,
        hcmReference: null,
        rejectionReason: null,
        eventVersion: 2,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      projectionRepo.findOne
        .mockResolvedValueOnce(null) // idempotency check
        .mockResolvedValueOnce(fakeProjection); // return after save

      dimensionValidator.validate.mockResolvedValue(undefined);
      balanceService.reserve.mockResolvedValue(fakeBalance);

      const result = await service.submitRequest(dto);

      expect(dimensionValidator.validate).toHaveBeenCalledWith(dto.leaveType, dto.locationId);
      expect(balanceService.reserve).toHaveBeenCalledWith(
        dto.employeeId, dto.leaveType, dto.locationId, dto.quantity,
      );
      expect(result.status).toBe('PENDING');
      expect(eventEmitter.emit).toHaveBeenCalledTimes(2);
    });

    it('should throw InsufficientBalanceException when balance is too low', async () => {
      projectionRepo.findOne.mockResolvedValueOnce(null);
      dimensionValidator.validate.mockResolvedValue(undefined);
      balanceService.reserve.mockRejectedValue(new InsufficientBalanceException());

      await expect(service.submitRequest(dto)).rejects.toBeInstanceOf(InsufficientBalanceException);
    });

    it('should throw InvalidDimensionException for invalid leave type + location', async () => {
      projectionRepo.findOne.mockResolvedValueOnce(null);
      dimensionValidator.validate.mockRejectedValue(
        new InvalidDimensionException(dto.leaveType, dto.locationId),
      );

      await expect(service.submitRequest(dto)).rejects.toBeInstanceOf(InvalidDimensionException);
    });
  });
});

// ─── ApprovalSaga unit tests ────────────────────────────────────────────────

describe('ApprovalSaga', () => {
  let saga: ApprovalSaga;
  let projectionRepo: ReturnType<typeof mockRepo>;
  let eventRepo: ReturnType<typeof mockRepo>;
  let balanceService: { releaseReservation: jest.Mock; confirmDeduction: jest.Mock };
  let hcmClient: { getBalance: jest.Mock; deduct: jest.Mock };
  let dimensionValidator: { validate: jest.Mock };
  let eventEmitter: { emit: jest.Mock };

  const pendingProjection: TimeOffRequestProjection = {
    id: 'req-approve-1',
    employeeId: 'emp1',
    leaveType: 'Annual Leave',
    locationId: 'Location1',
    fromDate: '2025-07-01',
    toDate: '2025-07-03',
    quantity: 3,
    status: 'PENDING',
    idempotencyKey: 'idem-approve-1',
    hcmReference: null,
    rejectionReason: null,
    eventVersion: 2,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    projectionRepo = mockRepo();
    eventRepo = mockRepo();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ApprovalSaga,
        { provide: getRepositoryToken(TimeOffRequestProjection), useValue: projectionRepo },
        { provide: getRepositoryToken(EventEntity), useValue: eventRepo },
        { provide: BalanceService, useValue: { releaseReservation: jest.fn(), confirmDeduction: jest.fn() } },
        { provide: HcmClientService, useValue: { getBalance: jest.fn(), deduct: jest.fn() } },
        { provide: DimensionValidator, useValue: { validate: jest.fn() } },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
      ],
    }).compile();

    saga = module.get<ApprovalSaga>(ApprovalSaga);
    balanceService = module.get(BalanceService);
    hcmClient = module.get(HcmClientService);
    dimensionValidator = module.get(DimensionValidator);
    eventEmitter = module.get(EventEmitter2);
  });

  it('should approve a request and deduct from HCM', async () => {
    const approvedProjection = { ...pendingProjection, status: 'APPROVED' as const };
    projectionRepo.findOne
      .mockResolvedValueOnce(pendingProjection)
      .mockResolvedValueOnce(approvedProjection);
    dimensionValidator.validate.mockResolvedValue(undefined);
    hcmClient.getBalance.mockResolvedValue({ available: 20 });
    hcmClient.deduct.mockResolvedValue({ success: true, reference: 'HCM-REF-123' });

    const result = await saga.run('req-approve-1');

    expect(hcmClient.deduct).toHaveBeenCalledWith(
      'req-approve-1', 'emp1', 'Annual Leave', 'Location1', 3,
    );
    expect(balanceService.confirmDeduction).toHaveBeenCalled();
    expect(result.status).toBe('APPROVED');
  });
});

// ─── BatchReconciliationService unit tests ─────────────────────────────────

describe('BatchReconciliationService', () => {
  let service: BatchReconciliationService;
  let eventEmitter: { emit: jest.Mock };
  let hcmClient: { setBatchBalance: jest.Mock };

  const pendingRequest: TimeOffRequestProjection = {
    id: 'req-batch-1',
    employeeId: 'emp1',
    leaveType: 'Annual Leave',
    locationId: 'Location1',
    fromDate: '2025-08-01',
    toDate: '2025-08-05',
    quantity: 10,
    status: 'PENDING',
    idempotencyKey: 'batch-idem-1',
    hcmReference: null,
    rejectionReason: null,
    eventVersion: 2,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const existingBalance: EmployeeBalance = {
    id: 'bal-batch-1',
    employeeId: 'emp1',
    leaveType: 'Annual Leave',
    locationId: 'Location1',
    totalHcmAvailable: 20,
    reserved: 10,
    deductedHcm: 0,
    version: 1,
    lastSynced: new Date(),
  };

  const mockManager = {
    findOne: jest.fn(),
    find: jest.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    create: jest.fn((_entity: any, data: unknown) => data),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    save: jest.fn(async (_entity: any, entity: unknown) => entity),
  };

  const mockDataSource = {
    transaction: jest.fn(),
  };

  beforeEach(async () => {
    mockManager.findOne.mockReset();
    mockManager.find.mockReset();
    mockManager.create.mockReset().mockImplementation((_: unknown, data: unknown) => data);
    mockManager.save.mockReset().mockImplementation(async (_: unknown, entity: unknown) => entity);
    mockDataSource.transaction.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BatchReconciliationService,
        { provide: getRepositoryToken(EmployeeBalance), useValue: mockRepo() },
        { provide: getRepositoryToken(TimeOffRequestProjection), useValue: mockRepo() },
        { provide: getRepositoryToken(EventEntity), useValue: mockRepo() },
        { provide: HcmClientService, useValue: { setBatchBalance: jest.fn() } },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<BatchReconciliationService>(BatchReconciliationService);
    hcmClient = module.get(HcmClientService);
    eventEmitter = module.get(EventEmitter2);
  });

  it('should auto-reject pending requests when HCM balance drops', async () => {
    // newTotalHcmAvailable = 5 - 0 = 5; totalPending = 10; expectedAvailable = -5 → reject
    mockDataSource.transaction.mockImplementationOnce(async (fn: Function) => {
      mockManager.findOne.mockResolvedValue({ ...existingBalance });
      mockManager.find.mockResolvedValue([{ ...pendingRequest }]);
      return fn(mockManager);
    });

    const item: BatchSyncItemDto = {
      employeeId: 'emp1',
      leaveType: 'Annual Leave',
      locationId: 'Location1',
      totalEntitlement: 5,
      usedInHcm: 0,
    };

    const result = await service.reconcile([item]);

    expect(result.autoRejected).toBe(1);
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      'REQUEST_REJECTED',
      expect.objectContaining({ reason: 'BALANCE_DECREASED_DUE_TO_SYNC' }),
    );
  });
});
