import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type RoleDto,
  RoleStatus,
  toMmtIso,
  toMmtIsoMillis,
  toRole,
} from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import {
  type RoleRow,
  RoleDirectoryRepository,
} from '../repositories/role-directory.repository.js';

/** The one mapper of a role row to `Role` (API-DATA-10 · design D7). */
export function roleOf(row: RoleRow): RoleDto {
  return toRole({
    id: row.id,
    name_mm: row.name_mm,
    name_en: row.name_en,
    description_mm: row.description_mm,
    description_en: row.description_en,
    status: row.status === RoleStatus.ACTIVE ? RoleStatus.ACTIVE : RoleStatus.INACTIVE,
    permission_codes: [...row.permission_codes],
    active_assignments: row.active_assignments,
    archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
    // With its milliseconds: the last write wins and the answer carries the value (reading 11).
    updated_at: toMmtIsoMillis(row.updated_at),
  });
}

// The role reads of add-role-permission-matrix (P1.RL.01 / 03 · design D7). Access is declared on the
// controller; the data is the same for every caller that passes it.
@Injectable()
export class RoleDirectory {
  constructor(private readonly repository: RoleDirectoryRepository) {}

  /** P1.RL.01 — `{ items }` by `created_at, id`; archived roles only with `includeArchived`. */
  async list(includeArchived: boolean): Promise<{ items: RoleDto[] }> {
    return { items: (await this.repository.list(includeArchived)).map(roleOf) };
  }

  /** P1.RL.03 — an active or an archived role; 404 for an id that is no role. */
  async detail(id: string): Promise<RoleDto> {
    const row = isUuid(id) ? await this.repository.detail(id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return roleOf(row);
  }
}
