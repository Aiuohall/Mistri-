import { ConflictException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { EngagementService } from './engagement.service';

function createTransactionDb(query: jest.Mock): DataSource {
  return {
    transaction: jest.fn(async (work: (tx: { query: jest.Mock }) => Promise<unknown>) =>
      work({ query }),
    ),
  } as unknown as DataSource;
}

describe('EngagementService review triage', () => {
  it.each([1, 2, 3])(
    'flags a %i-star review by opening an operations alert case',
    async (rating) => {
      const query = jest.fn().mockResolvedValueOnce([{ rating }]).mockResolvedValueOnce([]);
      const service = new EngagementService(createTransactionDb(query));

      await expect(
        service.review('customer-1', 'job-1', { rating, comment: 'Delayed arrival' }),
      ).resolves.toEqual({ rating, triage: 'flagged' });

      expect(query).toHaveBeenCalledTimes(2);
      expect(query.mock.calls[1]?.[0]).toContain("VALUES ($1, 'review', $2, 'open')");
      expect(query.mock.calls[1]?.[1]).toEqual([
        'job-1',
        `Low rating alert (${rating}/5) — check for bad service or dispute`,
      ]);
    },
  );

  it.each([4, 5])(
    'auto-clears a %i-star review as dismissed without touching open cases',
    async (rating) => {
      const query = jest.fn().mockResolvedValueOnce([{ rating }]).mockResolvedValueOnce([]);
      const service = new EngagementService(createTransactionDb(query));

      await expect(
        service.review('customer-1', 'job-1', { rating, comment: 'Great work' }),
      ).resolves.toEqual({ rating, triage: 'auto_cleared' });

      expect(query).toHaveBeenCalledTimes(2);
      expect(query.mock.calls[1]?.[0]).toContain("SELECT $1, 'review', $2, 'dismissed'");
      expect(query.mock.calls[1]?.[1]).toEqual(['job-1', `Auto-cleared (${rating}/5 rating)`]);
    },
  );

  it('throws 404 when the customer does not own the service request', async () => {
    const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const service = new EngagementService(createTransactionDb(query));

    await expect(service.review('outsider', 'job-1', { rating: 2 })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('throws 409 when a review already exists or the job is not eligible', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ status: 'completed' }]);
    const service = new EngagementService(createTransactionDb(query));

    await expect(service.review('customer-1', 'job-1', { rating: 5 })).rejects.toThrow(
      ConflictException,
    );
  });
});
