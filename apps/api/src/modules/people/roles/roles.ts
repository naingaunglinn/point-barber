import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type RoleCreateBody,
  type RoleDto,
  type RolePermissionsBody,
  type RoleTextMembers,
  type RoleUpdateBody,
  normalizeRoleMembers,
  permissionUnknownError,
  roleZawgyiFields,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isRoleNameTaken } from '../../../common/database/errors.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { Audit } from '../../platform/index.js';
import { CurrentCompany } from '../company/current-company.js';
import { RoleDirectoryRepository } from '../repositories/role-directory.repository.js';
import {
  type PermissionLookup,
  type RoleLocked,
  RoleWriteRepository,
} from '../repositories/role-write.repository.js';
import { CompanyAdmin } from './company-admin.js';
import { type Caller, NoEscalation } from './no-escalation.js';
import { RoleEvents } from './role-events.js';
import { roleOf } from './role-directory.js';

// The role writes of add-role-permission-matrix (P1.RL.02 / 04 / 05 · design D5). One
// TransactionRunner.run (READ COMMITTED) per write; every check runs after the locks; a 400 / 403 / 409
// raised inside run() rolls back, so nothing remains. Each committed write leaves one audit row with
// `branch_id` NULL — a role is company master (P1-RULE-10). Archive comes with the last-admin function.

export const ROLE_CREATE = 'role.create';
export const ROLE_UPDATE = 'role.update';
export const ROLE_PERMISSIONS_SET = 'role.permissions_set';
export const ROLE_ARCHIVE = 'role.archive';

const ENTITY = 'roles';
/** The text members, in the order of OpenAPI `RoleCreate`. */
const TEXT_MEMBERS = ['name_mm', 'name_en', 'description_mm', 'description_en'] as const;

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const forbidden = () => new ProblemException(ErrorCode.FORBIDDEN, 403);
/** An archived role is history (RM6): 409 `invalid_transition`, `context.status = 0`. */
const archivedRole = () =>
  new ProblemException(ErrorCode.INVALID_TRANSITION, 409, { context: { status: 0 } });
const nameTaken = () =>
  new ProblemException(ErrorCode.ALREADY_EXISTS, 409, { context: { field: 'name_mm' } });

function assertNoZawgyi(members: RoleTextMembers): void {
  const errors = roleZawgyiFields(members);
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}

const sorted = (values: readonly string[]): string[] =>
  [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

@Injectable()
export class Roles {
  constructor(
    private readonly write: RoleWriteRepository,
    private readonly directory: RoleDirectoryRepository,
    private readonly runner: TransactionRunner,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly company: CurrentCompany,
    private readonly admin: CompanyAdmin,
    private readonly roleEvents: RoleEvents,
  ) {}

  /** P1.RL.02 — a new ACTIVE role with its permission set, in one transaction (design D5 step 1). */
  async create(body: RoleCreateBody): Promise<RoleDto> {
    const members = normalizeRoleMembers(body);
    assertNoZawgyi(members);
    try {
      return await this.runner.run(async (tx) => {
        const now = this.clock.now();
        const permissions = await this.existingCodes(tx, body.permission_codes);
        if (!NoEscalation.canPutInRole(await this.caller(tx), body.permission_codes)) {
          throw forbidden();
        }
        const id = uuidV7(now.getTime());
        await this.write.insertRole(tx, {
          id,
          company_id: await this.company.id(tx),
          name_mm: body.name_mm,
          name_en: members.name_en ?? null,
          description_mm: members.description_mm ?? null,
          description_en: members.description_en ?? null,
          at: now,
        });
        await this.write.insertLinks(
          tx,
          id,
          permissions.map((permission) => ({
            id: uuidV7(now.getTime()),
            permission_id: permission.id,
          })),
          now,
        );
        await this.audit.emit({
          action: ROLE_CREATE,
          entity_type: ENTITY,
          entity_id: id,
          before: null,
          after: {
            name_mm: body.name_mm,
            name_en: members.name_en ?? null,
            description_mm: members.description_mm ?? null,
            description_en: members.description_en ?? null,
            permission_codes: sorted(body.permission_codes),
          },
        });
        return roleOf(await this.stored(tx, id));
      });
    } catch (error) {
      // The unique index decides two creates of one name at once (RM5).
      if (isRoleNameTaken(error)) throw nameTaken();
      throw error;
    }
  }

  /** P1.RL.04 — only the members sent; an unchanged repeat writes nothing (design D5 step 2). */
  async update(id: string, body: RoleUpdateBody): Promise<RoleDto> {
    try {
      return await this.runner.run(async (tx) => {
        const stored = await this.lock(tx, id);
        if (stored.archived_at !== null) throw archivedRole();
        const members = normalizeRoleMembers(body);
        assertNoZawgyi(members);
        const changed = TEXT_MEMBERS.filter(
          (member) => members[member] !== undefined && members[member] !== stored[member],
        );
        if (changed.length === 0) {
          this.audit.skip();
          return roleOf(await this.stored(tx, id));
        }
        await this.write.updateMembers(tx, id, members, this.clock.now());
        await this.audit.emit({
          action: ROLE_UPDATE,
          entity_type: ENTITY,
          entity_id: id,
          before: Object.fromEntries(changed.map((member) => [member, stored[member]])),
          after: Object.fromEntries(changed.map((member) => [member, members[member]])),
        });
        return roleOf(await this.stored(tx, id));
      });
    } catch (error) {
      if (isRoleNameTaken(error)) throw nameTaken();
      throw error;
    }
  }

  /**
   * P1.RL.05 — the whole set replaced (design D5 step 3). The `coadmin` lock comes first, as the last-admin
   * check of the later part needs it; then the role row. The same set in another order writes nothing.
   */
  setPermissions(id: string, body: RolePermissionsBody): Promise<RoleDto> {
    return this.runner.run(async (tx) => {
      await this.admin.lock(tx, await this.company.id(tx));
      const stored = await this.lock(tx, id);
      if (stored.archived_at !== null) throw archivedRole();
      const wanted = await this.existingCodes(tx, body.permission_codes);
      const links = await this.write.linksOf(tx, id);
      const held = new Set(links.map((link) => link.code));
      const asked = new Set(wanted.map((permission) => permission.code));
      const added = wanted.filter((permission) => !held.has(permission.code));
      const removed = links.filter((link) => !asked.has(link.code));
      if (added.length === 0 && removed.length === 0) {
        this.audit.skip();
        return roleOf(await this.stored(tx, id));
      }
      // Removing a code is not a grant: only the added codes are checked (reading 1).
      const addedCodes = added.map((permission) => permission.code);
      if (!NoEscalation.canPutInRole(await this.caller(tx), addedCodes)) throw forbidden();
      // The state after the change decides (RM1 = A): an Admin copy does not trigger it while another admin remains.
      if (
        removed.length > 0 &&
        (await this.admin.wouldLeaveNone(tx, {
          kind: 'permissions',
          roleId: id,
          codes: wanted.map((permission) => permission.code),
        }))
      ) {
        throw new ProblemException(ErrorCode.LAST_ADMIN, 409);
      }
      const now = this.clock.now();
      await this.write.removeLinks(
        tx,
        removed.map((link) => link.id),
      );
      await this.write.insertLinks(
        tx,
        id,
        added.map((permission) => ({ id: uuidV7(now.getTime()), permission_id: permission.id })),
        now,
      );
      await this.write.touch(tx, id, now);
      await this.audit.emit({
        action: ROLE_PERMISSIONS_SET,
        entity_type: ENTITY,
        entity_id: id,
        after: { added: sorted(addedCodes), removed: sorted(removed.map((link) => link.code)) },
      });
      this.roleEvents.roleChanged(await this.write.holderUserIds(tx, id));
      return roleOf(await this.stored(tx, id));
    });
  }

  /**
   * P1.RL.06 — design D5 step 4: `coadmin` → the role row → already archived (return it) → the last-admin check →
   * the unrevoked assignments counted after the lock (409 `role_in_use` with their number) → `status = 0`. The last-admin
   * check comes first (reading 5): the only admin's role is `last_admin`, not `role_in_use`.
   */
  archive(id: string): Promise<RoleDto> {
    return this.runner.run(async (tx) => {
      await this.admin.lock(tx, await this.company.id(tx));
      const stored = await this.lock(tx, id);
      if (stored.archived_at !== null) {
        this.audit.skip();
        return roleOf(await this.stored(tx, id));
      }
      if (await this.admin.wouldLeaveNone(tx, { kind: 'archive', roleId: id })) {
        throw new ProblemException(ErrorCode.LAST_ADMIN, 409);
      }
      const active = await this.write.activeAssignments(tx, id);
      if (active > 0) {
        throw new ProblemException(ErrorCode.ROLE_IN_USE, 409, {
          context: { active_assignments: active },
        });
      }
      await this.write.archive(tx, id, this.clock.now());
      await this.audit.emit({
        action: ROLE_ARCHIVE,
        entity_type: ENTITY,
        entity_id: id,
        after: { status: 0 },
      });
      return roleOf(await this.stored(tx, id));
    });
  }

  /**
   * Every code must be a non-archived row of `permissions` (D-ROLE-08): otherwise 400 `validation`
   * with one `permission_unknown` item carrying every offending code (RM4).
   */
  private async existingCodes(tx: Tx, codes: readonly string[]): Promise<PermissionLookup[]> {
    const rows = await this.write.permissionsByCode(tx, codes);
    const live = new Map(
      rows.filter((row) => row.archived_at === null).map((row) => [row.code, row]),
    );
    const unknown = codes.filter((code) => !live.has(code));
    if (unknown.length > 0) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [permissionUnknownError(unknown)],
      });
    }
    return codes.flatMap((code) => {
      const row = live.get(code);
      return row === undefined ? [] : [row];
    });
  }

  /** The caller's grants and whether they are a company admin, read once per write (design D3). */
  private async caller(tx: Tx): Promise<Caller> {
    const context = RequestContext.current();
    const grants = context?.grants;
    if (grants === undefined) throw new Error('Roles: the access guard set no grants');
    const isCompanyAdmin =
      context?.employee_id === undefined
        ? false
        : await this.admin.isCompanyAdmin(context.employee_id, tx);
    return { isCompanyAdmin, grants };
  }

  /** The role row locked first (design D5); 404 for an id that is no role. */
  private async lock(tx: Tx, id: string): Promise<RoleLocked> {
    const row = isUuid(id) ? await this.write.lockById(tx, id) : null;
    if (row === null) throw notFound();
    return row;
  }

  private async stored(tx: Tx, id: string) {
    const row = await this.directory.detail(id, tx);
    if (row === null) throw new Error(`role ${id} vanished inside its own transaction`);
    return row;
  }
}
