import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { JobEventsGateway } from '../job-engagement/job-events.gateway';
import { JobOutbox } from '../job-engagement/job-outbox.service';
import { MechanicProfile } from '../mechanics/mechanic-profile.entity';
import { sandboxRate } from '../settlement/sandbox';
import { Vehicle } from '../vehicles/vehicle.entity';
import type { VehicleType } from '../vehicles/vehicle-type.enum';
import type { CancelReason } from './dto/cancel-service-request.dto';
import type { CreateServiceRequestDto } from './dto/create-service-request.dto';
import type {
  AvailableServiceRequestResponse,
  ServiceRequestResponse,
} from './dto/service-request.response';
import type { TransitionServiceRequestDto } from './dto/transition-service-request.dto';
import { AVAILABLE_JOB_DISTANCE_STEP_METERS, AVAILABLE_JOB_RADIUS_METERS } from './job-radius';
import { MechanicServiceRequestAction } from './mechanic-service-request-action.enum';
import { ServiceRequest } from './service-request.entity';
import { ServiceRequestStatus } from './service-request-status.enum';

const REQUESTS_PAGE_SIZE = 50;

/** A mechanic this close to the pickup point has arrived, even if they never tapped Arrived. */
const ARRIVAL_DISTANCE_METERS = 200;

/** A vehicle can have one of these at a time, and its customer may still cancel it. */
const UNFINISHED_STATUSES = [
  ServiceRequestStatus.OPEN,
  ServiceRequestStatus.ASSIGNED,
  ServiceRequestStatus.EN_ROUTE,
  ServiceRequestStatus.ARRIVED,
  ServiceRequestStatus.IN_PROGRESS,
];

interface ServiceRequestRow {
  commission_bps: number | null;
  id: string;
  vehicle_id: string;
  mechanic_id: string | null;
  status: ServiceRequestStatus;
  service_type: string;
  description: string;
  latitude: number | string;
  longitude: number | string;
  vehicle_label: string;
  vehicle_type: VehicleType;
  vehicle_make: string | null;
  vehicle_model: string | null;
  vehicle_production_year: number | string | null;
  vehicle_registration_number: string | null;
  mechanic_display_name: string | null;
  mechanic_latitude?: number | string | null;
  mechanic_longitude?: number | string | null;
  mechanic_location_updated_at?: Date | string | null;
  accepted_at: Date | string | null;
  completed_at: Date | string | null;
  paid_at: Date | string | null;
  cancelled_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface AvailableRequestRow extends ServiceRequestRow {
  distance_meters: number | string | null;
}

interface UpdatedRequestRow {
  id: string;
}

interface MechanicTransition {
  from: ServiceRequestStatus;
  to: ServiceRequestStatus;
}

const MECHANIC_TRANSITIONS: Record<MechanicServiceRequestAction, MechanicTransition> = {
  [MechanicServiceRequestAction.START_TRAVEL]: {
    from: ServiceRequestStatus.ASSIGNED,
    to: ServiceRequestStatus.EN_ROUTE,
  },
  [MechanicServiceRequestAction.ARRIVE]: {
    from: ServiceRequestStatus.EN_ROUTE,
    to: ServiceRequestStatus.ARRIVED,
  },
  [MechanicServiceRequestAction.START_SERVICE]: {
    from: ServiceRequestStatus.ARRIVED,
    to: ServiceRequestStatus.IN_PROGRESS,
  },
  [MechanicServiceRequestAction.COMPLETE]: {
    from: ServiceRequestStatus.IN_PROGRESS,
    to: ServiceRequestStatus.COMPLETED,
  },
};

const REQUEST_COLUMNS = `
    sr."id",
    sr."vehicle_id",
    sr."commission_bps",
    sr."mechanic_id",
    sr."status",
    sr."service_type",
    sr."description",
    ST_Y(sr."location"::geometry) AS "latitude",
    ST_X(sr."location"::geometry) AS "longitude",
    v."label" AS "vehicle_label",
    v."vehicle_type" AS "vehicle_type",
    v."make" AS "vehicle_make",
    v."model" AS "vehicle_model",
    v."production_year" AS "vehicle_production_year",
    v."registration_number" AS "vehicle_registration_number",
    m."display_name" AS "mechanic_display_name",
    CASE
      WHEN sr."status" IN ('assigned', 'en_route', 'arrived', 'in_progress')
        AND m."current_location" IS NOT NULL
      THEN ST_Y(m."current_location"::geometry)
      ELSE NULL
    END AS "mechanic_latitude",
    CASE
      WHEN sr."status" IN ('assigned', 'en_route', 'arrived', 'in_progress')
        AND m."current_location" IS NOT NULL
      THEN ST_X(m."current_location"::geometry)
      ELSE NULL
    END AS "mechanic_longitude",
    CASE
      WHEN sr."status" IN ('assigned', 'en_route', 'arrived', 'in_progress')
      THEN m."location_updated_at"
      ELSE NULL
    END AS "mechanic_location_updated_at",
    sr."accepted_at",
    sr."completed_at",
    sr."paid_at",
    sr."cancelled_at",
    sr."created_at",
    sr."updated_at"
`;

const REQUEST_SOURCE = `
  FROM "service_requests" sr
  INNER JOIN "vehicles" v ON v."id" = sr."vehicle_id"
  LEFT JOIN "mechanics" m ON m."user_id" = sr."mechanic_id"
`;

const REQUEST_SELECT = `SELECT ${REQUEST_COLUMNS} ${REQUEST_SOURCE}`;

@Injectable()
export class ServiceRequestsService {
  constructor(
    @InjectRepository(ServiceRequest)
    private readonly serviceRequestsRepository: Repository<ServiceRequest>,
    @InjectRepository(Vehicle)
    private readonly vehiclesRepository: Repository<Vehicle>,
    @InjectRepository(MechanicProfile)
    private readonly mechanicsRepository: Repository<MechanicProfile>,
    @Optional() @Inject(JobOutbox) private readonly jobOutbox?: JobOutbox,
    @Optional() @Inject(JobEventsGateway) private readonly jobEventsGateway?: JobEventsGateway,
  ) {}

  async create(customerId: string, dto: CreateServiceRequestDto): Promise<ServiceRequestResponse> {
    const vehicle = await this.vehiclesRepository.findOneBy({ id: dto.vehicleId, customerId });
    if (!vehicle) {
      throw new NotFoundException('Vehicle not found.');
    }

    const request = this.serviceRequestsRepository.create({
      customerId,
      vehicleId: vehicle.id,
      mechanicId: null,
      commissionBps: sandboxRate(),
      serviceType: dto.serviceType,
      description: dto.description,
      location: {
        type: 'Point',
        coordinates: [dto.longitude, dto.latitude],
      },
      status: ServiceRequestStatus.OPEN,
      acceptedAt: null,
      completedAt: null,
      paidAt: null,
      cancelledAt: null,
    });
    const savedRequest = await this.serviceRequestsRepository.manager.transaction(async (tx) => {
      // Lock the vehicle so two simultaneous taps cannot both pass the check below.
      await tx.query('SELECT "id" FROM "vehicles" WHERE "id" = $1 FOR UPDATE', [vehicle.id]);
      const unfinished = await tx.query<UpdatedRequestRow[]>(
        `SELECT "id" FROM "service_requests"
         WHERE "vehicle_id" = $1 AND "status"::text = ANY($2) LIMIT 1`,
        [vehicle.id, UNFINISHED_STATUSES],
      );
      if (unfinished[0]) {
        throw new ConflictException('This vehicle already has a request in progress.');
      }
      return tx.save(ServiceRequest, request);
    });
    void this.jobOutbox
      ?.notifyOnlineMechanicsOfNewCall(savedRequest.id, {
        serviceType: dto.serviceType,
        vehicleLabel: vehicle.label,
        vehicleType: vehicle.type,
      })
      .catch(() => undefined);

    return this.getForParticipant(customerId, savedRequest.id);
  }

  async listForCustomer(customerId: string): Promise<ServiceRequestResponse[]> {
    const rows = await this.serviceRequestsRepository.query<ServiceRequestRow[]>(
      `${REQUEST_SELECT}
       WHERE sr."customer_id" = $1
       ORDER BY sr."created_at" DESC
       LIMIT $2`,
      [customerId, REQUESTS_PAGE_SIZE],
    );

    return rows.map((row) => this.toResponse(row));
  }

  async listAvailableForMechanic(mechanicId: string): Promise<AvailableServiceRequestResponse[]> {
    const profile = await this.mechanicsRepository.findOneBy({ userId: mechanicId });
    if (!profile?.isOnline) {
      throw new BadRequestException('Go online before browsing service requests.');
    }

    // Use the last known location however old it is: a parked mechanic sends no updates.
    // Without any location, show every open request rather than hide work from the mechanic.
    const rows = await this.serviceRequestsRepository.query<AvailableRequestRow[]>(
      `SELECT ${REQUEST_COLUMNS},
         CASE WHEN viewer."current_location" IS NOT NULL THEN
           GREATEST(CEIL(ST_Distance(sr."location", viewer."current_location") / $3::float8), 1)
             * $3::float8
         END AS "distance_meters"
       ${REQUEST_SOURCE}
       INNER JOIN "mechanics" viewer ON viewer."user_id" = $1
       WHERE sr."status" = 'open'
         AND (
           viewer."current_location" IS NULL
           OR ST_DWithin(sr."location", viewer."current_location", $2)
         )
       ORDER BY "distance_meters" ASC, sr."created_at" ASC
       LIMIT $4`,
      [
        mechanicId,
        AVAILABLE_JOB_RADIUS_METERS,
        AVAILABLE_JOB_DISTANCE_STEP_METERS,
        REQUESTS_PAGE_SIZE,
      ],
    );

    return rows.map((row) => this.toAvailableResponse(row));
  }

  async listAssignedToMechanic(mechanicId: string): Promise<ServiceRequestResponse[]> {
    const rows = await this.serviceRequestsRepository.query<ServiceRequestRow[]>(
      `${REQUEST_SELECT}
       WHERE sr."mechanic_id" = $1
       ORDER BY sr."updated_at" DESC
       LIMIT $2`,
      [mechanicId, REQUESTS_PAGE_SIZE],
    );

    return rows.map((row) => this.toResponse(row));
  }

  async getForParticipant(userId: string, requestId: string): Promise<ServiceRequestResponse> {
    const rows = await this.serviceRequestsRepository.query<ServiceRequestRow[]>(
      `${REQUEST_SELECT}
       WHERE sr."id" = $1
         AND (sr."customer_id" = $2 OR sr."mechanic_id" = $2)`,
      [requestId, userId],
    );
    const request = rows[0];
    if (!request) {
      throw new NotFoundException('Service request not found.');
    }

    return this.toResponse(request);
  }

  async accept(mechanicId: string, requestId: string): Promise<ServiceRequestResponse> {
    const profile = await this.mechanicsRepository.findOneBy({ userId: mechanicId });
    if (!profile?.isOnline) {
      throw new BadRequestException('Go online before accepting a service request.');
    }

    const updated = await this.serviceRequestsRepository.query<UpdatedRequestRow[]>(
      `
        WITH changed AS (UPDATE "service_requests"
        SET
          "mechanic_id" = $1,
          "status" = 'assigned',
          "accepted_at" = NOW(),
          "updated_at" = NOW()
        WHERE "id" = $2
          AND "status" = 'open'
          AND "mechanic_id" IS NULL
          AND EXISTS (SELECT 1 FROM mechanics WHERE user_id=$1 AND is_online FOR SHARE)
        RETURNING "id") SELECT id FROM changed
      `,
      [mechanicId, requestId],
    );

    if (!updated[0]) {
      await this.throwAcceptanceFailure(requestId);
    }

    this.jobEventsGateway?.notifyJobAssigned([mechanicId], { jobId: requestId });

    return this.getForParticipant(mechanicId, requestId);
  }

  async transitionAsMechanic(
    mechanicId: string,
    requestId: string,
    dto: TransitionServiceRequestDto,
  ): Promise<ServiceRequestResponse> {
    const transition = MECHANIC_TRANSITIONS[dto.action];
    const completedAtUpdate =
      transition.to === ServiceRequestStatus.COMPLETED ? 'NOW()' : '"completed_at"';
    const updated = await this.serviceRequestsRepository
      .query<UpdatedRequestRow[]>(
        `
        WITH changed AS (UPDATE "service_requests"
        SET
          "status" = $1,
          "completed_at" = ${completedAtUpdate},
          "updated_at" = NOW()
        WHERE "id" = $2
          AND "mechanic_id" = $3
          AND "status" = $4
          AND ("commission_bps" IS NULL OR $5::boolean)
        RETURNING "id") SELECT id FROM changed
      `,
        [transition.to, requestId, mechanicId, transition.from, sandboxRate() !== null],
      )
      .catch((error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'P8001') {
          throw new ConflictException(error.message);
        }
        throw error;
      });

    if (!updated[0]) {
      if (dto.action === MechanicServiceRequestAction.COMPLETE) {
        const job = await this.serviceRequestsRepository.findOneBy({ id: requestId, mechanicId });
        if (
          job?.commissionBps != null &&
          [ServiceRequestStatus.COMPLETED, ServiceRequestStatus.PAID].includes(job.status)
        ) {
          return this.getForParticipant(mechanicId, requestId);
        }
      }
      await this.throwMechanicTransitionFailure(mechanicId, requestId, dto.action);
    }

    return this.getForParticipant(mechanicId, requestId);
  }

  /**
   * Customers can always cancel unfinished work. Cancelling once the mechanic is there opens a
   * case for support, because the work may have been done and paid for outside the app.
   */
  async cancel(
    customerId: string,
    requestId: string,
    reason?: CancelReason,
  ): Promise<ServiceRequestResponse> {
    const updated = await this.serviceRequestsRepository.query<UpdatedRequestRow[]>(
      `
        WITH changed AS (UPDATE "service_requests"
        SET
          "status" = 'cancelled',
          "cancelled_from" = "status"::text,
          "cancel_reason" = $4,
          "cancelled_at" = NOW(),
          "updated_at" = NOW()
        WHERE "id" = $1
          AND "customer_id" = $2
          AND "status"::text = ANY($3)
        RETURNING "id", "mechanic_id", "cancelled_from", "location"),
        flagged AS (
          INSERT INTO "operations_cases" ("request_id", "kind", "reason")
          SELECT changed."id", 'cancellation',
            CASE WHEN changed."cancelled_from" IN ('arrived', 'in_progress')
              THEN 'Cancelled after the mechanic arrived'
              ELSE 'Cancelled with the mechanic at the pickup point, not marked as arrived' END
          FROM changed
          INNER JOIN "mechanics" m ON m."user_id" = changed."mechanic_id"
          WHERE changed."cancelled_from" IN ('arrived', 'in_progress')
            OR (
              ST_DWithin(changed."location", m."current_location", $5)
              AND m."location_updated_at" >= NOW() - INTERVAL '15 minutes'
            )
          ON CONFLICT DO NOTHING
        )
        SELECT id FROM changed
      `,
      [requestId, customerId, UNFINISHED_STATUSES, reason ?? null, ARRIVAL_DISTANCE_METERS],
    );

    if (!updated[0]) {
      await this.throwCancellationFailure(customerId, requestId);
    }

    return this.getForParticipant(customerId, requestId);
  }

  async confirmCashPayment(customerId: string, requestId: string): Promise<ServiceRequestResponse> {
    const updated = await this.serviceRequestsRepository.query<UpdatedRequestRow[]>(
      `
        WITH changed AS (UPDATE "service_requests"
        SET
          "status" = 'paid',
          "paid_at" = NOW(),
          "updated_at" = NOW()
        WHERE "id" = $1
          AND "customer_id" = $2
          AND "status" = 'completed'
        RETURNING "id") SELECT id FROM changed
      `,
      [requestId, customerId],
    );

    if (!updated[0]) {
      await this.throwPaymentConfirmationFailure(customerId, requestId);
    }

    return this.getForParticipant(customerId, requestId);
  }

  private async throwAcceptanceFailure(requestId: string): Promise<never> {
    const request = await this.serviceRequestsRepository.findOneBy({ id: requestId });
    if (!request) {
      throw new NotFoundException('Service request not found.');
    }

    throw new ConflictException('This service request is no longer available.');
  }

  private async throwMechanicTransitionFailure(
    mechanicId: string,
    requestId: string,
    action: MechanicServiceRequestAction,
  ): Promise<never> {
    const request = await this.serviceRequestsRepository.findOneBy({ id: requestId });
    if (!request) {
      throw new NotFoundException('Service request not found.');
    }
    if (request.mechanicId !== mechanicId) {
      throw new NotFoundException('Service request not found.');
    }
    if (request.commissionBps != null && sandboxRate() === null) {
      throw new ForbiddenException('Test wallet is disabled.');
    }

    throw new ConflictException(
      `Cannot ${action.replace('_', ' ')} while the request is ${request.status}.`,
    );
  }

  private async throwCancellationFailure(customerId: string, requestId: string): Promise<never> {
    const request = await this.serviceRequestsRepository.findOneBy({ id: requestId, customerId });
    if (!request) {
      throw new NotFoundException('Service request not found.');
    }

    throw new ConflictException(`Cannot cancel a request that is ${request.status}.`);
  }

  private async throwPaymentConfirmationFailure(
    customerId: string,
    requestId: string,
  ): Promise<never> {
    const request = await this.serviceRequestsRepository.findOneBy({ id: requestId, customerId });
    if (!request) {
      throw new NotFoundException('Service request not found.');
    }

    throw new ConflictException(
      `Cannot confirm cash payment while the request is ${request.status}.`,
    );
  }

  private toAvailableResponse(row: AvailableRequestRow): AvailableServiceRequestResponse {
    return {
      id: row.id,
      status: ServiceRequestStatus.OPEN,
      serviceType: row.service_type,
      description: row.description,
      vehicle: {
        label: row.vehicle_label,
        type: row.vehicle_type,
        make: row.vehicle_make,
        model: row.vehicle_model,
        productionYear:
          row.vehicle_production_year === null ? null : Number(row.vehicle_production_year),
      },
      distanceMeters: row.distance_meters == null ? null : Number(row.distance_meters),
      createdAt: this.toIsoString(row.created_at),
    };
  }

  private toResponse(row: ServiceRequestRow): ServiceRequestResponse {
    return {
      priced: row.commission_bps != null,
      id: row.id,
      status: row.status,
      serviceType: row.service_type,
      description: row.description,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      vehicle: {
        id: row.vehicle_id,
        label: row.vehicle_label,
        type: row.vehicle_type,
        make: row.vehicle_make,
        model: row.vehicle_model,
        productionYear:
          row.vehicle_production_year === null ? null : Number(row.vehicle_production_year),
        registrationNumber: row.vehicle_registration_number,
      },
      mechanic:
        row.mechanic_id && row.mechanic_display_name
          ? {
              id: row.mechanic_id,
              displayName: row.mechanic_display_name,
              ...(row.mechanic_latitude != null && row.mechanic_longitude != null
                ? {
                    latitude: Number(row.mechanic_latitude),
                    longitude: Number(row.mechanic_longitude),
                    locationUpdatedAt: this.toIsoStringOrNull(
                      row.mechanic_location_updated_at ?? null,
                    ),
                  }
                : {}),
            }
          : null,
      acceptedAt: this.toIsoStringOrNull(row.accepted_at),
      completedAt: this.toIsoStringOrNull(row.completed_at),
      paidAt: this.toIsoStringOrNull(row.paid_at),
      cancelledAt: this.toIsoStringOrNull(row.cancelled_at),
      createdAt: this.toIsoString(row.created_at),
      updatedAt: this.toIsoString(row.updated_at),
    };
  }

  private toIsoStringOrNull(value: Date | string | null): string | null {
    return value === null ? null : this.toIsoString(value);
  }

  private toIsoString(value: Date | string): string {
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
  }
}
