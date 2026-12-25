import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

const FIRST_RUN_MS = 60_000;
const INTERVAL_MS = 6 * 60 * 60 * 1000;
const BATCH_SIZE = 1000;
const MAX_BATCHES = 20;

/**
 * Only rows nobody needs again. Jobs, chats, reviews, wallet records, staff decisions, bans and
 * penalties are evidence and are never removed here. Sent job events are already removed by JobOutbox.
 */
const EXPIRED = {
  'staff page views': `DELETE FROM operations_audit WHERE id IN (SELECT id FROM operations_audit
    WHERE action LIKE 'read.%' AND created_at < now() - interval '91 days' LIMIT $1)`,
  'unused phone registrations': `DELETE FROM push_installations WHERE token IN (SELECT token
    FROM push_installations WHERE last_seen_at < now() - interval '90 days' LIMIT $1)`,
  'replaced profile changes': `DELETE FROM profile_change_requests WHERE id IN (SELECT id
    FROM profile_change_requests WHERE status = 'superseded'
    AND created_at < now() - interval '30 days' LIMIT $1)`,
};

@Injectable()
export class CleanupService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CleanupService.name);
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  onApplicationBootstrap() {
    this.schedule(FIRST_RUN_MS);
  }

  onApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.runOnce()
        .catch(() => this.logger.warn('Database cleanup failed and will be tried again later.'))
        .finally(() => this.schedule(INTERVAL_MS));
    }, delay);
  }

  /** Works in small batches so that no long lock can hold up a user's request. */
  async runOnce(): Promise<Record<string, number>> {
    const removed: Record<string, number> = {};
    for (const [name, statement] of Object.entries(EXPIRED)) {
      removed[name] = 0;
      for (let batch = 0; batch < MAX_BATCHES && !this.stopped; batch++) {
        const [, count] = await this.db.query<[unknown[], number]>(statement, [BATCH_SIZE]);
        removed[name] += count;
        if (count < BATCH_SIZE) break;
      }
    }
    if (Object.values(removed).some((count) => count > 0))
      this.logger.log('Database cleanup removed ' + JSON.stringify(removed));
    return removed;
  }
}
