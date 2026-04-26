import { IsString, IsOptional } from 'class-validator';

export class ApproveRequestDto {
  @IsString()
  @IsOptional()
  managerId?: string;
}
