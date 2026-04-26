import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity('events')
export class EventEntity {
  @PrimaryColumn('varchar')
  id: string;

  @Column('varchar')
  aggregateId: string;

  @Column('integer')
  version: number;

  @Column('varchar')
  eventType: string;

  @Column('text')
  payload: string;

  @CreateDateColumn()
  createdAt: Date;
}
