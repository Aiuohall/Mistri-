import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, type EntityManager, type Repository } from 'typeorm';

import type { AuthenticatedIdentity } from '../auth/authenticated-identity.interface';
import type { CompleteOnboardingDto } from '../auth/dto/complete-onboarding.dto';
import type { UpdateUserProfileDto } from '../auth/dto/update-user-profile.dto';
import { User } from './user.entity';
import { UserRole } from './user-role.enum';

const AVATAR_MAX_BYTES = 65_536;

export interface ProfileChange {
  fullName: string | null;
  phone: string | null;
  status: 'pending' | 'rejected';
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  private authUsersTableReadable: boolean | null = null;

  constructor(@InjectRepository(User) private readonly usersRepository: Repository<User>) {}

  findById(id: string): Promise<User | null> {
    return this.usersRepository.findOneBy({ id });
  }

  async assertAccountActive(userId: string): Promise<void> {
    const tombstoneStatus = await this.readDeletionStatus(userId);
    if (tombstoneStatus.tombstoned || tombstoneStatus.softDeleted) {
      throw new UnauthorizedException('This account has been permanently deleted.');
    }

    if (await this.hasReadableAuthUsersTable()) {
      const rows = (await this.usersRepository.manager.query(
        `
        SELECT EXISTS(
          SELECT 1
          FROM auth.users
          WHERE id = $1
            AND deleted_at IS NULL
            AND (banned_until IS NULL OR banned_until <= NOW())
        ) AS active
        `,
        [userId],
      )) as Array<{ active?: boolean }>;

      if (rows[0]?.active !== true) {
        throw new UnauthorizedException('Account no longer exists or session was revoked.');
      }
    }
  }

  async getOrCreateFromIdentity(identity: AuthenticatedIdentity): Promise<User> {
    await this.assertAccountActive(identity.id);

    const existingUser = await this.findById(identity.id);

    if (existingUser) {
      if (existingUser.deletedAt) {
        throw new UnauthorizedException('This account has been permanently deleted.');
      }
      return this.updateEmailIfChanged(existingUser, identity.email);
    }

    const newUser = this.usersRepository.create({
      id: identity.id,
      email: identity.email ?? null,
      role: UserRole.CUSTOMER,
      onboardingCompleted: false,
    });

    try {
      return await this.usersRepository.save(newUser);
    } catch (error: unknown) {
      if (!this.isUniqueViolation(error)) {
        throw error;
      }

      const concurrentUser = await this.findById(identity.id);
      if (concurrentUser) {
        if (concurrentUser.deletedAt) {
          throw new UnauthorizedException('This account has been permanently deleted.');
        }
        return this.updateEmailIfChanged(concurrentUser, identity.email);
      }

      if (identity.email && (await this.reclaimOrphanedEmailUser(identity.email, identity.id))) {
        return this.usersRepository.save(newUser);
      }

      throw error;
    }
  }

  async completeOnboarding(
    identity: AuthenticatedIdentity,
    dto: CompleteOnboardingDto,
  ): Promise<User> {
    const user = await this.getOrCreateFromIdentity(identity);
    if (user.role === UserRole.ADMIN) {
      throw new ForbiddenException('Staff accounts cannot change roles through mobile onboarding.');
    }
    if (user.onboardingCompleted && user.role !== dto.role) {
      throw new ConflictException('Account role has already been selected.');
    }

    return this.usersRepository.manager.transaction(async (manager) => {
      user.role = dto.role;
      user.fullName = dto.fullName;
      user.phone = dto.phone;
      user.cityArea = dto.cityArea;
      user.onboardingCompleted = true;
      if (dto.acceptedTermsVersion && dto.acceptedTermsVersion !== user.termsVersion) {
        user.termsVersion = dto.acceptedTermsVersion;
        user.termsAcceptedAt = new Date();
      }
      const savedUser = await manager.save(User, user);

      if (dto.role === UserRole.MECHANIC) {
        await manager.query(
          `
          INSERT INTO "mechanics" (
            "user_id",
            "display_name",
            "bio",
            "service_types",
            "workshop_address",
            "national_id",
            "experience_years",
            "is_online"
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, false)
          ON CONFLICT ("user_id") DO UPDATE SET
            "display_name" = EXCLUDED."display_name",
            "bio" = EXCLUDED."bio",
            "service_types" = EXCLUDED."service_types",
            "workshop_address" = EXCLUDED."workshop_address",
            "national_id" = EXCLUDED."national_id",
            "experience_years" = EXCLUDED."experience_years",
            "verification_version" = "mechanics"."verification_version"
              + CASE WHEN "mechanics"."verification" = 'rejected' THEN 1 ELSE 0 END,
            "verification" = CASE WHEN "mechanics"."verification" = 'rejected'
              THEN 'pending' ELSE "mechanics"."verification" END,
            "updated_at" = NOW()
          `,
          [
            savedUser.id,
            dto.displayName ?? dto.fullName,
            dto.bio && dto.bio.length > 0 ? dto.bio : null,
            dto.serviceTypes ?? [],
            dto.workshopAddress ?? null,
            dto.nationalId ?? null,
            dto.experienceYears ?? null,
          ],
        );
      }

      return savedUser;
    });
  }

  async updateProfile(identity: AuthenticatedIdentity, dto: UpdateUserProfileDto): Promise<User> {
    await this.getOrCreateFromIdentity(identity);
    return this.usersRepository.manager.transaction(async (tx) => {
      const user = await tx.findOneOrFail(User, {
        where: { id: identity.id },
        lock: { mode: 'pessimistic_write' },
      });
      // The area is the user's own to change. Name and phone identify a person
      // to the other side of a job, so replacing them needs staff approval.
      if (dto.cityArea !== undefined) user.cityArea = dto.cityArea;
      const requested = { fullName: null as string | null, phone: null as string | null };
      for (const field of ['fullName', 'phone'] as const) {
        const value = dto[field];
        if (value === undefined || value === user[field]) continue;
        if (user[field] === null) user[field] = value;
        else requested[field] = value;
      }
      const saved = await tx.save(User, user);
      if (requested.fullName !== null || requested.phone !== null) {
        await this.requestProfileChange(tx, user.id, requested);
      }
      return saved;
    });
  }

  /** The newest change the user still needs to know about, or null. */
  async latestProfileChange(userId: string): Promise<ProfileChange | null> {
    const [latest] = await this.usersRepository.manager.query<
      Array<{ full_name: string | null; phone: string | null; status: string }>
    >(
      `SELECT full_name, phone, status FROM profile_change_requests
       WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
      [userId],
    );
    if (latest?.status !== 'pending' && latest?.status !== 'rejected') return null;
    return { fullName: latest.full_name, phone: latest.phone, status: latest.status };
  }

  async getAvatar(userId: string): Promise<string | null> {
    const [row] = await this.usersRepository.manager.query<Array<{ image: Buffer }>>(
      'SELECT image FROM user_avatars WHERE user_id = $1',
      [userId],
    );
    return row ? 'data:image/jpeg;base64,' + row.image.toString('base64') : null;
  }

  async setAvatar(identity: AuthenticatedIdentity, base64: string): Promise<string> {
    const image = Buffer.from(base64, 'base64');
    const isJpeg = image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff;
    if (!isJpeg || image.length > AVATAR_MAX_BYTES) {
      throw new BadRequestException('Upload a JPEG picture of up to 64 KB.');
    }
    await this.getOrCreateFromIdentity(identity);
    await this.usersRepository.manager.query(
      `INSERT INTO user_avatars (user_id, image) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET image = EXCLUDED.image, updated_at = now()`,
      [identity.id, image],
    );
    return 'data:image/jpeg;base64,' + image.toString('base64');
  }

  async removeAvatar(userId: string): Promise<void> {
    await this.usersRepository.manager.query('DELETE FROM user_avatars WHERE user_id = $1', [
      userId,
    ]);
  }

  /**
   * Replaces any waiting request instead of editing it, so staff can never
   * approve values that changed after they opened the queue.
   */
  private async requestProfileChange(
    tx: EntityManager,
    userId: string,
    requested: { fullName: string | null; phone: string | null },
  ): Promise<void> {
    const [waiting] = await tx.query<Array<{ full_name: string | null; phone: string | null }>>(
      `WITH replaced AS (
         UPDATE profile_change_requests SET status = 'superseded', decided_at = now()
         WHERE user_id = $1 AND status = 'pending' RETURNING full_name, phone
       ) SELECT full_name, phone FROM replaced`,
      [userId],
    );
    await tx.query(
      `INSERT INTO profile_change_requests (user_id, full_name, phone, created_at)
       VALUES ($1, $2, $3, clock_timestamp())`,
      [
        userId,
        requested.fullName ?? waiting?.full_name ?? null,
        requested.phone ?? waiting?.phone ?? null,
      ],
    );
  }

  async assertCanDeleteAccount(identity: AuthenticatedIdentity): Promise<void> {
    const existing = await this.findById(identity.id);
    if (!existing) {
      return;
    }
    if (existing.role === UserRole.ADMIN) {
      throw new ForbiddenException('Staff accounts cannot be deleted through the mobile app.');
    }
    const activeJobs = (await this.usersRepository.manager.query(
      `
      SELECT id
      FROM service_requests
      WHERE (customer_id = $1 OR mechanic_id = $1)
        AND status IN ('open', 'assigned', 'en_route', 'arrived', 'in_progress')
      LIMIT 1
      `,
      [identity.id],
    )) as Array<{ id: string }>;
    if (Array.isArray(activeJobs) && activeJobs.length > 0) {
      throw new ConflictException(
        'Finish or cancel your active service request before deleting your account.',
      );
    }
  }

  async deleteAccount(
    identity: AuthenticatedIdentity,
    options?: { authDeletedExternally?: boolean },
  ): Promise<{ deleted: true; authRemoved: boolean }> {
    await this.assertCanDeleteAccount(identity);

    let authRemoved = options?.authDeletedExternally === true;

    const result = await this.usersRepository.manager.transaction(async (manager) => {
      await manager.query(`DELETE FROM push_installations WHERE user_id = $1`, [identity.id]);

      await manager.query(`SAVEPOINT sp_record_deleted_auth_user`);
      try {
        await manager.query(
          `
          INSERT INTO public.deleted_auth_users (user_id, deleted_at)
          VALUES ($1, NOW())
          ON CONFLICT (user_id) DO UPDATE SET deleted_at = EXCLUDED.deleted_at
          `,
          [identity.id],
        );
        await manager.query(`RELEASE SAVEPOINT sp_record_deleted_auth_user`);
      } catch {
        await manager.query(`ROLLBACK TO SAVEPOINT sp_record_deleted_auth_user`);
      }

      if (!authRemoved) {
        await manager.query(`SAVEPOINT sp_delete_auth_user`);
        try {
          await manager.query(`DELETE FROM auth.sessions WHERE user_id = $1`, [identity.id]);
        } catch {
          await manager.query(`ROLLBACK TO SAVEPOINT sp_delete_auth_user`);
          await manager.query(`SAVEPOINT sp_delete_auth_user`);
        }
        try {
          await manager.query(`DELETE FROM auth.users WHERE id = $1`, [identity.id]);
          await manager.query(`RELEASE SAVEPOINT sp_delete_auth_user`);
          authRemoved = true;
        } catch {
          await manager.query(`ROLLBACK TO SAVEPOINT sp_delete_auth_user`);
        }
      }

      let hardDeleted = false;
      await manager.query(`SAVEPOINT sp_delete_public_user`);
      try {
        await manager.query(`DELETE FROM "users" WHERE "id" = $1`, [identity.id]);
        await manager.query(`RELEASE SAVEPOINT sp_delete_public_user`);
        hardDeleted = true;
      } catch {
        await manager.query(`ROLLBACK TO SAVEPOINT sp_delete_public_user`);
      }

      if (!hardDeleted) {
        await manager.query('DELETE FROM user_avatars WHERE user_id = $1', [identity.id]);
        await manager.query('DELETE FROM profile_change_requests WHERE user_id = $1', [
          identity.id,
        ]);
        await manager.query(
          `
          DELETE FROM vehicles v
          WHERE v.customer_id = $1
            AND NOT EXISTS (SELECT 1 FROM service_requests sr WHERE sr.vehicle_id = v.id)
          `,
          [identity.id],
        );
        await manager.query(
          `
          UPDATE mechanics
          SET
            is_online = false,
            bio = NULL,
            workshop_address = NULL,
            national_id = NULL,
            updated_at = NOW()
          WHERE user_id = $1
          `,
          [identity.id],
        );
        await manager.query(
          `
          UPDATE "users"
          SET
            email = NULL,
            phone = NULL,
            full_name = NULL,
            city_area = NULL,
            onboarding_completed = false,
            deleted_at = COALESCE(deleted_at, NOW()),
            updated_at = NOW()
          WHERE "id" = $1
          `,
          [identity.id],
        );
      }

      return { deleted: true as const, authRemoved };
    });

    if (!result.authRemoved && (await this.hasReadableAuthUsersTable())) {
      const stillPresent = (await this.usersRepository.manager.query(
        `SELECT 1 FROM auth.users WHERE id = $1 LIMIT 1`,
        [identity.id],
      )) as Array<Record<string, unknown>>;
      if (stillPresent.length === 0) {
        return { deleted: true, authRemoved: true };
      }
      this.logger.error(
        `Account ${identity.id} was removed from public.users and blocked in deleted_auth_users, but could not be removed from auth.users. Set SUPABASE_SERVICE_ROLE_KEY or grant DELETE on auth.users.`,
      );
    }

    return result;
  }

  private async readDeletionStatus(
    userId: string,
  ): Promise<{ tombstoned: boolean; softDeleted: boolean }> {
    try {
      const rows = (await this.usersRepository.manager.query(
        `
        SELECT
          EXISTS(SELECT 1 FROM public.deleted_auth_users WHERE user_id = $1) AS tombstoned,
          EXISTS(SELECT 1 FROM public.users WHERE id = $1 AND deleted_at IS NOT NULL) AS soft_deleted
        `,
        [userId],
      )) as Array<{ tombstoned?: boolean; soft_deleted?: boolean }>;
      return {
        tombstoned: rows[0]?.tombstoned === true,
        softDeleted: rows[0]?.soft_deleted === true,
      };
    } catch {
      const existing = await this.findById(userId);
      return {
        tombstoned: false,
        softDeleted: Boolean(existing?.deletedAt),
      };
    }
  }

  private async hasReadableAuthUsersTable(): Promise<boolean> {
    if (this.authUsersTableReadable !== null) {
      return this.authUsersTableReadable;
    }

    try {
      const check = (await this.usersRepository.manager.query(
        `SELECT to_regclass('auth.users') IS NOT NULL AS exists`,
      )) as Array<{ exists?: boolean }>;
      if (check[0]?.exists !== true) {
        this.authUsersTableReadable = false;
        return false;
      }

      await this.usersRepository.manager.query(`SELECT 1 FROM auth.users LIMIT 1`);
      this.authUsersTableReadable = true;
      return true;
    } catch {
      this.authUsersTableReadable = false;
      return false;
    }
  }

  private async reclaimOrphanedEmailUser(email: string, newUserId: string): Promise<boolean> {
    const staleRows = (await this.usersRepository.manager.query(
      `
      SELECT id, role, deleted_at
      FROM "users"
      WHERE LOWER(email) = LOWER($1) AND id <> $2
      LIMIT 1
      `,
      [email, newUserId],
    )) as Array<{ id: string; role: string; deleted_at: Date | null }>;

    const stale = staleRows[0];
    if (!stale || stale.role === UserRole.ADMIN) {
      return false;
    }

    let isOrphaned = Boolean(stale.deleted_at);
    if (!isOrphaned && (await this.hasReadableAuthUsersTable())) {
      const authRows = (await this.usersRepository.manager.query(
        `SELECT 1 FROM auth.users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [stale.id],
      )) as Array<Record<string, unknown>>;
      isOrphaned = authRows.length === 0;
    }

    if (!isOrphaned) {
      return false;
    }

    await this.usersRepository.manager.query(`DELETE FROM "users" WHERE "id" = $1`, [stale.id]);
    return true;
  }

  private async updateEmailIfChanged(user: User, email: string | undefined): Promise<User> {
    if (!email || user.email === email) {
      return user;
    }

    user.email = email;
    return this.usersRepository.save(user);
  }

  private isUniqueViolation(
    error: unknown,
  ): error is QueryFailedError & { driverError: { code?: string } } {
    return (
      error instanceof QueryFailedError &&
      typeof error.driverError === 'object' &&
      error.driverError !== null &&
      'code' in error.driverError &&
      error.driverError.code === '23505'
    );
  }
}
