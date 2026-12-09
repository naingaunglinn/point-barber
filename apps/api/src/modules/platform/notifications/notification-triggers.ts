import { Injectable } from '@nestjs/common';
import { JOB_CATALOGUE, isJobName } from '@point/shared';
import { z } from 'zod';

import { DomainEvents } from '../../../common/events/domain-events.js';
import { type DeadLetterInfo, Jobs } from '../jobs/jobs.service.js';
import { Notifications } from './notifications.js';

// The two notifications the platform raises itself (add-notifications-inbox design D9 · D10): `job.failed` when a
// job fails its last attempt (ADR-002 · D-NTF-03) and `login.new_device` for every new login session (D-AUTH-05).
// Both emit after the cause has committed and in a transaction of their own, so a throwing emit never touches the
// job's own error or the sign-in; the caller logs it (`Jobs.onDeadLetter`, `DomainEvents` background task).

export const JOB_FAILED = 'job.failed';
export const LOGIN_NEW_DEVICE = 'login.new_device';
const SESSION_CREATED = 'auth.session_created';

const sessionCreatedSchema = z.object({
  user_id: z.uuid(),
  session_id: z.uuid(),
  device_label: z.string().nullable(),
  at: z.string().min(1),
});

@Injectable()
export class NotificationTriggers {
  constructor(
    private readonly jobs: Jobs,
    private readonly events: DomainEvents,
    private readonly notifications: Notifications,
  ) {}

  register(): void {
    this.jobs.onDeadLetter((info) => this.jobFailed(info));
    this.events.on(SESSION_CREATED, (event) => this.newDevice(event.payload));
  }

  /** The admins hold `settings.update` (rule 1); one row per job id, so a repeat adds none. */
  async jobFailed(info: DeadLetterInfo): Promise<void> {
    // The ADR-002 rows marked "–" (e-mail, imports, exports, …) raise nothing.
    if (!isJobName(info.queue) || !JOB_CATALOGUE[info.queue].dead_letter) return;
    await this.notifications.emit(JOB_FAILED, {
      payload: { job_name: info.queue, job_id: info.job_id, attempts: info.retry_limit + 1 },
      occurrence: `job:${info.job_id}`,
    });
  }

  /** The signed-in user hears of the session, once per session id (the shell hand-off may deliver it twice). */
  async newDevice(raw: unknown): Promise<void> {
    const event = sessionCreatedSchema.parse(raw);
    await this.notifications.emit(LOGIN_NEW_DEVICE, {
      recipients: [event.user_id],
      entity_type: 'user_sessions',
      entity_id: event.session_id,
      payload: { device_label: event.device_label, at: event.at },
      occurrence: `session:${event.session_id}`,
      actor_user_id: event.user_id,
    });
  }
}
