import { DashboardsModule } from './dashboards/dashboards.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { validateEnvironment } from './config/environment';
import { databaseOptions } from './database/database-options';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { OperatorsModule } from './operators/operators.module';
import { OperationsModule } from './operations/operations.module';
import { AgentsModule } from './agents/agents.module';
import { OperatorClientsModule } from './operator-clients/operator-clients.module';
import { OperatorSettingsModule } from './operator-settings/operator-settings.module';
import { HealthController } from './health.controller';

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => databaseOptions({
        DB_HOST: config.getOrThrow('DB_HOST'),
        DB_PORT: config.getOrThrow('DB_PORT'),
        DB_USERNAME: config.getOrThrow('DB_USERNAME'),
        DB_PASSWORD: config.getOrThrow('DB_PASSWORD'),
        DB_DATABASE: config.getOrThrow('DB_DATABASE'),
        DB_SSL: config.getOrThrow('DB_SSL'),
      }),
    }),
    UsersModule,
    AuthModule,
    OperatorsModule,
    OperationsModule,
    DashboardsModule,
    AgentsModule,
    OperatorClientsModule,
    OperatorSettingsModule,
  ],
})
export class AppModule {}
