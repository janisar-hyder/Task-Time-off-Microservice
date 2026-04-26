import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ValidCombination } from '../entities/valid-combination.entity';
import { InvalidDimensionException } from '../../common/interfaces/exceptions';

@Injectable()
export class DimensionValidator {
  constructor(
    @InjectRepository(ValidCombination)
    private readonly validCombinationRepo: Repository<ValidCombination>,
  ) {}

  async validate(leaveType: string, locationId: string): Promise<void> {
    const combo = await this.validCombinationRepo.findOne({
      where: { leaveType, locationId },
    });
    if (!combo) {
      throw new InvalidDimensionException(leaveType, locationId);
    }
  }
}
