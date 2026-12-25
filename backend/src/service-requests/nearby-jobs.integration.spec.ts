import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { appDataSource } from '../database/data-source';
import type { JobEventsGateway } from '../job-engagement/job-events.gateway';
import { JobOutbox } from '../job-engagement/job-outbox.service';
import { MechanicProfile } from '../mechanics/mechanic-profile.entity';
import { MechanicsService } from '../mechanics/mechanics.service';
import { Vehicle } from '../vehicles/vehicle.entity';
import { ServiceRequest } from './service-request.entity';
import { ServiceRequestsService } from './service-requests.service';

const connection = process.env.MISTRI_PHASE7_TEST_DATABASE_URL;
const integration = connection ? describe : describe.skip;

integration('Nearby jobs with PostgreSQL/PostGIS', () => {
  let db: DataSource;
  let service: ServiceRequestsService;
  const customer = randomUUID();
  const nearMechanic = randomUUID();
  const farMechanic = randomUUID();
  const unlocatedMechanic = randomUUID();
  const offlineMechanic = randomUUID();
  const mechanics: string[] = [nearMechanic, farMechanic, unlocatedMechanic, offlineMechanic];
  // Offsets north of the near mechanic: about 2.2 km, 0.1 km, 9.4 km and 11.1 km.
  const middleJob = randomUUID();
  const closeJob = randomUUID();
  const edgeJob = randomUUID();
  const outsideJob = randomUUID();
  const jobs: string[] = [middleJob, closeJob, edgeJob, outsideJob];

  async function visibleTo(mechanic: string) {
    const visible = await service.listAvailableForMechanic(mechanic);
    return visible
      .filter((job) => jobs.includes(job.id))
      .map((job) => ({ id: job.id, distanceMeters: job.distanceMeters }));
  }

  beforeAll(async () => {
    const target = new URL(connection!);
    if (
      target.hostname !== '127.0.0.1' ||
      !/^\/mistri_phase7_test_[a-z0-9_]+$/.test(target.pathname)
    ) {
      throw new Error('Use a dedicated loopback mistri_phase7_test_* database.');
    }
    const options = appDataSource.options;
    if (options.type !== 'postgres') throw new Error('Expected PostgreSQL configuration');
    db = new DataSource({ ...options, url: connection, ssl: false });
    await db.initialize();
    await db.runMigrations();
    service = new ServiceRequestsService(
      db.getRepository(ServiceRequest),
      db.getRepository(Vehicle),
      db.getRepository(MechanicProfile),
    );

    await db.query("INSERT INTO users(id,role) VALUES ($1,'customer')", [customer]);
    const locations: Array<[string, boolean, number | null]> = [
      [nearMechanic, true, 23.75],
      [farMechanic, true, 23.35],
      [unlocatedMechanic, true, null],
      [offlineMechanic, false, null],
    ];
    for (const [id, online, latitude] of locations) {
      await db.query("INSERT INTO users(id,role) VALUES ($1,'mechanic')", [id]);
      // The hours-old timestamp stands for a mechanic waiting in one place.
      await db.query(
        `INSERT INTO mechanics(user_id,display_name,service_types,verification,is_online,
           current_location,location_updated_at)
         VALUES ($1,'Fixture',ARRAY['car'],'verified',$2,
           CASE WHEN $3::float8 IS NULL THEN NULL
             ELSE ST_SetSRID(ST_MakePoint(90.4,$3::float8),4326)::geography END,
           CASE WHEN $3::float8 IS NULL THEN NULL ELSE now() - interval '3 hours' END)`,
        [id, online, latitude],
      );
      await db.query(
        'INSERT INTO push_installations(token,user_id,last_seen_at) VALUES ($1,$2,now())',
        [`ExponentPushToken[${id}]`, id],
      );
    }
    const [vehicle] = await db.query<Array<{ id: string }>>(
      "INSERT INTO vehicles(customer_id,label,vehicle_type) VALUES ($1,'Fixture','car') RETURNING id",
      [customer],
    );
    if (!vehicle) throw new Error('Missing vehicle fixture');
    for (const [id, latitude] of [
      [middleJob, 23.77],
      [closeJob, 23.751],
      [edgeJob, 23.835],
      [outsideJob, 23.85],
    ] as const) {
      await db.query(
        `INSERT INTO service_requests(id,customer_id,vehicle_id,service_type,description,location)
         VALUES ($1,$2,$3,'flat tyre','Fixture',ST_SetSRID(ST_MakePoint(90.4,$4),4326)::geography)`,
        [id, customer, vehicle.id, latitude],
      );
    }
  }, 30000);

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (!db?.isInitialized) return;
    try {
      await db.query('DELETE FROM service_requests WHERE customer_id = $1', [customer]);
      await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[customer, ...mechanics]]);
    } finally {
      await db.destroy();
    }
  });

  it('lists jobs within 10 km, nearest first, with rounded distances', async () => {
    await expect(visibleTo(nearMechanic)).resolves.toEqual([
      { id: closeJob, distanceMeters: 500 },
      { id: middleJob, distanceMeters: 2500 },
      { id: edgeJob, distanceMeters: 9500 },
    ]);
    await expect(visibleTo(farMechanic)).resolves.toEqual([]);
  });

  it('shows every open job, without distances, to a mechanic with no location', async () => {
    const visible = await visibleTo(unlocatedMechanic);
    expect(visible.map((job) => job.id).sort()).toEqual([...jobs].sort());
    expect(visible.every((job) => job.distanceMeters === null)).toBe(true);
  });

  it('keeps a mechanic who is waiting in one place visible to customers', async () => {
    const mechanicsService = new MechanicsService(db.getRepository(MechanicProfile));
    const position = { latitude: 23.75, longitude: 90.4 };
    const isVisible = async () =>
      (await mechanicsService.findNearby({ ...position, radiusMeters: 1000 })).some(
        (mechanic) => mechanic.userId === nearMechanic,
      );

    expect(await isVisible()).toBe(false);
    await mechanicsService.updateLocation(nearMechanic, position);
    expect(await isVisible()).toBe(true);
    await expect(mechanicsService.updateLocation(nearMechanic, position)).rejects.toThrow(
      '90 seconds in one place',
    );
  });

  it('alerts the same online mechanics who can see the job', async () => {
    const notifyAvailableJob = jest.fn();
    const outbox = new JobOutbox(db, { notifyAvailableJob } as unknown as JobEventsGateway);
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{}'));

    await outbox.notifyOnlineMechanicsOfNewCall(middleJob, {
      serviceType: 'flat tyre',
      vehicleLabel: 'Fixture',
      vehicleType: 'car',
    });

    const [recipients] = notifyAvailableJob.mock.calls[0] as [string[]];
    expect(recipients.filter((id) => mechanics.includes(id)).sort()).toEqual(
      [nearMechanic, unlocatedMechanic].sort(),
    );
    const messages = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Array<{
      to: string;
    }>;
    const tokens = messages.map((message) => message.to);
    expect(tokens).toContain(`ExponentPushToken[${nearMechanic}]`);
    expect(tokens).toContain(`ExponentPushToken[${unlocatedMechanic}]`);
    expect(tokens).not.toContain(`ExponentPushToken[${farMechanic}]`);
    expect(tokens).not.toContain(`ExponentPushToken[${offlineMechanic}]`);
  });
});
