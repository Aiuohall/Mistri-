import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateUserProfileDto {
  @ApiPropertyOptional({ example: 'Rahim Uddin' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(2, 120)
  fullName?: string;

  @ApiPropertyOptional({ example: '+8801712345678' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(8, 24)
  @Matches(/^[+\d][\d\s-]{7,23}$/, {
    message: 'Enter a valid phone number with digits.',
  })
  phone?: string;

  @ApiPropertyOptional({ example: 'Dhanmondi, Dhaka' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(2, 120)
  cityArea?: string;
}
