import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export const CANCEL_REASONS = [
  'mechanic_asked',
  'taking_too_long',
  'price_too_high',
  'no_longer_needed',
  'other',
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

export class CancelServiceRequestDto {
  /** Optional because app versions before this field existed do not send it. */
  @ApiPropertyOptional({ enum: CANCEL_REASONS })
  @IsOptional()
  @IsIn(CANCEL_REASONS)
  reason?: CancelReason;
}
