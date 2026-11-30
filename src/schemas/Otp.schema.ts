import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type OtpDocument = HydratedDocument<Otp>;

@Schema({ timestamps: true })
export class Otp {
  @Prop({ required: true, index: true })
  phone: string;

  @Prop({ required: true })
  code: string;

  @Prop({
    required: true,
    index: true,
    expires: 0, // expire at the exact time stored in expiresAt
  })
  expiresAt: Date;

  @Prop({ default: false })
  consumed: boolean;

  @Prop({ default: false })
  isResend: boolean;
}

export const OtpSchema = SchemaFactory.createForClass(Otp);

// alternatively, you can also set index manually:
// OtpSchema.index({ createdAt: 1 }, { expireAfterSeconds: 600 });
