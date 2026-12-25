import 'reflect-metadata';

import { config as loadEnvironment } from 'dotenv';
import { DataSource } from 'typeorm';

import { User } from '../users/user.entity';
import { MechanicProfile } from '../mechanics/mechanic-profile.entity';
import { ServiceRequest } from '../service-requests/service-request.entity';
import { Vehicle } from '../vehicles/vehicle.entity';
import { CreateUsers1763530000000 } from './migrations/1763530000000-create-users';
import { CreateMechanics1763540000000 } from './migrations/1763540000000-create-mechanics';
import { CreateVehiclesAndServiceRequests1763620000000 } from './migrations/1763620000000-create-vehicles-and-service-requests';
import { AddPaidServiceRequestStatus1763630000000 } from './migrations/1763630000000-add-paid-service-request-status';
import { AddJobEngagement1763640000000 } from './migrations/1763640000000-add-job-engagement';
import { AddSettlement1763650000000 } from './migrations/1763650000000-add-settlement';
import { PreserveWalletTopups1763660000000 } from './migrations/1763660000000-preserve-wallet-topups';
import { AddOperations1763670000000 } from './migrations/1763670000000-add-operations';
import { NotifyMechanicOnAssignment1763680000000 } from './migrations/1763680000000-notify-mechanic-on-assignment';
import { AddUserOnboardingProfiles1763690000000 } from './migrations/1763690000000-add-user-onboarding-profiles';
import { AddUserDeletedAtAndAuthSync1763700000000 } from './migrations/1763700000000-add-user-deleted-at-and-auth-sync';
import { EnablePermanentUserDeletion1763710000000 } from './migrations/1763710000000-enable-permanent-user-deletion';
import { LockDownPublicSchema1763720000000 } from './migrations/1763720000000-lock-down-public-schema';
import { ReverifyMechanicOnIdentityChange1763730000000 } from './migrations/1763730000000-reverify-mechanic-on-identity-change';
import { PinFunctionSearchPath1763740000000 } from './migrations/1763740000000-pin-function-search-path';
import { AddProfileChangesAndAvatars1763750000000 } from './migrations/1763750000000-add-profile-changes-and-avatars';
import { NotifyMechanicOnCancellation1763760000000 } from './migrations/1763760000000-notify-mechanic-on-cancellation';
import { AddCancellationReview1763770000000 } from './migrations/1763770000000-add-cancellation-review';
import { AddTermsAcceptance1763780000000 } from './migrations/1763780000000-add-terms-acceptance';
import { AddAccountEnforcement1763790000000 } from './migrations/1763790000000-add-account-enforcement';

loadEnvironment();

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://mistri:change-me-for-local-development@127.0.0.1:5433/mistri';
const databaseSsl = process.env.DATABASE_SSL === 'true';

export const appDataSource = new DataSource({
  type: 'postgres',
  url: databaseUrl,
  ssl: databaseSsl ? { rejectUnauthorized: false } : false,
  entities: [User, MechanicProfile, Vehicle, ServiceRequest],
  migrations: [
    CreateUsers1763530000000,
    CreateMechanics1763540000000,
    CreateVehiclesAndServiceRequests1763620000000,
    AddPaidServiceRequestStatus1763630000000,
    AddJobEngagement1763640000000,
    AddSettlement1763650000000,
    PreserveWalletTopups1763660000000,
    AddOperations1763670000000,
    NotifyMechanicOnAssignment1763680000000,
    AddUserOnboardingProfiles1763690000000,
    AddUserDeletedAtAndAuthSync1763700000000,
    EnablePermanentUserDeletion1763710000000,
    LockDownPublicSchema1763720000000,
    ReverifyMechanicOnIdentityChange1763730000000,
    PinFunctionSearchPath1763740000000,
    AddProfileChangesAndAvatars1763750000000,
    NotifyMechanicOnCancellation1763760000000,
    AddCancellationReview1763770000000,
    AddTermsAcceptance1763780000000,
    AddAccountEnforcement1763790000000,
  ],
  migrationsTableName: 'typeorm_migrations',
  synchronize: false,
});
