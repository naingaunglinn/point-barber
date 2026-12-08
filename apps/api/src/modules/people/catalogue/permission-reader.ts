import { Injectable } from '@nestjs/common';
import { PERMISSIONS, type PermissionDto, toPermission } from '@point/shared';

import { RoleDirectoryRepository } from '../repositories/role-directory.repository.js';

// P1.PERM.01 (design D7): the non-archived rows of `permissions`, with `kind` and `level` joined in
// memory from `permissions.json` by code. `PermissionCatalogue` keeps the sync.
@Injectable()
export class PermissionReader {
  constructor(private readonly repository: RoleDirectoryRepository) {}

  async list(): Promise<{ items: PermissionDto[] }> {
    const definitions = new Map<string, (typeof PERMISSIONS)[number]>(
      PERMISSIONS.map((entry) => [entry.code, entry]),
    );
    const items: PermissionDto[] = [];
    for (const row of await this.repository.permissions()) {
      const definition = definitions.get(row.code);
      // A code in the table and missing from the file (a stale archive race) is omitted.
      if (definition === undefined) continue;
      items.push(
        toPermission({
          code: row.code,
          module: row.module,
          action: row.action,
          kind: definition.kind,
          level: definition.level,
          description: row.description,
        }),
      );
    }
    return { items };
  }
}
