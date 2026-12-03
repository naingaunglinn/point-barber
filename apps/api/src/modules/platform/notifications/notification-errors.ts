// What `Notifications.emit` throws (add-notifications-inbox design D5 · CG-ERR-01). Programming errors of
// the emitting change, not problems of a request: the caller logs them and its business action stays.

export class NotificationsInTransaction extends Error {
  constructor() {
    super('Notifications.emit must be called after the business transaction has committed');
    this.name = 'NotificationsInTransaction';
  }
}

export class UnknownNotificationType extends Error {
  constructor(readonly code: string) {
    super(`unknown notification type ${code}`);
    this.name = 'UnknownNotificationType';
  }
}

export class InvalidEmit extends Error {
  constructor(
    readonly code: string,
    readonly member: string,
    reason: string,
  ) {
    super(`emit ${code}: ${member} ${reason}`);
    this.name = 'InvalidEmit';
  }
}
