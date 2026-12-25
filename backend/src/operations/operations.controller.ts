import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsOptional,
  IsUUID,
  IsInt,
  Min,
  Max,
  Matches,
  MaxLength,
  IsString,
} from 'class-validator';
import { CurrentAuthUser } from '../auth/current-auth-user.decorator';
import type { AuthenticatedIdentity } from '../auth/authenticated-identity.interface';
import { checkStaff, staffScopes, type StaffScope } from './staff-access';
import { OperationsService, commands, page, type Decision } from './operations.service';
import type { DataSource } from 'typeorm';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { ServiceRequestStatus } from '../service-requests/service-request-status.enum';
import { SettlementService } from '../settlement/settlement.service';
import { UserRole } from '../users/user-role.enum';

class QueueQuery {
  @IsOptional()
  @IsUUID()
  after?: string;
}

class JobQuery extends QueueQuery {
  @IsOptional()
  @IsEnum(ServiceRequestStatus)
  status?: ServiceRequestStatus;
}

class TransferQuery extends QueueQuery {
  @IsOptional()
  @IsIn(['pending', 'approved', 'rejected'])
  status?: 'pending' | 'approved' | 'rejected';
}

class StaffQueueQuery extends QueueQuery {
  @IsOptional() @IsString() @MaxLength(20) status?: string;
}
class AccountQuery extends StaffQueueQuery {
  @IsOptional() @IsString() @MaxLength(120) q?: string;
}
class AuditQuery {
  @IsIn(['verification', 'support', 'finance']) scope!: StaffScope;
  @IsOptional() @Matches(/^[1-9][0-9]{0,17}$/) before?: string;
  @IsOptional() @Matches(/^[1-9][0-9]{0,17}(,[1-9][0-9]{0,17}){0,24}$/) ids?: string;
}
class DecisionDto implements Decision {
  @IsIn(commands) action!: Decision['action'];
  @IsUUID() commandId!: string;
  @Matches(/\S/) @MaxLength(500) reason!: string;
  @IsInt() @Min(0) @Max(2147483647) version!: number;
  /** Penalty size in paisa. */
  @IsOptional() @IsInt() @Min(100) @Max(10_000_000) amount?: number;
}

@Controller('operations')
@ApiBearerAuth()
@ApiTags('operations')
@UseGuards(SupabaseAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class OperationsController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(SettlementService) private readonly settlement: SettlementService,
    @Inject(OperationsService) private readonly operations: OperationsService,
  ) {}

  @Get('jobs')
  @Header('Cache-Control', 'private, no-store')
  async jobs(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() query: JobQuery) {
    return this.db.transaction(async (tx) => {
      await checkStaff(tx, user.id, 'support', 'jobs');
      const rows = await tx.query<{ id: string }[]>(
        `SELECT id, service_type, status, created_at, updated_at,
       EXISTS(SELECT 1 FROM job_reviews WHERE request_id=service_requests.id AND published) AS has_review FROM service_requests
       WHERE ($1::service_request_status_enum IS NULL OR status = $1)
         AND ($2::uuid IS NULL OR (created_at,id) <
           (SELECT created_at,id FROM service_requests WHERE id=$2))
       ORDER BY created_at DESC,id DESC LIMIT 26`,
        [query.status ?? null, query.after ?? null],
      );
      return page(rows);
    });
  }

  @Get('transfers')
  @Header('Cache-Control', 'private, no-store')
  async transfers(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() query: TransferQuery) {
    return page(await this.settlement.transfers(user.id, query.status ?? 'pending', query.after));
  }

  @Get('permissions')
  permissions(@CurrentAuthUser() user: AuthenticatedIdentity) {
    return staffScopes(this.db.manager, user.id);
  }

  @Get('alerts')
  @Header('Cache-Control', 'private, no-store')
  alerts(@CurrentAuthUser() user: AuthenticatedIdentity) {
    return this.operations.alerts(user.id);
  }

  @Get('mechanics')
  mechanics(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() q: StaffQueueQuery) {
    return this.operations.queue(user.id, 'mechanics', q.status ?? 'pending', q.after);
  }
  @Get('disputes')
  disputes(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() q: StaffQueueQuery) {
    return this.operations.queue(user.id, 'disputes', q.status ?? 'open', q.after);
  }
  @Get('cancellations')
  @Header('Cache-Control', 'private, no-store')
  cancellations(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() q: StaffQueueQuery) {
    return this.operations.queue(user.id, 'cancellations', q.status ?? 'open', q.after);
  }
  @Get('reports')
  reports(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() q: StaffQueueQuery) {
    return this.operations.queue(user.id, 'reports', q.status ?? 'open', q.after);
  }
  @Get('profiles')
  @Header('Cache-Control', 'private, no-store')
  profiles(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() q: StaffQueueQuery) {
    return this.operations.queue(user.id, 'profiles', q.status ?? 'pending', q.after);
  }
  @Get('accounts')
  @Header('Cache-Control', 'private, no-store')
  accounts(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() q: AccountQuery) {
    return this.operations.accounts(user.id, q.status ?? 'all', q.q?.trim(), q.after);
  }
  @Get('audit')
  audit(@CurrentAuthUser() user: AuthenticatedIdentity, @Query() q: AuditQuery) {
    return this.operations.audit(user.id, q.scope, q.before, q.ids?.split(','));
  }
  @Post('decisions/:id')
  decide(
    @CurrentAuthUser() user: AuthenticatedIdentity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecisionDto,
  ) {
    return this.operations.decide(user.id, id, dto);
  }
}
