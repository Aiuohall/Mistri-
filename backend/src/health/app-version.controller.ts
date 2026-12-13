import { Controller, Get, Header, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { EnvironmentVariables } from '../config/environment.validation';

export interface AppVersionResponse {
  latestVersion: string | null;
  minSupportedVersion: string | null;
  androidUrl: string | null;
  iosUrl: string | null;
  message: string | null;
}

function readOptional(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

@ApiTags('system')
@Controller('app-version')
export class AppVersionController {
  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Return latest published mobile app versions and update links' })
  @ApiOkResponse({ description: 'Current mobile release metadata.' })
  getAppVersion(): AppVersionResponse {
    return {
      latestVersion: readOptional(this.config.get('MOBILE_LATEST_VERSION', { infer: true })),
      minSupportedVersion: readOptional(this.config.get('MOBILE_MIN_VERSION', { infer: true })),
      androidUrl: readOptional(this.config.get('MOBILE_ANDROID_UPDATE_URL', { infer: true })),
      iosUrl: readOptional(this.config.get('MOBILE_IOS_UPDATE_URL', { infer: true })),
      message: readOptional(this.config.get('MOBILE_UPDATE_MESSAGE', { infer: true })),
    };
  }
}
