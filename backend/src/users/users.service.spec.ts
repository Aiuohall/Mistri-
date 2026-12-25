import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { UserRole } from './user-role.enum';
import type { User } from './user.entity';
import { UsersService } from './users.service';

describe('UsersService onboarding & profile', () => {
  function makeRepo(existing: User | null) {
    const savedUsers: User[] = [];
    const manager = {
      save: jest.fn(async (_entity: unknown, user: User) => {
        savedUsers.push({ ...user });
        return user;
      }),
      query: jest.fn().mockResolvedValue([]),
    };
    const repo = {
      findOneBy: jest.fn().mockResolvedValue(existing),
      create: jest.fn((partial: Partial<User>) => ({ ...partial }) as User),
      save: jest.fn(async (user: User) => {
        savedUsers.push({ ...user });
        return user;
      }),
      manager: {
        query: jest.fn().mockResolvedValue([]),
        transaction: jest.fn(async (cb: (tx: typeof manager) => Promise<unknown>) => cb(manager)),
      },
    } as unknown as Repository<User>;
    return { repo, manager, savedUsers };
  }

  it('onboards a new user as a customer with full contact profile', async () => {
    const user: User = {
      id: 'user-1',
      email: 'customer@example.com',
      phone: null,
      fullName: null,
      cityArea: null,
      onboardingCompleted: false,
      role: UserRole.CUSTOMER,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { repo, manager } = makeRepo(user);
    const service = new UsersService(repo);

    const result = await service.completeOnboarding(
      { id: 'user-1', email: 'customer@example.com' },
      {
        role: UserRole.CUSTOMER,
        fullName: 'Tanvir Ahmed',
        phone: '+8801711000001',
        cityArea: 'Dhanmondi, Dhaka',
        acceptedTermsVersion: '2026-12-26',
      },
    );

    expect(result.termsVersion).toBe('2026-12-26');
    expect(result.termsAcceptedAt).toBeInstanceOf(Date);
    expect(result.role).toBe(UserRole.CUSTOMER);
    expect(result.onboardingCompleted).toBe(true);
    expect(result.fullName).toBe('Tanvir Ahmed');
    expect(result.phone).toBe('+8801711000001');
    expect(result.cityArea).toBe('Dhanmondi, Dhaka');
    expect(manager.query).not.toHaveBeenCalled();
  });

  it('onboards a new user as a mechanic and submits verification details for staff review', async () => {
    const user: User = {
      id: 'user-2',
      email: 'mech@example.com',
      phone: null,
      fullName: null,
      cityArea: null,
      onboardingCompleted: false,
      role: UserRole.CUSTOMER,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { repo, manager } = makeRepo(user);
    const service = new UsersService(repo);

    const result = await service.completeOnboarding(
      { id: 'user-2', email: 'mech@example.com' },
      {
        role: UserRole.MECHANIC,
        fullName: 'Rahim Mia',
        phone: '+8801811000002',
        cityArea: 'Mohammadpur, Dhaka',
        displayName: 'Rahim Auto Care',
        workshopAddress: 'Road 7, Bosila, Mohammadpur',
        nationalId: '1994261234567',
        experienceYears: 6,
        serviceTypes: ['car', 'motorcycle'],
        bio: 'Engine and tire specialist',
      },
    );

    expect(result.role).toBe(UserRole.MECHANIC);
    expect(result.onboardingCompleted).toBe(true);
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "mechanics"'), [
      'user-2',
      'Rahim Auto Care',
      'Engine and tire specialist',
      ['car', 'motorcycle'],
      'Road 7, Bosila, Mohammadpur',
      '1994261234567',
      6,
    ]);
  });

  it('blocks role switching after onboarding is completed and blocks staff role changes', async () => {
    const onboarded: User = {
      id: 'user-3',
      email: 'done@example.com',
      phone: '+8801711000003',
      fullName: 'Done User',
      cityArea: 'Kuril, Dhaka',
      onboardingCompleted: true,
      role: UserRole.CUSTOMER,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const service1 = new UsersService(makeRepo(onboarded).repo);
    await expect(
      service1.completeOnboarding(
        { id: 'user-3', email: 'done@example.com' },
        {
          role: UserRole.MECHANIC,
          fullName: 'Done User',
          phone: '+8801711000003',
          cityArea: 'Kuril, Dhaka',
          displayName: 'Garage',
          workshopAddress: 'Kuril Road 2',
          nationalId: '1234567',
          experienceYears: 3,
          serviceTypes: ['car'],
        },
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    const adminUser: User = { ...onboarded, id: 'admin-1', role: UserRole.ADMIN };
    const service2 = new UsersService(makeRepo(adminUser).repo);
    await expect(
      service2.completeOnboarding(
        { id: 'admin-1', email: 'admin@example.com' },
        {
          role: UserRole.CUSTOMER,
          fullName: 'Admin',
          phone: '+8801711000004',
          cityArea: 'Dhaka',
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects sign-in for a soft-deleted account tombstone', async () => {
    const deletedUser: User = {
      id: 'user-deleted',
      email: null,
      phone: null,
      fullName: null,
      cityArea: null,
      onboardingCompleted: false,
      deletedAt: new Date(),
      role: UserRole.CUSTOMER,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const service = new UsersService(makeRepo(deletedUser).repo);
    await expect(
      service.getOrCreateFromIdentity({ id: 'user-deleted', email: 'deleted@example.com' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('hard-deletes a customer without active jobs when auth removal succeeds', async () => {
    const user: User = {
      id: 'user-4',
      email: 'bye@example.com',
      phone: '+8801711000009',
      fullName: 'Bye User',
      cityArea: 'Dhaka',
      onboardingCompleted: true,
      role: UserRole.CUSTOMER,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { repo, manager } = makeRepo(user);
    const service = new UsersService(repo);

    const result = await service.deleteAccount(
      { id: 'user-4', email: 'bye@example.com' },
      { authDeletedExternally: true },
    );

    expect(result).toEqual({ deleted: true, authRemoved: true });
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO public.deleted_auth_users'),
      ['user-4'],
    );
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM "users"'), [
      'user-4',
    ]);
  });

  it('never recreates a user whose id is recorded in deleted_auth_users', async () => {
    const { repo } = makeRepo(null);
    (repo.manager.query as jest.Mock).mockResolvedValueOnce([
      { tombstoned: true, soft_deleted: false },
    ]);
    const service = new UsersService(repo);

    await expect(
      service.getOrCreateFromIdentity({ id: 'deleted-1', email: 'ghost@example.com' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects requests when auth.users is readable and the user no longer exists there', async () => {
    const { repo } = makeRepo(null);
    (repo.manager.query as jest.Mock)
      .mockResolvedValueOnce([{ tombstoned: false, soft_deleted: false }])
      .mockResolvedValueOnce([{ exists: true }])
      .mockResolvedValueOnce([{ '?column?': 1 }])
      .mockResolvedValueOnce([{ active: false }]);
    const service = new UsersService(repo);

    await expect(service.assertAccountActive('removed-in-auth')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('blocks deletion when the user has an active service request or is staff', async () => {
    const user: User = {
      id: 'user-5',
      email: 'busy@example.com',
      phone: '+8801711000010',
      fullName: 'Busy User',
      cityArea: 'Dhaka',
      onboardingCompleted: true,
      role: UserRole.CUSTOMER,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { repo } = makeRepo(user);
    (repo.manager.query as jest.Mock).mockResolvedValueOnce([{ id: 'req-active' }]);
    const service = new UsersService(repo);

    await expect(
      service.deleteAccount({ id: 'user-5', email: 'busy@example.com' }),
    ).rejects.toBeInstanceOf(ConflictException);

    const adminService = new UsersService(makeRepo({ ...user, role: UserRole.ADMIN }).repo);
    await expect(
      adminService.deleteAccount({ id: 'user-5', email: 'admin@example.com' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
