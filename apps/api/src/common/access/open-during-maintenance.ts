import { SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '@point/shared';

// The one exception to the maintenance gate (API-AUTH-06 · P8-RULE-10 · add-backup-restore design D5): a
// route that carries `@OpenDuringMaintenance(code)` stays open while maintenance is on to a caller who holds
// `code` through a company-scope assignment. SessionGuard reads it and passes it to MaintenanceGate.
// Only the four backup routes carry it; a test lists every use.
export const OPEN_DURING_MAINTENANCE = 'point:open-during-maintenance';

export const OpenDuringMaintenance = (code: PermissionCode): MethodDecorator & ClassDecorator =>
  SetMetadata(OPEN_DURING_MAINTENANCE, code);
