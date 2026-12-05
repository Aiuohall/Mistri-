import { ServiceUnavailableException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns the API liveness payload without querying the database', () => {
    const query = jest.fn();
    const controller = new HealthController({ query } as unknown as DataSource);

    expect(controller.getHealth()).toEqual({
      status: 'ok',
      service: 'mistri-api',
      timestamp: expect.any(String),
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('returns readiness when PostgreSQL and PostGIS respond', async () => {
    const query = jest.fn().mockResolvedValue([{ version: '3.4 USE_GEOS=1' }]);
    const controller = new HealthController({ query } as unknown as DataSource);

    await expect(controller.getReadiness()).resolves.toEqual({
      status: 'ok',
      service: 'mistri-api',
      database: 'ok',
      timestamp: expect.any(String),
    });
    expect(query).toHaveBeenCalledWith('SELECT PostGIS_Version() AS version');
  });

  it('returns HTTP 503 when the database query fails', async () => {
    const query = jest.fn().mockRejectedValue(new Error('connection refused'));
    const controller = new HealthController({ query } as unknown as DataSource);

    await expect(controller.getReadiness()).rejects.toThrow(ServiceUnavailableException);
  });

  it('returns HTTP 503 when PostGIS returns an empty version', async () => {
    const query = jest.fn().mockResolvedValue([{ version: '' }]);
    const controller = new HealthController({ query } as unknown as DataSource);

    await expect(controller.getReadiness()).rejects.toThrow(ServiceUnavailableException);
  });
});
