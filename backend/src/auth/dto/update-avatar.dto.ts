import { ApiProperty } from '@nestjs/swagger';
import { IsBase64, IsString, MaxLength } from 'class-validator';

export class UpdateAvatarDto {
  @ApiProperty({ description: 'Base64-encoded JPEG of up to 64 KB, without a data: prefix' })
  @IsString()
  @MaxLength(87_384)
  @IsBase64()
  image!: string;
}
