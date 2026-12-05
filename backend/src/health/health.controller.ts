import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

interface HealthResponse {
  status: 'ok';
  service: 'mistri-api';
  timestamp: string;
}

interface ReadinessResponse {
  status: 'ok';
  service: 'mistri-api';
  database: 'ok';
  timestamp: string;
}

interface PostgisVersionRow {
  version?: string | null;
}

@ApiTags('system')
@Controller('health')
export class HealthController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check whether the API process is running' })
  @ApiOkResponse({ description: 'The API is accepting requests.' })
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      service: 'mistri-api',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check whether PostgreSQL and PostGIS are reachable' })
  @ApiOkResponse({ description: 'The API can query PostgreSQL with PostGIS.' })
  @ApiServiceUnavailableResponse({
    description: 'The database or PostGIS extension is unavailable.',
  })
  async getReadiness(): Promise<ReadinessResponse> {
    try {
      const rows = await this.dataSource.query<PostgisVersionRow[]>(
        'SELECT PostGIS_Version() AS version',
      );
      const version = rows[0]?.version;

      if (typeof version !== 'string' || version.trim().length === 0) {
        throw new Error('PostGIS version missing');
      }

      return {
        status: 'ok',
        service: 'mistri-api',
        database: 'ok',
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        service: 'mistri-api',
        database: 'unavailable',
        timestamp: new Date().toISOString(),
      });
    }
  }
}
