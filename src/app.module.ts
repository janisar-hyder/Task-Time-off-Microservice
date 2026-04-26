import { Module, OnModuleInit, Logger } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { databaseConfig } from './config/database.config';
import { TimeOffModule } from './time-off/time-off.module';
import { ValidCombination } from './time-off/entities/valid-combination.entity';
import { EmployeeBalance } from './time-off/entities/employee-balance.entity';

@Module({
  imports: [
    TypeOrmModule.forRoot(databaseConfig),
    TypeOrmModule.forFeature([ValidCombination, EmployeeBalance]),
    EventEmitterModule.forRoot({
      wildcard: false,
      delimiter: '.',
      newListener: false,
      removeListener: false,
      maxListeners: 20,
      verboseMemoryLeak: true,
      ignoreErrors: false,
    }),
    TimeOffModule,
  ],
})
export class AppModule implements OnModuleInit {
  private readonly logger = new Logger(AppModule.name);

  constructor(
    @InjectRepository(ValidCombination)
    private readonly validCombinationRepo: Repository<ValidCombination>,
    @InjectRepository(EmployeeBalance)
    private readonly balanceRepo: Repository<EmployeeBalance>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.seedValidCombinations();
    await this.seedInitialBalances();
  }

  private async seedValidCombinations(): Promise<void> {
    const count = await this.validCombinationRepo.count();
    if (count > 0) return;

    const combinations = [
      { leaveType: 'Annual Leave', locationId: 'Location1' },
      { leaveType: 'Annual Leave', locationId: 'Location2' },
      { leaveType: 'Sick Leave', locationId: 'Location1' },
      { leaveType: 'Sick Leave', locationId: 'Location2' },
      { leaveType: 'Maternity Leave', locationId: 'Location1' },
      { leaveType: 'Paternity Leave', locationId: 'Location1' },
    ];

    for (const combo of combinations) {
      const entity = this.validCombinationRepo.create(combo);
      await this.validCombinationRepo.save(entity);
    }

    this.logger.log(`Seeded ${combinations.length} valid dimension combinations`);
  }

  private async seedInitialBalances(): Promise<void> {
    const count = await this.balanceRepo.count();
    if (count > 0) return;

    const balances = [
      { employeeId: 'emp1', leaveType: 'Annual Leave', locationId: 'Location1', totalHcmAvailable: 20 },
      { employeeId: 'emp1', leaveType: 'Sick Leave', locationId: 'Location1', totalHcmAvailable: 10 },
      { employeeId: 'emp2', leaveType: 'Annual Leave', locationId: 'Location1', totalHcmAvailable: 15 },
      { employeeId: 'emp2', leaveType: 'Annual Leave', locationId: 'Location2', totalHcmAvailable: 8 },
      { employeeId: 'emp3', leaveType: 'Annual Leave', locationId: 'Location1', totalHcmAvailable: 0 },
    ];

    for (const b of balances) {
      const entity = this.balanceRepo.create({
        ...b,
        reserved: 0,
        deductedHcm: 0,
        version: 0,
      });
      await this.balanceRepo.save(entity);
    }

    this.logger.log(`Seeded ${balances.length} initial employee balances`);
  }
}
