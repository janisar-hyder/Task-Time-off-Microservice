import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { join } from 'path';

export const databaseConfig: TypeOrmModuleOptions = {
  type: 'better-sqlite3',
  database: join(process.cwd(), 'database.sqlite'),
  entities: [join(__dirname, '..', '**', '*.entity{.ts,.js}'), join(__dirname, '..', '**', '*.projection{.ts,.js}')],
  synchronize: true,
  logging: false,
};
