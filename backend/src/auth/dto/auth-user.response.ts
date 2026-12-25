import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { UserRole } from '../../users/user-role.enum';
import type { DuePenalty, ProfileChange } from '../../users/users.service';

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

  @ApiPropertyOptional({
    nullable: true,
    description: 'Name or phone change that is waiting for staff or was turned down',
    example: { fullName: 'Rahim Uddin', phone: null, status: 'pending' },
  })
  profileChange?: ProfileChange | null;

  @ApiPropertyOptional({
    description: 'Unpaid penalties, with amounts in paisa',
    example: [{ id: '6f0c6a52-0000-4000-8000-000000000000', amount: 50000, reason: 'Bypass' }],
  })
  penalties?: DuePenalty[];
}
