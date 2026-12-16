import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, type Repository } from 'typeorm';

import type { AuthenticatedIdentity } from '../auth/authenticated-identity.interface';
import type { CompleteOnboardingDto } from '../auth/dto/complete-onboarding.dto';
import type { UpdateUserProfileDto } from '../auth/dto/update-user-profile.dto';
import { User } from './user.entity';
import { UserRole } from './user-role.enum';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly usersRepository: Repository<User>) {}

  findById(id: string): Promise<User | null> {
    return this.usersRepository.findOneBy({ id });
  }

  async getOrCreateFromIdentity(identity: AuthenticatedIdentity): Promise<User> {
    const existingUser = await this.findById(identity.id);

    if (existingUser) {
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
      if (!concurrentUser) {
        throw error;
      }

      return this.updateEmailIfChanged(concurrentUser, identity.email);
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
    const user = await this.getOrCreateFromIdentity(identity);
    if (dto.fullName !== undefined) user.fullName = dto.fullName;
    if (dto.phone !== undefined) user.phone = dto.phone;
    if (dto.cityArea !== undefined) user.cityArea = dto.cityArea;
    return this.usersRepository.save(user);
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
