import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  ErrorCode,
  type Receivable,
  type receivablesQuerySchema,
} from '@point/shared';
import type { z } from 'zod';

import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { PeopleDirectory } from '../../people/index.js';
import { ReceivablePresenter } from './receivable.presenter.js';
import { ReceivablesRepository } from './receivables.repository.js';

// The three reads of P5.RCV.01 / 02 / 08 (spec "The receivable list is private…", "The receivable
// detail…", "An employee sees only their own…"). The access guard has already decided; nothing here
// widens it.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ReceivableQueries {
  constructor(
    private readonly repository: ReceivablesRepository,
    private readonly presenter: ReceivablePresenter,
    private readonly directory: PeopleDirectory,
  ) {}

  /** P5.RCV.01 — `issued_at` then `id` descending; `total` is always null. */
  async list(query: z.infer<typeof receivablesQuerySchema>): Promise<CursorPage<Receivable>> {
    const rows = await this.repository.findPage({
      statuses: query.status,
      ...(query.employee_id === undefined ? {} : { employee_id: query.employee_id }),
      ...(query.kind === undefined ? {} : { kind: query.kind }),
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.presenter.present(page),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }

  /** P5.RCV.02 — 404 `not_found` for an unknown id. */
  async detail(id: string): Promise<Receivable> {
    const row = UUID.test(id) ? await this.repository.findById(id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const [receivable] = await this.presenter.present([row]);
    if (receivable === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return receivable;
  }

  /** P5.RCV.08 — the caller's own receivables of every status; no employee means no items. */
  async mine(userId: string): Promise<{ items: Receivable[] }> {
    const employee = await this.directory.employeeOfUser(userId);
    if (employee === null) return { items: [] };
    return {
      items: await this.presenter.present(await this.repository.findOfEmployee(employee.id)),
    };
  }
}
