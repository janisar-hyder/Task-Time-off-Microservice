import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('valid_combinations')
export class ValidCombination {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('varchar')
  leaveType: string;

  @Column('varchar')
  locationId: string;
}
