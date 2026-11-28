import { HydratedDocument } from 'mongoose';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { BaseEntity } from './BaseEntity';

export type ReviewDocument = HydratedDocument<Review>;

@Schema({ timestamps: true })
export class Review extends BaseEntity {
  @Prop({ required: true })
  userId: string;

  @Prop({ required: true })
  vendorId: string;

  @Prop()
  productId: string;

  @Prop({ required: true, min: 1, max: 5 })
  rating: number;

  @Prop()
  comment: string;

  @Prop({
    type: [
      {
        vendorId: String,
        reason: String,
        createdAt: Date,
      },
    ],
    default: [],
  })
  reports: Array<{ vendorId: string; reason: string; createdAt: Date }>;
}

export const ReviewSchema = SchemaFactory.createForClass(Review);

ReviewSchema.pre('save', async function (next) {
  if (this.isNew && !this.serialNumber) {
    try {
      const counter = await this.collection.conn.db
        .collection('counters')
        .findOneAndUpdate(
          { name: 'reviews' },
          { $inc: { value: 1 } },
          { upsert: true, returnDocument: 'after' },
        );
      this.serialNumber = counter.value || 1;
    } catch (error) {
      console.error('Error auto-incrementing serialNumber:', error);
    }
  }
  next();
});
ReviewSchema.index({ userId: 1, isDeleted: 1, createdAt: -1 });
ReviewSchema.index({ vendorId: 1, isDeleted: 1, createdAt: -1 });
ReviewSchema.index({ productId: 1, isDeleted: 1, createdAt: -1 });
