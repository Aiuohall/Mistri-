import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Patch,
  Post,
  Put,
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
import { UpdateAvatarDto } from './dto/update-avatar.dto';
import { UpdateUserProfileDto } from './dto/update-user-profile.dto';
import type { User } from '../users/user.entity';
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
    return this.toResponse(user);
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
    return this.toResponse(user);
  }

  @Patch('me/profile')
  @ApiOperation({
    summary: 'Update the area now and send name or phone changes for staff approval',
  })
  @ApiBody({ type: UpdateUserProfileDto })
  @ApiOkResponse({ type: AuthUserResponse })
  async updateProfile(
    @CurrentAuthUser() identity: AuthenticatedIdentity,
    @Body() dto: UpdateUserProfileDto,
  ): Promise<AuthUserResponse> {
    const user = await this.usersService.updateProfile(identity, dto);
    return this.toResponse(user);
  }

  @Get('me/avatar')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Return the signed-in user profile picture as a data URI' })
  async getAvatar(
    @CurrentAuthUser() identity: AuthenticatedIdentity,
  ): Promise<{ image: string | null }> {
    await this.usersService.assertAccountActive(identity.id);
    return { image: await this.usersService.getAvatar(identity.id) };
  }

  @Put('me/avatar')
  @ApiOperation({ summary: 'Add or replace the signed-in user profile picture' })
  @ApiBody({ type: UpdateAvatarDto })
  async setAvatar(
    @CurrentAuthUser() identity: AuthenticatedIdentity,
    @Body() dto: UpdateAvatarDto,
  ): Promise<{ image: string }> {
    return { image: await this.usersService.setAvatar(identity, dto.image) };
  }

  @Delete('me/avatar')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove the signed-in user profile picture' })
  async removeAvatar(@CurrentAuthUser() identity: AuthenticatedIdentity): Promise<void> {
    await this.usersService.removeAvatar(identity.id);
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

  private async toResponse(user: User): Promise<AuthUserResponse> {
    return {
      ...user,
      walletSandbox: user.role === UserRole.MECHANIC && sandboxRate() !== null,
      profileChange: await this.usersService.latestProfileChange(user.id),
      penalties: await this.usersService.duePenalties(user.id),
    };
  }
}
