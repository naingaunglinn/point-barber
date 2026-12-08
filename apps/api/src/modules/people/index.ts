// Public surface of the `people` module (CG-ARCH-01 · ADR-001 rule 1): other modules import only
// from here.
export {
  BranchUsage,
  type BranchUsageCounter,
  type BranchUsageKey,
} from './branches/branch-usage.js';
export { PermissionCatalogue, type SyncResult } from './catalogue/permission-catalogue.js';
export { CompanyProfile } from './company/company-profile.js';
export { CurrentCompany } from './company/current-company.js';
export { Assignments } from './directory/assignments.js';
export { type AssignmentPeriod } from './repositories/assignments.repository.js';
export { BranchCodes } from './directory/branch-codes.js';
export { type BranchHeader, BranchHeaders } from './directory/branch-headers.js';
export { type BranchLocation, BranchLocations } from './directory/branch-locations.js';
export { DisplayNames, type EmployeeRef } from './directory/display-names.js';
export { PeopleDirectory } from './directory/people-directory.js';
export {
  EligibilityFilter,
  type EligibilityFilterKey,
  type EligibilityKeep,
} from './picker/eligibility-filter.js';
export {
  type AssignmentEndContext,
  type StatusChangeContext,
  type StatusWarningContext,
  type StatusWarningProvider,
  StatusWarnings,
  isAssignmentEnd,
} from './employees/status-warnings.js';
export { InvitedUsers } from './employees/invited-users.js';
export { PublicPeople } from './directory/public-people.js';
export { PeopleModule } from './people.module.js';
export { PeopleSeedLock, type PilotPeopleResult, PilotPeople } from './pilot/pilot-people.js';
export { CompanyAdmin, ROLE_CODES } from './roles/company-admin.js';
export { FirstAdmin, type FirstAdminInput, FirstAdminRefused } from './roles/first-admin.js';
export { MANAGER_SEED_CODES, SEED_ROLES } from './roles/seed-roles.js';
export { BaseSeed } from './seed/base-seed.js';
