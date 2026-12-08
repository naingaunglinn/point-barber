// The HTTP status codes of the API's answers that a client branches on (API-SHAPE-04 · API-ERR-02),
// with their RFC 9110 names. Not a database status: no STATUS_BY_TABLE entry, no language key. Named,
// so a `status` member is never compared with a bare number (CG-TS-04 · point/no-raw-status). Each
// change adds the codes its clients read.
export const HttpStatus = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TOO_MANY_REQUESTS: 429, // RFC 6585
  INTERNAL_SERVER_ERROR: 500,
  // add-settings-store — 503 `maintenance` while maintenance mode is on (API-AUTH-06).
  SERVICE_UNAVAILABLE: 503,
} as const;
export type HttpStatus = (typeof HttpStatus)[keyof typeof HttpStatus];
