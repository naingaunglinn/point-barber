import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The INVITED `users` row of a new employee, written by `auth` (CG-ARCH-02: `auth` owns `users`).
// `auth` already imports `people`, so `people` cannot import `auth` (import-x/no-cycle): `auth`
// registers the two operations in its onModuleInit — the BranchUsage pattern — and PeopleModule checks
// at start-up that it did (add-ci-guards design D5, reading 1).

/** The row of an INVITED user: the id, the e-mail address (lower case) and the time of the write. */
export interface InvitedUserRow {
  readonly id: string;
  readonly email: string;
  readonly at: Date;
}

export interface InvitedUsersPort {
  /** Inserts the INVITED row inside the caller's `tx` (no audit row of its own). */
  readonly createInvited: (tx: Tx, row: InvitedUserRow) => Promise<void>;
  /** Whether a user has this e-mail address, ignoring case. */
  readonly emailExists: (tx: Tx, email: string) => Promise<boolean>;
}

@Injectable()
export class InvitedUsers {
  private port: InvitedUsersPort | undefined;

  /** Called once by `auth` at start-up. */
  register(port: InvitedUsersPort): void {
    if (this.port !== undefined) throw new Error('InvitedUsers: registered twice');
    this.port = port;
  }

  /** Start-up check (onApplicationBootstrap — after every module's onModuleInit). */
  assertComplete(): void {
    if (this.port === undefined) {
      throw new Error('InvitedUsers: nothing registered (the auth module is not loaded)');
    }
  }

  createInvited(tx: Tx, row: InvitedUserRow): Promise<void> {
    return this.current().createInvited(tx, row);
  }

  emailExists(tx: Tx, email: string): Promise<boolean> {
    return this.current().emailExists(tx, email);
  }

  private current(): InvitedUsersPort {
    if (this.port === undefined) throw new Error('InvitedUsers: nothing registered');
    return this.port;
  }
}
