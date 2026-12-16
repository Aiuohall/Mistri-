import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class MechanicProfileResponse {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty()
  displayName!: string;

  @ApiPropertyOptional({ nullable: true })
  bio!: string | null;

  @ApiProperty({ type: [String] })
  serviceTypes!: string[];

  @ApiPropertyOptional({ nullable: true })
  workshopAddress?: string | null;

  @ApiPropertyOptional({ nullable: true })
  nationalId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  experienceYears?: number | null;

  @ApiProperty()
  isOnline!: boolean;

  @ApiPropertyOptional()
  verification?: string;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  locationUpdatedAt!: string | null;
}
