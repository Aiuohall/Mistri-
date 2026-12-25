import { Inject, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { WebSocketGateway, WebSocketServer, type OnGatewayInit } from '@nestjs/websockets';
import { decode } from 'jsonwebtoken';
import type { Namespace, Socket } from 'socket.io';
import type { DataSource } from 'typeorm';
import { SupabaseJwtVerifier } from '../auth/supabase-jwt-verifier.service';
import { UserRole } from '../users/user-role.enum';
import { UsersService } from '../users/users.service';

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export interface AvailableJobAlertPayload {
  jobId: string;
  serviceType: string;
  vehicleLabel: string;
  vehicleType: string;
}

export interface MechanicLocationPayload {
  jobId: string;
  latitude: number;
  longitude: number;
  updatedAt: string;
}

function isValidCoordinate(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

@WebSocketGateway({ namespace: '/jobs', transports: ['websocket'] })
export class JobEventsGateway implements OnGatewayInit {
  @WebSocketServer()
  private namespace?: Namespace;

  constructor(
    @Inject(SupabaseJwtVerifier) private readonly verifier: SupabaseJwtVerifier,
    @Inject(UsersService) private readonly users: UsersService,
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  afterInit(namespace: Namespace) {
    namespace.use((socket, next) => {
      void (async () => {
        const token: unknown = socket.handshake.auth.token;
        if (typeof token !== 'string' || token.length > 8192) throw new Error();
        const identity = await this.verifier.verifyAccessToken(token);
        const claims = decode(token);
        const expiry = typeof claims === 'object' ? claims?.exp : undefined;
        const remaining = typeof expiry === 'number' ? expiry * 1000 - Date.now() : 0;
        if (typeof this.users.assertAccountActive === 'function') {
          await this.users.assertAccountActive(identity.id);
        }
        const user = await this.users.findById(identity.id);
        if (
          remaining <= 0 ||
          !user ||
          user.deletedAt ||
          (user.role !== UserRole.CUSTOMER && user.role !== UserRole.MECHANIC)
        )
          throw new Error();

        await socket.join(identity.id);
        if (user.role === UserRole.MECHANIC && typeof socket.on === 'function') {
          this.attachMechanicLocationHandler(socket, identity.id);
        }
        const timer = setTimeout(() => socket.disconnect(), Math.min(remaining, 2_147_483_647));
        socket.once('disconnect', () => clearTimeout(timer));
        next();
      })().catch(() => next(new Error('Unauthorized')));
    });
  }

  private attachMechanicLocationHandler(socket: Socket, mechanicId: string) {
    let lastBroadcastAt = 0;
    socket.on('mechanic:location', (raw: unknown) => {
      const now = Date.now();
      if (now - lastBroadcastAt < 2_000) return;
      if (!this.db || !raw || typeof raw !== 'object') return;
      const data = raw as { jobId?: unknown; latitude?: unknown; longitude?: unknown };
      if (
        typeof data.jobId !== 'string' ||
        !UUID_PATTERN.test(data.jobId) ||
        !isValidCoordinate(data.latitude, data.longitude)
      ) {
        return;
      }
      lastBroadcastAt = now;
      const jobId = data.jobId;
      const latitude = data.latitude as number;
      const longitude = data.longitude as number;
      void this.db
        .query<Array<{ customer_id: string }>>(
          `
          SELECT customer_id
          FROM service_requests
          WHERE id = $1
            AND mechanic_id = $2
            AND status IN ('assigned', 'en_route', 'arrived', 'in_progress')
        `,
          [jobId, mechanicId],
        )
        .then((rows) => {
          const customerId = rows[0]?.customer_id;
          if (!customerId) return;
          this.emitMechanicLocation(customerId, {
            jobId,
            latitude,
            longitude,
            updatedAt: new Date().toISOString(),
          });
        })
        .catch(() => undefined);
    });
  }

  invalidate(recipient: string, job: { id: string; jobId: string; kind: string }) {
    this.namespace?.to(recipient).emit('job:changed', job);
  }

  /** Ends live connections at once, for example when an account is banned. */
  disconnectUser(userId: string) {
    this.namespace?.in(userId).disconnectSockets(true);
  }

  notifyAvailableJob(mechanicIds: string[], payload: AvailableJobAlertPayload) {
    if (!this.namespace) return;
    for (const mechanicId of mechanicIds) {
      this.namespace.to(mechanicId).emit('job:available', payload);
    }
  }

  notifyJobAssigned(recipientIds: string[], payload: { jobId: string }) {
    if (!this.namespace) return;
    for (const recipientId of recipientIds) {
      this.namespace.to(recipientId).emit('job:assigned', payload);
    }
  }

  emitMechanicLocation(customerId: string, payload: MechanicLocationPayload) {
    this.namespace?.to(customerId).emit('job:location', payload);
  }
}
