import 'reflect-metadata';
import { ValidationPipe, type Type } from '@nestjs/common';
import { ServiceRequestsController } from '../service-requests.controller';
import { CancelServiceRequestDto } from './cancel-service-request.dto';

describe('cancelling a request', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  // The class the running API validates against; a type-only import would lose it.
  const [, , metatype] = Reflect.getMetadata(
    'design:paramtypes',
    ServiceRequestsController.prototype,
    'cancel',
  ) as Type[];
  const validate = (body: unknown) => pipe.transform(body, { type: 'body', metatype });

  it('validates the reason and still accepts app versions that send none', async () => {
    expect(metatype).toBe(CancelServiceRequestDto);
    await expect(validate({ reason: 'mechanic_asked' })).resolves.toEqual({
      reason: 'mechanic_asked',
    });
    await expect(validate({})).resolves.toEqual({});
    await expect(validate(undefined)).resolves.toEqual({});
    await expect(validate({ reason: 'free text' })).rejects.toThrow();
    await expect(validate({ status: 'paid' })).rejects.toThrow();
  });
});
