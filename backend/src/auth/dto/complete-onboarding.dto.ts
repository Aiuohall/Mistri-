import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { UserRole } from '../../users/user-role.enum';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const trimAndDeduplicateStrings = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.map((item) => (typeof item === 'string' ? item.trim() : item)).filter(Boolean),
        ),
      ]
    : value;

export class CompleteOnboardingDto {
  @ApiProperty({ enum: [UserRole.CUSTOMER, UserRole.MECHANIC], example: UserRole.CUSTOMER })
  @IsIn([UserRole.CUSTOMER, UserRole.MECHANIC])
  role!: UserRole.CUSTOMER | UserRole.MECHANIC;

  @ApiProperty({ example: 'Rahim Uddin' })
  @Transform(trimString)
  @IsString()
  @Length(2, 120)
  fullName!: string;

  @ApiProperty({ example: '+8801712345678' })
  @Transform(trimString)
  @IsString()
  @Length(8, 24)
  @Matches(/^[+\d][\d\s-]{7,23}$/, {
    message: 'Enter a valid phone number with digits.',
  })
  phone!: string;

  @ApiProperty({ example: 'Dhanmondi, Dhaka' })
  @Transform(trimString)
  @IsString()
  @Length(2, 120)
  cityArea!: string;

  /** Optional because app versions before the terms screen do not send it. */
  @ApiPropertyOptional({ example: '2026-12-26' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  acceptedTermsVersion?: string;

  @ApiPropertyOptional({ example: 'Rahim Auto Care' })
  @ValidateIf((o: CompleteOnboardingDto) => o.role === UserRole.MECHANIC)
  @Transform(trimString)
  @IsString()
  @Length(2, 100)
  displayName?: string;

  @ApiPropertyOptional({ example: 'House 12, Road 4, Mohammadpur, Dhaka' })
  @ValidateIf((o: CompleteOnboardingDto) => o.role === UserRole.MECHANIC)
  @Transform(trimString)
  @IsString()
  @Length(4, 240)
  workshopAddress?: string;

  @ApiPropertyOptional({ example: '1995261234567' })
  @ValidateIf((o: CompleteOnboardingDto) => o.role === UserRole.MECHANIC)
  @Transform(trimString)
  @IsString()
  @Length(5, 60)
  nationalId?: string;

  @ApiPropertyOptional({ example: 5 })
  @ValidateIf((o: CompleteOnboardingDto) => o.role === UserRole.MECHANIC)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(60)
  experienceYears?: number;

  @ApiPropertyOptional({ example: ['car', 'motorcycle', 'battery'] })
  @ValidateIf((o: CompleteOnboardingDto) => o.role === UserRole.MECHANIC)
  @Transform(trimAndDeduplicateStrings)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 50, { each: true })
  serviceTypes?: string[];

  @ApiPropertyOptional({ example: '24/7 roadside car & bike repair specialist.' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(0, 500)
  bio?: string;
}
