import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { Types } from 'mongoose';
import { PaymentStatus } from '../schemas/Payment.schema';
import { PaymentsService } from './payments.service';

describe('PaymentsService Paystack webhook boundary', () => {
  const secret = 'test-paystack-webhook-secret';
  let service: PaymentsService;
  let paymentModel: { findOne: jest.Mock };
  let orderModel: { findOneAndUpdate: jest.Mock };
  let orderEvents: { publish: jest.Mock };
  let previousSecret: string | undefined;

  beforeEach(() => {
    previousSecret = process.env.PAYSTACK_SECRET_KEY;
    process.env.PAYSTACK_SECRET_KEY = secret;
    paymentModel = { findOne: jest.fn() };
    orderModel = { findOneAndUpdate: jest.fn() };
    orderEvents = { publish: jest.fn().mockResolvedValue(undefined) };

    service = new PaymentsService(
      paymentModel as any,
      orderModel as any,
      {} as any,
      orderEvents as any,
      { get: jest.fn((_key, defaultValue) => defaultValue) } as any,
    );
  });

  afterEach(() => {
    if (previousSecret === undefined) {
      delete process.env.PAYSTACK_SECRET_KEY;
    } else {
      process.env.PAYSTACK_SECRET_KEY = previousSecret;
    }
  });

  it('rejects invalid signatures before accessing payment data', async () => {
    await expect(
      service.handleWebhook(
        { event: 'charge.success', data: { reference: 'test-ref' } },
        'invalid-signature',
        Buffer.from('{}'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(paymentModel.findOne).not.toHaveBeenCalled();
  });

  it('rejects webhook requests when the signing secret is missing', async () => {
    delete process.env.PAYSTACK_SECRET_KEY;

    await expect(
      service.handleWebhook({}, 'signature', Buffer.from('{}')),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('applies a correctly signed refund event to payment and order records', async () => {
    const body = {
      event: 'refund.processed',
      data: { transaction_reference: 'test-ref' },
    };
    const rawBody = Buffer.from(JSON.stringify(body));
    const signature = createHmac('sha512', secret)
      .update(rawBody)
      .digest('hex');
    const payment = {
      status: PaymentStatus.PENDING,
      orderId: 'test-order',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const updatedOrder = {
      _id: new Types.ObjectId(),
      toObject: () => ({ status: 'refunded' }),
    };
    paymentModel.findOne.mockResolvedValue(payment);
    orderModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(updatedOrder),
    });

    await expect(
      service.handleWebhook(body, signature, rawBody),
    ).resolves.toEqual({ status: 'success' });

    expect(payment.status).toBe(PaymentStatus.REFUNDED);
    expect(payment.save).toHaveBeenCalled();
    expect(orderModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'test-order' },
      { paymentStatus: 'refunded' },
      { new: true },
    );
    expect(orderEvents.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'OrderRefundedEvent',
        orderId: updatedOrder._id.toString(),
      }),
    );
  });
});
