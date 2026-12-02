// The paths of an access declaration (design D11): where AccessGuard finds the target branch, and
// what an `orSelf` path compares with the caller. Pure functions over the parts of the request.

/** The parts of the request a path may read. The guard runs before the pipes: the body is raw. */
export interface RequestParts {
  readonly body: unknown;
  readonly query: unknown;
  readonly params: unknown;
}

export type PathSource = 'body' | 'query' | 'params';

export type BranchPath =
  /** `body.branch_id`, `query.branch_id?`, `params.branch_id`. */
  | {
      readonly kind: 'field';
      readonly source: PathSource;
      readonly field: string;
      readonly optional: boolean;
    }
  /**
   * `body.items[].branch_id` — every element of the list; `body.branch_ids[]` — a list of ids, the
   * elements themselves (`field` is then empty; add-employee-management design D2).
   */
  | {
      readonly kind: 'list';
      readonly source: PathSource;
      readonly list: string;
      readonly field: string;
      readonly optional: boolean;
    }
  /**
   * `body.from_branch_id|body.to_branch_id` — several named members, each one branch id; a write needs every
   * one covered (add-service-prices design D2: the copy names two branches).
   */
  | {
      readonly kind: 'fields';
      readonly members: readonly { readonly source: PathSource; readonly field: string }[];
      readonly optional: boolean;
    }
  /**
   * `params.id→entity.branch_id` — the branches of the entity the route's loader returns; or
   * `body.sale_id→entity.branch_id` — the same, the entity's id read from the body (add-refunds D2).
   */
  | {
      readonly kind: 'entity';
      readonly source: 'params' | 'body';
      readonly param: string;
      readonly field: string;
      readonly optional: boolean;
    };

const SOURCES: readonly string[] = ['body', 'query', 'params'];
const NAME = '[A-Za-z_][A-Za-z0-9_]*';
const FIELD = new RegExp(`^(${SOURCES.join('|')})\\.(${NAME})$`);
const LIST = new RegExp(`^(${SOURCES.join('|')})\\.(${NAME})\\[\\](?:\\.(${NAME}))?$`);
const FIELDS = new RegExp(
  `^(?:${SOURCES.join('|')})\\.${NAME}(?:\\|(?:${SOURCES.join('|')})\\.${NAME})+$`,
);
const ENTITY = new RegExp(`^(params|body)\\.(${NAME})(?:→|->)entity\\.(${NAME})$`);

/** Parses a branch path; throws on a malformed one, which is a programming error of the route. */
export function parseBranchPath(path: string): BranchPath {
  const optional = path.endsWith('?');
  const body = optional ? path.slice(0, -1) : path;
  const field = FIELD.exec(body);
  if (field !== null) {
    return { kind: 'field', source: field[1] as PathSource, field: field[2] ?? '', optional };
  }
  if (FIELDS.test(body)) {
    const members = body.split('|').map((part) => {
      const [source = '', name = ''] = part.split('.');
      return { source: source as PathSource, field: name };
    });
    return { kind: 'fields', members, optional };
  }
  const list = LIST.exec(body);
  if (list !== null) {
    return {
      kind: 'list',
      source: list[1] as PathSource,
      list: list[2] ?? '',
      field: list[3] ?? '',
      optional,
    };
  }
  const entity = ENTITY.exec(body);
  if (entity !== null) {
    return {
      kind: 'entity',
      source: entity[1] as 'params' | 'body',
      param: entity[2] ?? '',
      field: entity[3] ?? '',
      optional,
    };
  }
  throw new Error(`malformed access path ${path}`);
}

const member = (value: unknown, key: string): unknown =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;

/** A request member that is absent, null or the empty text. */
export const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || value === '';

/**
 * The branch ids a request path names: `empty` when an optional path has no value; otherwise the
 * ids, where a value that is missing or not a string is left out and makes the list incomplete — an
 * incomplete list covers nothing, so only company scope passes it on to the validation pipe.
 */
export function branchIdsAt(
  path: Exclude<BranchPath, { kind: 'entity' }>,
  parts: RequestParts,
): { readonly empty: true } | { readonly empty: false; readonly ids: readonly string[] } {
  if (path.kind === 'fields') {
    const values = path.members.map((entry) => member(parts[entry.source], entry.field));
    if (path.optional && values.every(isBlank)) return { empty: true };
    return {
      empty: false,
      ids: values.every((value): value is string => typeof value === 'string' && value !== '')
        ? values
        : [],
    };
  }
  const root = parts[path.source];
  if (path.kind === 'field') {
    const value = member(root, path.field);
    if (isBlank(value)) return path.optional ? { empty: true } : { empty: false, ids: [] };
    return { empty: false, ids: typeof value === 'string' ? [value] : [] };
  }
  const list = member(root, path.list);
  if (isBlank(list) && path.optional) return { empty: true };
  if (!Array.isArray(list)) return { empty: false, ids: [] };
  const values = list.map((item) => (path.field === '' ? item : member(item, path.field)));
  if (!values.every((value): value is string => typeof value === 'string' && value !== '')) {
    return { empty: false, ids: [] };
  }
  return { empty: false, ids: values };
}

/** The value an `orSelf` path names in the request, or undefined when it is not a request path. */
export function requestValueAt(
  path: string,
  parts: RequestParts,
): { found: boolean; value?: unknown } {
  const field = FIELD.exec(path);
  if (field === null) return { found: false };
  return { found: true, value: member(parts[field[1] as PathSource], field[2] ?? '') };
}

/** `entity.<field>` or `employee.<field>` — read from the loaded target. */
export function targetFieldAt(path: string): string | undefined {
  const match = new RegExp(`^(?:entity|employee)\\.(${NAME})$`).exec(path);
  return match?.[1];
}

/** A route parameter, as a string. */
export function paramAt(parts: RequestParts, name: string): string | undefined {
  const value = member(parts.params, name);
  return typeof value === 'string' ? value : undefined;
}

/**
 * `employee:<name>` or `employee:body.<field>?` — the employee a declaration names; a trailing `?` makes it
 * optional: an absent member then means the caller's own employee (add-leave-requests design D4 · P2.LV.03).
 */
export function parseEmployeeTarget(target: string): { name: string; optional: boolean } {
  const name = target.slice('employee:'.length);
  return name.endsWith('?')
    ? { name: name.slice(0, -1), optional: true }
    : { name, optional: false };
}

/** An orSelf path with an optional trailing `?`: `body.employee_id?` matches the caller when the member is absent. */
export function parseOrSelf(path: string): { path: string; optional: boolean } {
  return path.endsWith('?')
    ? { path: path.slice(0, -1), optional: true }
    : { path, optional: false };
}

/** The id an entity path names in the request: a route parameter, or a body member that is a string. */
export function entityIdAt(
  path: Extract<BranchPath, { kind: 'entity' }>,
  parts: RequestParts,
): string | undefined {
  if (path.source === 'params') return paramAt(parts, path.param);
  const value = member(parts.body, path.param);
  return typeof value === 'string' ? value : undefined;
}
