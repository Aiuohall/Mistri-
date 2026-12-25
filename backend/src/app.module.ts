import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from './auth/auth.module';
import type { EnvironmentVariables } from './config/environment.validation';
import { AppVersionController } from './health/app-version.controller';
import { CleanupService } from './database/cleanup.service';
import { HealthController } from './health/health.controller';
import { OperationsController } from './operations/operations.controller';
import { OperationsService } from './operations/operations.service';
import { EngagementModule } from './job-engagement/engagement.module';
import { SettlementController } from './settlement/settlement.controller';
import { SettlementService } from './settlement/settlement.service';
import { ManualBkashProvider, TopupProvider } from './settlement/topup-provider';
import { MechanicsModule } from './mechanics/mechanics.module';
import { ServiceRequestsModule } from './service-requests/service-requests.module';
import { validateEnvironment } from './config/environment.validation';
import { UsersModule } from './users/users.module';
import { VehiclesModule } from './vehicles/vehicles.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnvironment,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('DATABASE_URL'),
        ssl: config.getOrThrow<boolean>('DATABASE_SSL') ? { rejectUnauthorized: false } : false,
        // Reconnecting to a distant database takes about a second, so keep connections open.
        // Six leaves room for old and new servers side by side while a release starts.
        extra: { max: 6, idleTimeoutMillis: 10 * 60 * 1000, keepAlive: true },
        autoLoadEntities: true,
        synchronize: false,
      }),
    }),
    UsersModule,
    AuthModule,
    MechanicsModule,
    VehiclesModule,
    ServiceRequestsModule,
    EngagementModule,
  ],
  controllers: [HealthController, AppVersionController, SettlementController, OperationsController],
  providers: [
    CleanupService,
    OperationsService,
    SettlementService,
    { provide: TopupProvider, useClass: ManualBkashProvider },
  ],
})
export class AppModule {}
