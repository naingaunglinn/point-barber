import { Global, Module } from '@nestjs/common';

import { RegisteredUserAccounts } from './registered-user-accounts.js';
import { UserAccounts } from './user-accounts.js';

// The port `UserAccounts` for the whole application: one registry, filled by `auth` at start-up.
@Global()
@Module({
  providers: [
    RegisteredUserAccounts,
    { provide: UserAccounts, useExisting: RegisteredUserAccounts },
  ],
  exports: [RegisteredUserAccounts, UserAccounts],
})
export class IdentityModule {}
