import { randomUUID } from 'node:crypto';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { appDataSource } from '../database/data-source';
import { MechanicProfile } from '../mechanics/mechanic-profile.entity';
import { MechanicsService } from '../mechanics/mechanics.service';
import { User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { SupabaseJwtVerifier } from '../auth/supabase-jwt-verifier.service';
import { SettlementService } from '../settlement/settlement.service';
import { ManualBkashProvider } from '../settlement/topup-provider';
import { SettlementController } from '../settlement/settlement.controller';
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
        ...details,
      } as never,
    );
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
