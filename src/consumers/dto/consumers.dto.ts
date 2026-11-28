import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsMongoId, IsArray, IsOptional } from 'class-validator';

export class ConsumerResponseDto {
  @ApiProperty({ example: '67ab12cd34ef56gh78ij90kl' })
  id: string;

  @ApiProperty({ example: 'user123' })
  userId: string;

  @ApiProperty()
  favorites: string[];

  @ApiPropertyOptional({
    description: 'Saved delivery addresses for the consumer',
  })
  addresses?: any[];

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class ToggleFavoriteDto {
  @ApiProperty({
    example: '64f1c2a9b1234567890abcd1',
    description: 'ID of the restaurant to toggle as favorite',
  })
  @IsMongoId()
  restaurantId: string;
}

export class UpdateConsumerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  favorites?: string[];
}
