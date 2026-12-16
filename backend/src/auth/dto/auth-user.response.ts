import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { UserRole } from '../../users/user-role.enum';

export class AuthUserResponse {
  @ApiProperty()
  walletSandbox!: boolean;

  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiPropertyOptional({ format: 'email', nullable: true })
  email!: string | null;

  @ApiPropertyOptional({ nullable: true })
  phone!: string | null;

  @ApiPropertyOptional({ nullable: true })
  fullName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  cityArea!: string | null;

  @ApiProperty()
  onboardingCompleted!: boolean;

  @ApiProperty({ enum: UserRole, enumName: 'UserRole' })
  role!: UserRole;
}
