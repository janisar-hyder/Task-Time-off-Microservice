import { Type } from 'class-transformer';
import {
  IsArray,
  IsNumber,
  IsString,
  IsNotEmpty,
  Min,
  ValidateNested,
} from 'class-validator';

export class BatchSyncItemDto {
  @IsString()
  @IsNotEmpty()
  employeeId: string;

  @IsString()
  @IsNotEmpty()
  leaveType: string;

  @IsString()
  @IsNotEmpty()
  locationId: string;

  @IsNumber()
  @Min(0)
  totalEntitlement: number;

  @IsNumber()
  @Min(0)
  usedInHcm: number;
}

export class BatchSyncDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BatchSyncItemDto)
  items: BatchSyncItemDto[];
}
