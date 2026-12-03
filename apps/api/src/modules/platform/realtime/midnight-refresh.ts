import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { mmtDate, nextBusinessDate, todayMmt } from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { RealtimePublisher } from './publisher.js';

// The rooms of every open socket, computed again at 00:00 Myanmar time (API-RT-01 · P1-RULE-05 · D-PLT-15 ·
// RT-10 · add-realtime-gateway design D7a). A branch assignment counts by its own dates, so the read scope can
// change with no call and no `session.updated`. One timer in this one process, armed from the injected clock
// after every run, so a late run never skips a day. It sends no event and writes nothing: what it recomputes is
// socket state of this process (design D7a, "Reading against ADR-002"), not a pg-boss job.

/** The first instant of the next Myanmar calendar date (17:30 UTC of the day before) — read through the zone name. */
export function nextMidnightMmt(now: Date): Date {
  return new Date(mmtDate(nextBusinessDate(todayMmt(now))).getTime());
}

@Injectable()
export class MidnightRoomRefresher implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly publisher: RealtimePublisher,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  onApplicationBootstrap(): void {
    this.start();
  }

  onModuleDestroy(): void {
    this.stop();
  }

  start(): void {
    this.stop();
    const now = this.clock.now();
    this.timer = setTimeout(
      () => {
        void this.run();
      },
      nextMidnightMmt(now).getTime() - now.getTime(),
    );
    // The timer must never keep the process alive.
    this.timer.unref();
  }

  stop(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** One run: every user with an open socket, one after the other (a failing user does not stop the rest). */
  async run(): Promise<void> {
    try {
      let users = 0;
      let sockets = 0;
      let joined = 0;
      let left = 0;
      for (const user of this.publisher.connectedUsers()) {
        const result = await this.publisher.refreshUser(user.user_id);
        users += 1;
        sockets += result.sockets;
        joined += result.joined;
        left += result.left;
      }
      this.log.info({ users, sockets, joined, left }, 'rt.midnight_refresh');
    } catch (error) {
      this.log.error(
        { err: error instanceof Error ? error.name : 'unknown' },
        'rt.midnight_refresh failed',
      );
    } finally {
      this.start();
    }
  }
}
