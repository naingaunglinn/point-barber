import { Module, type OnModuleInit } from '@nestjs/common';

import { RegisteredUserAccounts } from '../../common/identity/index.js';
import { InvitedUsers, PeopleModule } from '../people/index.js';
import { Jobs, PlatformModule, SocketSessions, StaffSessions } from '../platform/index.js';
import { AuthUserAccounts } from './accounts/auth-user-accounts.js';
import { AuthController } from './auth.controller.js';
import { HandoffController } from './handoff/handoff.controller.js';
import { HandoffService } from './handoff/handoff.service.js';
import { HandoffStore } from './handoff/handoff-store.js';
import { GoogleStateStore } from './google/google-state.js';
import { GoogleController } from './google/google.controller.js';
import { GoogleSignIn } from './google/google.service.js';
import { AUTH_CLEANUP, AUTH_CLEANUP_CRON, AuthCleanup } from './jobs/auth-cleanup.js';
import { MeController } from './me/me.controller.js';
import { MeService } from './me/me.service.js';
import { OtpService } from './otp/otp.service.js';
import { LoginRepository } from './repositories/login.repository.js';
import { SessionRepository } from './repositories/session.repository.js';
import { UserRepository } from './repositories/user.repository.js';
import { SessionGuard } from './session/session.guard.js';
import { SESSION_COOKIE, readCookie } from './session/session-cookie.js';
import { resolveSocketSession } from './session/socket-sessions.js';
import { SessionService, sessionState } from './session/session.service.js';
import { SignInService } from './sign-in/sign-in.service.js';

// Bounded context `auth` (ADR-001 · docs/engineering/module-map.md): sign-in, sessions, devices and
// one-time codes. It reads the employee of a user through PeopleDirectory and writes its audit rows
// through the platform audit writer.
@Module({
  imports: [PeopleModule, PlatformModule],
  controllers: [AuthController, GoogleController, HandoffController, MeController],
  providers: [
    SessionRepository,
    LoginRepository,
    UserRepository,
    AuthUserAccounts,
    SessionService,
    SessionGuard,
    SignInService,
    OtpService,
    MeService,
    GoogleStateStore,
    HandoffStore,
    HandoffService,
    GoogleSignIn,
    AuthCleanup,
  ],
  exports: [SessionService, SessionGuard, MeService],
})
export class AuthModule implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly cleanup: AuthCleanup,
    private readonly staffSessions: StaffSessions,
    private readonly socketSessions: SocketSessions,
    private readonly sessions: SessionService,
    private readonly users: UserRepository,
    private readonly invited: InvitedUsers,
    private readonly accounts: AuthUserAccounts,
    private readonly identity: RegisteredUserAccounts,
  ) {}

  onModuleInit(): void {
    // The INVITED users row of a new employee: people calls it without importing auth (design D5).
    this.invited.register({
      createInvited: (tx, row) => this.users.createInvited(tx, row),
      emailExists: (tx, email) => this.users.emailExists(tx, email),
    });
    // The port `UserAccounts` of the employee flows (add-employee-management design D1).
    this.identity.use(this.accounts);
    this.jobs.register(AUTH_CLEANUP, async () => {
      await this.cleanup.run();
    });
    this.jobs.schedule(AUTH_CLEANUP, AUTH_CLEANUP_CRON);
    // API-LIM-01: a request with a valid staff session is not IP-limited on the public paths.
    this.staffSessions.use(async (cookieHeader) => {
      const token = readCookie(cookieHeader, SESSION_COOKIE);
      return (
        token !== undefined && sessionState(await this.sessions.resolve(token)).kind === 'valid'
      );
    });
    // The realtime handshake (API-RT-01): the same cookie reader and the same P1-RULE-04 steps.
    this.socketSessions.use((cookieHeader) =>
      resolveSocketSession((token) => this.sessions.resolve(token), cookieHeader),
    );
  }
}
