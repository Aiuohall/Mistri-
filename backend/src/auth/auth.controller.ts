import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { AuthenticatedIdentity } from './authenticated-identity.interface';
import { CurrentAuthUser } from './current-auth-user.decorator';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';
import { SupabaseAuthGuard } from './supabase-auth.guard';
import { SupabaseJwtVerifier } from './supabase-jwt-verifier.service';
import { AuthUserResponse } from './dto/auth-user.response';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto';
import { UpdateUserProfileDto } from './dto/update-user-profile.dto';
import { UserRole } from '../users/user-role.enum';
import { UsersService } from '../users/users.service';
import { sandboxRate } from '../settlement/sandbox';

@ApiTags('auth')
@ApiBearerAuth()
@Controller('auth')
@UseGuards(SupabaseAuthGuard)
export class AuthController {
  constructor(
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(SupabaseJwtVerifier) private readonly jwtVerifier: SupabaseJwtVerifier,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Verify a Supabase access token and return the local user profile' })
  @ApiOkResponse({ type: AuthUserResponse })
  async getMe(
    @CurrentAuthUser() identity: AuthenticatedIdentity,
    @Headers('authorization') authorization?: string,
  ): Promise<AuthUserResponse> {
    const match = /^Bearer\s+(.+)$/i.exec(authorization ?? '');
    if (match?.[1]) {
      await this.jwtVerifier.assertActiveAuthUser(match[1], identity.id);
    }
    const user = await this.usersService.getOrCreateFromIdentity(identity);
    return { ...user, walletSandbox: user.role === UserRole.MECHANIC && sandboxRate() !== null };
  }

  @Post('onboarding')
  @ApiOperation({
    summary: 'Complete initial Customer or Mechanic onboarding and profile submission',
  })
  @ApiBody({ type: CompleteOnboardingDto })
  @ApiOkResponse({ type: AuthUserResponse })
  async completeOnboarding(
    @CurrentAuthUser() identity: AuthenticatedIdentity,
    @Body() dto: CompleteOnboardingDto,
  ): Promise<AuthUserResponse> {
    const user = await this.usersService.completeOnboarding(identity, dto);
    return { ...user, walletSandbox: user.role === UserRole.MECHANIC && sandboxRate() !== null };
  }

  @Patch('me/profile')
  @ApiOperation({ summary: 'Update the signed-in user contact and area details' })
  @ApiBody({ type: UpdateUserProfileDto })
  @ApiOkResponse({ type: AuthUserResponse })
  async updateProfile(
    @CurrentAuthUser() identity: AuthenticatedIdentity,
    @Body() dto: UpdateUserProfileDto,
  ): Promise<AuthUserResponse> {
    const user = await this.usersService.updateProfile(identity, dto);
    return { ...user, walletSandbox: user.role === UserRole.MECHANIC && sandboxRate() !== null };
  }

  @Delete('me')
  @ApiOperation({
    summary: 'Permanently delete the signed-in customer or mechanic account from both databases',
  })
  @ApiOkResponse({ schema: { example: { deleted: true, authRemoved: true } } })
  async deleteMe(
    @CurrentAuthUser() identity: AuthenticatedIdentity,
  ): Promise<{ deleted: true; authRemoved: boolean }> {
    await this.usersService.assertCanDeleteAccount(identity);
    const authDeletedExternally = await this.jwtVerifier.deleteAuthUser(identity.id);
    return this.usersService.deleteAccount(identity, { authDeletedExternally });
  }

  @Get('admin/check')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Confirm that the verified user has the admin role' })
  @ApiOkResponse({ schema: { example: { authorized: true } } })
  getAdminCheck(): { authorized: true } {
    return { authorized: true };
  }
}
