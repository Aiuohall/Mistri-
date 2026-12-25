import { randomUUID } from 'node:crypto';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { CleanupService } from '../database/cleanup.service';
import { appDataSource } from '../database/data-source';
import { MechanicProfile } from '../mechanics/mechanic-profile.entity';
import { MechanicsService } from '../mechanics/mechanics.service';
import { User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { SupabaseJwtVerifier } from '../auth/supabase-jwt-verifier.service';
import { SettlementService } from '../settlement/settlement.service';
import { ManualBkashProvider } from '../settlement/topup-provider';
import { SettlementController } from '../settlement/settlement.controller';
import { ServiceRequest } from '../service-requests/service-request.entity';
import { ServiceRequestsService } from '../service-requests/service-requests.service';
import { Vehicle } from '../vehicles/vehicle.entity';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';

const connection = process.env.MISTRI_PHASE9_TEST_DATABASE_URL;
(connection ? describe : describe.skip)('Staff console API on PostgreSQL', () => {
  const staff = randomUUID(),
    finance = randomUUID(),
    mechanic = randomUUID(),
    customer = randomUUID(),
    job = randomUUID();
  let db: DataSource, app: INestApplication, base: string;
  const previousSandbox = process.env.MISTRI_WALLET_SANDBOX;
  const cmd = (action: string, version = 0) => ({
    action,
    version,
    reason: 'Fixture decision',
    commandId: randomUUID(),
  });
  const request = (actor: string, path: string, body?: object) =>
    fetch(base + '/operations/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + actor, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  beforeAll(async () => {
    const url = new URL(connection!);
    if (
      url.hostname !== '127.0.0.1' ||
      !/^\/mistri_phase9_test_[a-z0-9_]+$/.test(url.pathname) ||
      url.search ||
      appDataSource.options.type !== 'postgres'
    )
      throw Error('Dedicated local Phase 9 database required.');
    db = new DataSource({ ...appDataSource.options, url: connection, ssl: false });
    await db.initialize();
    await db.runMigrations();
    process.env.MISTRI_WALLET_SANDBOX = 'true';
    await db.query("INSERT INTO users(id,role,staff_scopes) VALUES($1,'admin',ARRAY['finance'])", [
      finance,
    ]);
    await db.query(
      `INSERT INTO users(id,role,staff_scopes) VALUES($1,'admin',ARRAY['support','verification']),($2,'mechanic','{}'),($3,'customer','{}')`,
      [staff, mechanic, customer],
    );
    await db.query("INSERT INTO mechanics(user_id,display_name) VALUES($1,'Fixture garage')", [
      mechanic,
    ]);
    const [vehicle] = await db.query(
      "INSERT INTO vehicles(customer_id,label,vehicle_type) VALUES($1,'Fixture','car') RETURNING id",
      [customer],
    );
    await db.query(
      `INSERT INTO service_requests(id,customer_id,vehicle_id,mechanic_id,service_type,description,location,status,accepted_at)
      VALUES($1,$2,$3,$4,'tyre','Fixture',ST_SetSRID(ST_MakePoint(90,23),4326),'completed',now())`,
      [job, customer, vehicle.id, mechanic],
    );
    await db.query(
      "INSERT INTO job_reviews(request_id,mechanic_id,rating,comment) VALUES($1,$2,3,'Fixture review')",
      [job, mechanic],
    );
    const mod = await Test.createTestingModule({
      controllers: [OperationsController, SettlementController],
      providers: [
        OperationsService,
        { provide: DataSource, useValue: db },
        {
          provide: SettlementService,
          useValue: new SettlementService(db, new ManualBkashProvider()),
        },
        {
          provide: SupabaseJwtVerifier,
          useValue: { verifyAccessToken: async (id: string) => ({ id }) },
        },
        { provide: UsersService, useValue: new UsersService(db.getRepository(User)) },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  }, 30000);
  afterAll(async () => {
    if (previousSandbox === undefined) delete process.env.MISTRI_WALLET_SANDBOX;
    else process.env.MISTRI_WALLET_SANDBOX = previousSandbox;
    await app?.close();
    if (db?.isInitialized) await db.destroy();
  });
  it('enforces current role and queue permissions on staff routes', async () => {
    for (const actor of [customer, mechanic])
      for (const path of [
        'jobs',
        'mechanics',
        'reports',
        'disputes',
        'cancellations',
        'accounts',
        'profiles',
        'transfers',
        'audit?scope=support',
      ]) {
        expect((await request(actor, path)).status).toBe(403);
      }
    expect((await request(staff, 'audit?scope=finance')).status).toBe(403);
    expect((await request(staff, 'jobs?after=invalid')).status).toBe(400);
    const jobs = await (await request(staff, 'jobs')).json();
    expect(jobs.items[0]).not.toHaveProperty('location');
    expect(jobs.items[0]).not.toHaveProperty('registration_number');
  });
  it('lets finance approve a transfer once and records its decision in the console', async () => {
    const transfer = await app
      .get(SettlementService)
      .submit(mechanic, 1000, randomUUID().replaceAll('-', ''));
    const path = 'topups/' + transfer.id + '/decision';
    const approval = { status: 'approved', reason: 'Matched fixture statement' };
    expect((await request(staff, path, approval)).status).toBe(403);
    expect((await request(finance, 'jobs')).status).toBe(403);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await request(finance, path, approval)).status).toBe(201);
    }
    const response = await request(finance, 'transfers?status=approved');
    expect(response.status).toBe(200);
    expect((await response.json()).items).toContainEqual(
      expect.objectContaining({
        id: transfer.id,
        actor_id: finance,
        reason: approval.reason,
      }),
    );
    const audit = await (await request(finance, 'audit?scope=finance')).json();
    expect(
      audit.items.filter((entry: { subject_id: string }) => entry.subject_id === transfer.id),
    ).toEqual([expect.objectContaining({ action: 'approved', actor_id: finance })]);
  });
  it('keeps a name or phone change waiting until staff decide on it', async () => {
    const users = new UsersService(db.getRepository(User));
    const identity = { id: customer };
    await users.updateProfile(identity, {
      fullName: 'Rahim',
      phone: '+8801711111111',
      cityArea: 'Dhaka',
    });
    expect(await users.latestProfileChange(customer)).toBeNull();

    const unchanged = await users.updateProfile(identity, {
      fullName: 'Karim',
      cityArea: 'Uttara',
    });
    expect(unchanged).toMatchObject({ fullName: 'Rahim', cityArea: 'Uttara' });
    const queued = await (await request(staff, 'profiles')).json();
    const first = queued.items.find((i: { user_id: string }) => i.user_id === customer);
    expect(first.detail).toContain('Requested name: Karim');

    // A second edit replaces the first and keeps the part that was not edited.
    await users.updateProfile(identity, { phone: '+8801722222222' });
    expect((await request(staff, 'decisions/' + first.id, cmd('approve-profile'))).status).toBe(
      409,
    );
    expect(await users.latestProfileChange(customer)).toEqual({
      fullName: 'Karim',
      phone: '+8801722222222',
      status: 'pending',
    });
    const [pending] = await db.query(
      "SELECT id FROM profile_change_requests WHERE user_id=$1 AND status='pending'",
      [customer],
    );
    const path = 'decisions/' + pending.id;
    expect((await request(finance, path, cmd('approve-profile'))).status).toBe(403);
    const results = await Promise.all(
      ['approve-profile', 'approve-profile'].map((action) => request(staff, path, cmd(action))),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await users.findById(customer)).toMatchObject({
      fullName: 'Karim',
      phone: '+8801722222222',
    });
    expect(await users.latestProfileChange(customer)).toBeNull();

    await users.updateProfile(identity, { fullName: 'Someone else' });
    const [refused] = await db.query(
      "SELECT id FROM profile_change_requests WHERE user_id=$1 AND status='pending'",
      [customer],
    );
    expect((await request(staff, 'decisions/' + refused.id, cmd('reject-profile'))).status).toBe(
      201,
    );
    expect((await users.findById(customer))?.fullName).toBe('Karim');
    expect(await users.latestProfileChange(customer)).toMatchObject({ status: 'rejected' });
  });
  it('sends cancellations after arrival to support with contacts and follow-up signals', async () => {
    const jobs = new ServiceRequestsService(
      db.getRepository(ServiceRequest),
      db.getRepository(Vehicle),
      db.getRepository(MechanicProfile),
    );
    const buyer = randomUUID(),
      garage = randomUUID();
    await db.query(
      `INSERT INTO users(id,role,full_name,phone) VALUES
       ($1,'customer','Nadia','+8801755555555'),($2,'mechanic','Salam','+8801766666666')`,
      [buyer, garage],
    );
    // About 100 m from the pickup point below.
    await db.query(
      `INSERT INTO mechanics(user_id,display_name,verification,is_online,current_location,location_updated_at)
       VALUES($1,'Salam Garage','verified',true,ST_SetSRID(ST_MakePoint(90,23.0009),4326),now())`,
      [garage],
    );
    const cancelled = async (from: string, latitude: number, assigned = true) => {
      const [vehicle] = await db.query(
        "INSERT INTO vehicles(customer_id,label,vehicle_type) VALUES($1,'Bike','motorcycle') RETURNING id",
        [buyer],
      );
      const id = randomUUID();
      await db.query(
        `INSERT INTO service_requests(id,customer_id,vehicle_id,mechanic_id,service_type,description,location,status,accepted_at)
         VALUES($1,$2,$3,$4,'flat_tire','Fixture',ST_SetSRID(ST_MakePoint(90,$5),4326),$6,CASE WHEN $4::uuid IS NULL THEN NULL ELSE now() END)`,
        [id, buyer, vehicle.id, assigned ? garage : null, latitude, from],
      );
      await jobs.cancel(buyer, id, assigned ? 'mechanic_asked' : undefined);
      return { id, vehicle: vehicle.id as string };
    };
    const unassigned = await cancelled('open', 23, false);
    const farAway = await cancelled('en_route', 23.1);
    const arrived = await cancelled('arrived', 23.1);
    const neverTapped = await cancelled('en_route', 23);

    const list = async (status = 'open') =>
      (await (await request(staff, 'cancellations?status=' + status)).json()).items as Array<
        Record<string, unknown> & { id: string; request_id: string }
      >;
    const find = async (id: string) => (await list()).find((item) => item.request_id === id);
    expect(await find(unassigned.id)).toBeUndefined();
    expect(await find(farAway.id)).toBeUndefined();
    expect(await find(neverTapped.id)).toMatchObject({
      title: 'Cancelled with the mechanic at the pickup point, not marked as arrived',
      cancelled_from: 'en_route',
    });
    expect(await find(arrived.id)).toMatchObject({
      title: 'Cancelled after the mechanic arrived',
      cancelled_from: 'arrived',
      cancel_reason: 'mechanic_asked',
      customer_name: 'Nadia',
      customer_phone: '+8801755555555',
      mechanic_name: 'Salam Garage',
      mechanic_phone: '+8801766666666',
      requested_again: false,
      still_waiting: true,
      other_mechanic_flags: 1,
      other_pair_flags: 1,
    });
    expect(await (await request(staff, 'alerts')).json()).toMatchObject({ openCancellations: 2 });

    await db.query(
      "UPDATE service_requests SET cancelled_at=now()-interval '31 minutes' WHERE id=$1",
      [arrived.id],
    );
    expect(await find(arrived.id)).toMatchObject({ requested_again: false, still_waiting: false });
    await jobs.create(buyer, {
      vehicleId: neverTapped.vehicle,
      serviceType: 'flat_tire',
      description: 'Still flat',
      latitude: 23,
      longitude: 90,
    });
    expect(await find(neverTapped.id)).toMatchObject({ requested_again: true });

    const path = 'decisions/' + (await find(arrived.id))!.id;
    expect((await request(finance, path, cmd('resolve'))).status).toBe(403);
    expect((await request(staff, path, cmd('hide'))).status).toBe(409);
    expect((await request(staff, path, cmd('dismiss'))).status).toBe(201);
    expect((await list('dismissed')).map((item) => item.request_id)).toContain(arrived.id);
    expect(await find(neverTapped.id)).toMatchObject({ other_mechanic_flags: 0 });
  });
  it('bans and penalises accounts, and keeps banned people out', async () => {
    const users = new UsersService(db.getRepository(User));
    const garage = randomUUID(),
      buyer = randomUUID(),
      job = randomUUID();
    await db.query(
      `INSERT INTO users(id,role,full_name,phone) VALUES
       ($1,'mechanic','Kabir','+880 1777-777777'),($2,'customer','Lima','01788888888')`,
      [garage, buyer],
    );
    await db.query(
      `INSERT INTO mechanics(user_id,display_name,verification,is_online,national_id)
       VALUES($1,'Kabir Motors','verified',true,'NID-55 66')`,
      [garage],
    );
    await db.query("INSERT INTO push_installations(token,user_id) VALUES('ban-token',$1)", [
      garage,
    ]);
    const [vehicle] = await db.query(
      "INSERT INTO vehicles(customer_id,label,vehicle_type) VALUES($1,'Car','car') RETURNING id",
      [buyer],
    );
    await db.query(
      `INSERT INTO service_requests(id,customer_id,vehicle_id,mechanic_id,service_type,description,location,status,accepted_at)
       VALUES($1,$2,$3,$4,'tyre','Fixture',ST_SetSRID(ST_MakePoint(90,23),4326),'en_route',now())`,
      [job, buyer, vehicle.id, garage],
    );
    const find = async (q: string, status = 'all') =>
      (
        await (
          await request(staff, 'accounts?status=' + status + '&q=' + encodeURIComponent(q))
        ).json()
      ).items as Array<Record<string, unknown> & { penalties: { id: string }[] }>;
    for (const q of ['01777777777', 'kabir motors', garage])
      expect((await find(q)).map((item) => item.id)).toEqual([garage]);
    expect(await find(staff)).toEqual([]);

    const path = 'decisions/' + garage;
    const fine = { ...cmd('penalty'), amount: 50000, reason: 'Took payment outside the app' };
    expect((await request(finance, path, fine)).status).toBe(403);
    expect((await request(staff, path, cmd('penalty'))).status).toBe(400);
    expect((await request(staff, path, { ...cmd('ban'), amount: 500 })).status).toBe(400);
    for (let attempt = 0; attempt < 2; attempt++)
      expect((await request(staff, path, fine)).status).toBe(201);
    expect((await request(staff, path, { ...fine, amount: 60000 })).status).toBe(409);
    expect(await users.duePenalties(garage)).toEqual([
      { id: expect.any(String), amount: 50000, reason: fine.reason },
    ]);
    expect((await find(garage, 'penalty')).length).toBe(1);
    const history = await (await request(staff, 'audit?scope=support')).json();
    expect(history.items).toContainEqual(
      expect.objectContaining({ action: 'penalty', reason: 'BDT 500.00 · ' + fine.reason }),
    );

    expect((await request(staff, 'decisions/' + staff, cmd('ban'))).status).toBe(409);
    const bans = await Promise.all([1, 2].map(() => request(staff, path, cmd('ban'))));
    expect(bans.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await find(garage, 'banned'))[0]).toMatchObject({
      status: 'banned',
      ban_reason: 'Fixture decision',
    });
    const blocked = await request(garage, 'jobs');
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({
      code: 'ACCOUNT_BANNED',
      reason: 'Fixture decision',
    });
    expect(
      await db.query(
        `SELECT s.status,s.cancelled_from,m.is_online,
          (SELECT count(*)::int FROM push_installations WHERE user_id=$2) AS phones,
          (SELECT bool_or(notify) FROM job_outbox WHERE request_id=$1 AND recipient_id=$3) AS told
         FROM service_requests s JOIN mechanics m ON m.user_id=$2 WHERE s.id=$1`,
        [job, garage, buyer],
      ),
    ).toEqual([
      { status: 'cancelled', cancelled_from: 'en_route', is_online: false, phones: 0, told: true },
    ]);

    const signUp = (phone: string, nationalId?: string) =>
      users.completeOnboarding({ id: randomUUID() }, {
        role: nationalId ? 'mechanic' : 'customer',
        fullName: 'Someone New',
        phone,
        cityArea: 'Dhaka',
        nationalId,
        serviceTypes: ['car'],
      } as never);
    await expect(signUp('01777777777')).rejects.toMatchObject({
      response: { code: 'DETAILS_BANNED' },
    });
    await expect(signUp('01799999999', 'nid5566')).rejects.toMatchObject({
      response: { code: 'DETAILS_BANNED' },
    });
    await expect(signUp('01799999999')).resolves.toMatchObject({ onboardingCompleted: true });

    expect((await request(staff, path, cmd('unban'))).status).toBe(201);
    await expect(users.assertAccountActive(garage)).resolves.toBeUndefined();
    await expect(users.assertCanDeleteAccount({ id: garage })).rejects.toMatchObject({
      response: { code: 'ACCOUNT_UNDER_REVIEW' },
    });
    const [penalty] = (await find(garage))[0]!.penalties;
    const close = 'decisions/' + penalty!.id;
    expect((await request(staff, close, cmd('penalty-paid'))).status).toBe(201);
    expect((await request(staff, close, cmd('penalty-waive'))).status).toBe(409);
    expect(await users.duePenalties(garage)).toEqual([]);
    await expect(users.assertCanDeleteAccount({ id: garage })).resolves.toBeUndefined();
  });
  it('cleans up expired rows and keeps evidence', async () => {
    const old = randomUUID();
    await db.query(
      `INSERT INTO operations_audit(scope,actor_id,subject_id,action,reason,created_at) VALUES
       ('support',$1,$2,'read.jobs','old view',now()-interval '100 days'),
       ('support',$1,$2,'read.jobs','new view',now()-interval '10 days'),
       ('support',$1,$2,'ban','old decision',now()-interval '900 days')`,
      [staff, old],
    );
    await db.query(
      `INSERT INTO push_installations(token,user_id,last_seen_at) VALUES
       ('old-phone',$1,now()-interval '91 days'),('new-phone',$1,now())`,
      [customer],
    );
    await db.query(
      `INSERT INTO profile_change_requests(user_id,full_name,status,created_at) VALUES
       ($1,'Old',  'superseded',now()-interval '31 days'),($1,'Kept','rejected',now()-interval '31 days')`,
      [customer],
    );
    const cleanup = new CleanupService(db);
    expect(await cleanup.runOnce()).toEqual({
      'staff page views': 1,
      'unused phone registrations': 1,
      'replaced profile changes': 1,
    });
    expect(Object.values(await cleanup.runOnce())).toEqual([0, 0, 0]);
    expect(
      await db.query('SELECT reason FROM operations_audit WHERE subject_id=$1 ORDER BY id', [old]),
    ).toEqual([{ reason: 'new view' }, { reason: 'old decision' }]);
    await expect(
      db.query("DELETE FROM operations_audit WHERE reason='old decision'"),
    ).rejects.toThrow('immutable');
    await expect(
      db.query("UPDATE operations_audit SET reason='x' WHERE reason='new view'"),
    ).rejects.toThrow('immutable');
  });
  it('stores a small JPEG profile picture and refuses anything else', async () => {
    const users = new UsersService(db.getRepository(User));
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
    await expect(
      users.setAvatar({ id: customer }, Buffer.from('<svg/>').toString('base64')),
    ).rejects.toThrow('JPEG');
    await users.setAvatar({ id: customer }, jpeg);
    expect(await users.getAvatar(customer)).toBe('data:image/jpeg;base64,' + jpeg);
    await users.removeAvatar(customer);
    expect(await users.getAvatar(customer)).toBeNull();
  });
  it('only verifies a rejected mechanic after they send their details again', async () => {
    const rejected = randomUUID();
    await db.query(
      `INSERT INTO users(id,email,role,onboarding_completed) VALUES($1,$2,'mechanic',true)`,
      [rejected, rejected + '@example.com'],
    );
    await db.query(
      `INSERT INTO mechanics(user_id,display_name,service_types) VALUES($1,'Rejected','{car}')`,
      [rejected],
    );
    const path = 'decisions/' + rejected;
    const stored = async () =>
      (
        await db.query(
          'SELECT verification,verification_version AS version FROM mechanics WHERE user_id=$1',
          [rejected],
        )
      )[0];
    expect((await request(staff, path, cmd('reject', 0))).status).toBe(201);
    expect((await request(staff, path, cmd('verify', 1))).status).toBe(409);
    expect(await stored()).toEqual({ verification: 'rejected', version: 1 });

    const mechanics = new MechanicsService(db.getRepository(MechanicProfile));
    const details = { displayName: 'Corrected', serviceTypes: ['car'] };
    expect(await mechanics.upsertProfile(rejected, details)).toMatchObject({
      verification: 'pending',
      isOnline: false,
    });
    expect(await stored()).toEqual({ verification: 'pending', version: 2 });
    expect((await request(staff, path, cmd('reject', 2))).status).toBe(201);

    await new UsersService(db.getRepository(User)).completeOnboarding(
      { id: rejected, email: rejected + '@example.com' } as never,
      {
        role: 'mechanic',
        fullName: 'Rejected Mechanic',
        phone: '+8801700000099',
        cityArea: 'Dhaka',
        acceptedTermsVersion: '2026-12-26',
        ...details,
      } as never,
    );
    const [agreed] = await db.query(
      'SELECT terms_version,terms_accepted_at FROM users WHERE id=$1',
      [rejected],
    );
    expect(agreed).toEqual({ terms_version: '2026-12-26', terms_accepted_at: expect.any(Date) });
    expect(await stored()).toEqual({ verification: 'pending', version: 4 });
    expect((await request(staff, path, cmd('verify', 4))).status).toBe(201);
    // Saving again must not disturb an approved mechanic.
    await mechanics.upsertProfile(rejected, details);
    expect(await stored()).toEqual({ verification: 'verified', version: 5 });

    await mechanics.updateAvailability(rejected, { isOnline: true });
    const { locationUpdatedAt } = await mechanics.updateLocation(rejected, {
      latitude: 23.75,
      longitude: 90.37,
    });
    expect(Date.parse(locationUpdatedAt)).not.toBeNaN();
    await expect(
      mechanics.updateLocation(rejected, { latitude: 23.75, longitude: 90.37 }),
    ).rejects.toThrow('at least 15 seconds');
  });
  it('verifies once and enforces suspension despite retries or stale decisions', async () => {
    const path = 'decisions/' + mechanic,
      verify = cmd('verify');
    await expect(
      db.query('UPDATE mechanics SET is_online=true WHERE user_id=$1', [mechanic]),
    ).rejects.toThrow('mechanic_online_eligibility');
    expect(
      (await Promise.all([request(staff, path, verify), request(staff, path, verify)])).map(
        (r) => r.status,
      ),
    ).toEqual([201, 201]);
    await db.query(
      'UPDATE mechanics SET is_online=true,current_location=ST_SetSRID(ST_MakePoint(90,23),4326) WHERE user_id=$1',
      [mechanic],
    );
    expect((await request(staff, path, cmd('suspend', 0))).status).toBe(409);
    expect((await request(staff, path, cmd('suspend', 1))).status).toBe(201);
    expect((await request(staff, path, verify)).status).toBe(201);
    expect(
      (
        await db.query(
          'SELECT verification,is_online,current_location FROM mechanics WHERE user_id=$1',
          [mechanic],
        )
      )[0],
    ).toEqual({ verification: 'suspended', is_online: false, current_location: null });
    expect(
      await db.query('SELECT action FROM operations_audit WHERE subject_id=$1 ORDER BY id', [
        mechanic,
      ]),
    ).toEqual([{ action: 'verify' }, { action: 'suspend' }]);
  });
  it('resolves disputes, moderates reported reviews and preserves the audit history', async () => {
    for (const [action, queue, decision] of [
      ['open-dispute', 'disputes', 'resolve'],
      ['report-review', 'reports', 'hide'],
    ]) {
      expect((await request(staff, 'decisions/' + job, cmd(action!))).status).toBe(201);
      expect((await request(staff, 'decisions/' + job, cmd(action!))).status).toBe(409);
      const [entry] = await db.query(
        "SELECT id FROM operations_cases WHERE request_id=$1 AND status='open'",
        [job],
      );
      expect((await request(staff, queue!)).status).toBe(200);
      const choices = await Promise.all(
        [1, 2].map(() => request(staff, 'decisions/' + entry.id, cmd(decision!))),
      );
      expect(choices.map((r) => r.status).sort()).toEqual([201, 409]);
    }
    expect(
      (await db.query('SELECT published FROM job_reviews WHERE request_id=$1', [job]))[0].published,
    ).toBe(false);
    const audit = await (await request(staff, 'audit?scope=support')).json();
    const ids = audit.items.map((event: { id: string }) => event.id).join(',');
    await request(staff, 'jobs');
    const exportPath = 'audit?scope=support&ids=' + ids;
    expect((await (await request(staff, exportPath)).json()).items).toEqual(audit.items);
    expect(audit.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ actor_id: staff, action: 'hide', reason: 'Fixture decision' }),
      ]),
    );
    await expect(
      db.query('UPDATE operations_audit SET reason=$1 WHERE id=$2', ['edited', audit.items[0].id]),
    ).rejects.toThrow('immutable');
    await db.query("UPDATE users SET staff_scopes='{}' WHERE id=$1", [staff]);
    expect((await request(staff, exportPath)).status).toBe(403);
    expect((await request(staff, 'jobs')).status).toBe(403);
    expect((await request(staff, 'decisions/' + mechanic, cmd('verify', 2))).status).toBe(403);
  });
});
