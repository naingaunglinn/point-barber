import { Module, type OnApplicationBootstrap, type OnModuleInit } from '@nestjs/common';
import { PERMISSIONS } from '@point/shared';

import { GrantSource } from '../../common/access/grant-set.js';
import { EMPLOYEE_TARGET, TargetResolvers, routeKey } from '../../common/access/resolvers.js';
import { isUuid } from '../../common/http/uuid-v7.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import {
  AttachmentPolicies,
  Audit,
  CodeTables,
  CompanyOfSettings,
  EarningsFlagUsers,
  PlatformModule,
  RealtimeDirectory,
  RecipientDirectory,
  RegisteredGrantSource,
  SearchPorts,
  SettingBranches,
  UploaderNames,
  UserNames,
  WebsiteDirectory,
  WebsitePeople,
} from '../platform/index.js';
import { PeopleGrantSource } from './access/people-grant-source.js';
import { BranchUsage } from './branches/branch-usage.js';
import { BranchesController } from './branches/branches.controller.js';
import { Branches } from './branches/branches.js';
import { PermissionCatalogue } from './catalogue/permission-catalogue.js';
import { PermissionReader } from './catalogue/permission-reader.js';
import { CompanyController } from './company/company.controller.js';
import { CompanyProfile } from './company/company-profile.js';
import { CurrentCompany } from './company/current-company.js';
import { Assignments } from './directory/assignments.js';
import { BranchCodes } from './directory/branch-codes.js';
import { BranchHeaders } from './directory/branch-headers.js';
import { BranchLocations } from './directory/branch-locations.js';
import { DisplayNames } from './directory/display-names.js';
import { PeopleDirectory } from './directory/people-directory.js';
import { PublicPeople } from './directory/public-people.js';
import { EmployeeDocumentsController } from './employee-documents/employee-documents.controller.js';
import { EmployeeDocuments } from './employee-documents/employee-documents.js';
import { employeeDocumentPolicy } from './employee-documents/employee-document-policy.js';
import { EmployeeCreator } from './employees/employee-creator.js';
import { EmployeeAssignments } from './employees/employee-assignments.js';
import { EmployeeEvents } from './employees/employee-events.js';
import { RoleEvents } from './roles/role-events.js';
import { StatusWarnings } from './employees/status-warnings.js';
import { EmployeeCodes } from './employees/employee-codes.js';
import { InvitedUsers } from './employees/invited-users.js';
import { InviteMail } from './employees/invite-mail.js';
import { EmployeeDirectory } from './employees/employee-directory.js';
import { EmployeeSearch } from './employees/employee-search.js';
import { Employees } from './employees/employees.js';
import { SessionAdminEvents } from './employees/session-admin-events.js';
import { EmployeesController } from './employees/employees.controller.js';
import { EligibilityFilter } from './picker/eligibility-filter.js';
import { EmployeePicker } from './picker/employee-picker.js';
import { EmployeePickerController } from './picker/employee-picker.controller.js';
import { EmployeePickerRepository } from './picker/employee-picker.repository.js';
import { OrganizationController } from './organization/organization.controller.js';
import { AccessRepository } from './repositories/access.repository.js';
import { AssignmentsRepository } from './repositories/assignments.repository.js';
import { BranchesRepository } from './repositories/branches.repository.js';
import { BranchCodesRepository } from './repositories/branch-codes.repository.js';
import { BranchHeaderRepository } from './repositories/branch-header.repository.js';
import { BranchLocationsRepository } from './repositories/branch-locations.repository.js';
import { CatalogueRepository } from './repositories/catalogue.repository.js';
import { CompanyRepository } from './repositories/company.repository.js';
import { DisplayNameRepository } from './repositories/display-name.repository.js';
import { EmployeeDetailRepository } from './repositories/employee-detail.repository.js';
import { EmployeeAssignmentsRepository } from './repositories/employee-assignments.repository.js';
import { EmployeeWriteRepository } from './repositories/employee-write.repository.js';
import { EmployeeListRepository } from './repositories/employee-list.repository.js';
import { EmployeeCreateRepository } from './repositories/employee-create.repository.js';
import { EmployeeRepository } from './repositories/employee.repository.js';
import { PeopleRepository } from './repositories/people.repository.js';
import { RecipientsRepository } from './repositories/recipients.repository.js';
import { RoleDirectoryRepository } from './repositories/role-directory.repository.js';
import { RoleWriteRepository } from './repositories/role-write.repository.js';
import { RoleRepository } from './repositories/role.repository.js';
import { WebsiteRepository } from './repositories/website.repository.js';
import { CompanyAdmin } from './roles/company-admin.js';
import { FirstAdmin } from './roles/first-admin.js';
import { EmployeeRoles } from './roles/employee-roles.js';
import { EmployeeRolesController } from './roles/employee-roles.controller.js';
import { RoleAssignmentRepository } from './repositories/role-assignment.repository.js';
import { RoleAssignments } from './roles/role-assignments.js';
import { RoleAssignRepository } from './repositories/role-assign.repository.js';
import { RoleDirectory } from './roles/role-directory.js';
import { Roles } from './roles/roles.js';
import { RolesController } from './roles/roles.controller.js';
import { SeedRoles } from './roles/seed-roles.js';
import { BaseSeed } from './seed/base-seed.js';
import { PeopleSeedLock, PilotPeople } from './pilot/pilot-people.js';

// Bounded context `people` (ADR-001 · docs/engineering/module-map.md): company, branches, employees,
// branch assignments, roles and permissions. It builds on platform (audit writer, jobs); what platform
// needs from people — the primary-branch rule of the audit writer, the steps of sync.code_tables, the
// company, user names, branches and grant rows of the settings store (add-settings-store design D1 /
// D9) — is registered here at start-up, so the two modules never import each other. The access
// guard's port GrantSource and the `employee` target of P1-RULE-11 are supplied the same way (design
// D11).
@Module({
  imports: [PlatformModule],
  // `EmployeePickerController` first: `GET /v1/employees/pickable` must not reach `GET /v1/employees/:id`.
  controllers: [
    OrganizationController,
    CompanyController,
    BranchesController,
    EmployeePickerController,
    EmployeesController,
    EmployeeDocumentsController,
    // add-role-permission-matrix: the roles and the catalogue (no route of `/v1/employees/:id`).
    RolesController,
    EmployeeRolesController,
  ],
  providers: [
    PeopleRepository,
    AccessRepository,
    AssignmentsRepository,
    BranchCodesRepository,
    BranchHeaderRepository,
    BranchLocationsRepository,
    PeopleGrantSource,
    { provide: GrantSource, useExisting: PeopleGrantSource },
    CatalogueRepository,
    CompanyRepository,
    DisplayNameRepository,
    EmployeeRepository,
    RoleRepository,
    WebsiteRepository,
    RecipientsRepository,
    PeopleDirectory,
    PublicPeople,
    DisplayNames,
    Assignments,
    BranchCodes,
    BranchHeaders,
    BranchLocations,
    CurrentCompany,
    CompanyProfile,
    CompanyAdmin,
    PermissionCatalogue,
    SeedRoles,
    BaseSeed,
    FirstAdmin,
    PeopleSeedLock,
    PilotPeople,
    // add-branch-management (design D1).
    BranchesRepository,
    BranchUsage,
    Branches,
    // add-employee-management (design D1 / D5).
    EmployeeCodes,
    // The INVITED users row is written by auth (add-ci-guards design D5, reading 1).
    InvitedUsers,
    InviteMail,
    EmployeeListRepository,
    EmployeeDetailRepository,
    EmployeeWriteRepository,
    EmployeeDirectory,
    EmployeeSearch,
    Employees,
    SessionAdminEvents,
    EmployeeAssignments,
    EmployeeAssignmentsRepository,
    EmployeeEvents,
    RoleEvents,
    StatusWarnings,
    EmployeeCreateRepository,
    RoleAssignRepository,
    RoleAssignments,
    EmployeeCreator,
    // add-employee-documents (design D1 / D4): the documents of an employee.
    EmployeeDocuments,
    // add-service-prices (design D1 / D8): the picker and the port `catalog` implements.
    EmployeePickerRepository,
    EligibilityFilter,
    EmployeePicker,
    // add-role-permission-matrix (design D1 / D7): the role and catalogue reads.
    RoleDirectoryRepository,
    RoleDirectory,
    PermissionReader,
    // add-role-permission-matrix (design D1 / D5): the role writes.
    RoleWriteRepository,
    Roles,
    // add-role-permission-matrix design D1 / D5 (steps 5 – 6): the role routes of one employee.
    RoleAssignmentRepository,
    EmployeeRoles,
  ],
  exports: [
    GrantSource,
    PeopleDirectory,
    PublicPeople,
    DisplayNames,
    Assignments,
    BranchCodes,
    BranchHeaders,
    BranchLocations,
    CurrentCompany,
    CompanyProfile,
    CompanyAdmin,
    PermissionCatalogue,
    BaseSeed,
    FirstAdmin,
    PeopleSeedLock,
    PilotPeople,
    BranchUsage,
    InvitedUsers,
    EligibilityFilter,
    StatusWarnings,
  ],
})
export class PeopleModule implements OnModuleInit, OnApplicationBootstrap {
  constructor(
    private readonly audit: Audit,
    private readonly directory: PeopleDirectory,
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly catalogue: PermissionCatalogue,
    private readonly baseSeed: BaseSeed,
    private readonly targets: TargetResolvers,
    private readonly usage: BranchUsage,
    private readonly invitedUsers: InvitedUsers,
    private readonly companies: CompanyRepository,
    private readonly names: DisplayNameRepository,
    private readonly companyOfSettings: CompanyOfSettings,
    private readonly userNames: UserNames,
    private readonly uploaderNames: UploaderNames,
    private readonly settingBranches: SettingBranches,
    private readonly earningsFlagUsers: EarningsFlagUsers,
    private readonly peopleRepository: PeopleRepository,
    private readonly gateGrants: RegisteredGrantSource,
    private readonly realtimeDirectory: RealtimeDirectory,
    private readonly grantSource: GrantSource,
    private readonly websitePeople: WebsitePeople,
    private readonly displayNames: DisplayNames,
    private readonly websiteDirectory: WebsiteDirectory,
    private readonly publicPeople: PublicPeople,
    private readonly websiteRepository: WebsiteRepository,
    private readonly recipientDirectory: RecipientDirectory,
    private readonly recipients: RecipientsRepository,
    private readonly searchPorts: SearchPorts,
    private readonly employeeSearch: EmployeeSearch,
    private readonly attachmentPolicies: AttachmentPolicies,
    private readonly roleAssignments: RoleAssignmentRepository,
  ) {}

  onModuleInit(): void {
    this.audit.usePrimaryBranchOf((employeeId) => this.directory.primaryBranchId(employeeId));
    this.targets.register(EMPLOYEE_TARGET, (id) => this.directory.employeeTarget(id));
    this.targets.register(routeKey('POST', '/v1/employees/:id/branches/:assignment_id/end'), (id) =>
      this.directory.assignmentTarget(id),
    );
    // The branches of a role assignment for the revoke route: a company-scope assignment has none, so only company
    // scope reaches it (add-role-permission-matrix design D2 · P1-RULE-13).
    this.targets.register(
      routeKey('POST', '/v1/employees/:id/roles/:assignment_id/revoke'),
      async (id) => (isUuid(id) ? this.roleAssignments.targetOf(id) : null),
    );
    // The settings store: the one company (null before the base seed), the names behind a value
    // or a history line, and whether a branch exists (add-settings-store design D1).
    this.companyOfSettings.use(() => this.companies.companyId());
    this.userNames.use((userIds) => this.names.namesOfUsers(userIds));
    // The policy of an employee's documents, `("employees", 1)` (add-employee-documents design D3 · P8-RULE-03).
    this.attachmentPolicies.register(employeeDocumentPolicy());
    // `uploaded_by.display_name` of an attachment (P8.ATT.01): the employee's name in the caller's language.
    this.uploaderNames.use(async (userIds) =>
      this.displayNames.ofUsers(userIds, await this.displayNames.callerLocale()),
    );
    this.settingBranches.use(
      async (branchId) => (await this.directory.branchSummaries([branchId])).length === 1,
    );
    // The users whose own earnings flag is unset follow the company switch (add-settings-store task 3.14).
    this.earningsFlagUsers.use((tx) => this.peopleRepository.userIdsWithoutEarningsFlag(tx));
    // The website management: a branch's code and the names behind a change (add-website-management
    // design D1).
    this.websitePeople.use({
      branch: async (id) => {
        const [branch] = await this.directory.branchSummaries([id]);
        return branch === undefined ? null : { id: branch.id, code: branch.code };
      },
      userDisplayNames: async (userIds) =>
        this.displayNames.ofUsers(userIds, await this.displayNames.callerLocale()),
      employeeDisplayNames: async (employeeIds) =>
        this.displayNames.ofEmployees(employeeIds, await this.displayNames.callerLocale()),
    });
    // The website management's other reads (design D1): the company, the ACTIVE branches and the public
    // team.
    this.websiteDirectory.use({
      company: () => this.websiteRepository.company(),
      companyContact: () => this.websiteRepository.companyContact(),
      publicBranches: () => this.websiteRepository.publicBranches(),
      branchesForWebsite: (ids) => this.directory.branchesForWebsite(ids),
      activeProfiles: () => this.publicPeople.activeProfiles(),
      countPublicProfiles: () => this.publicPeople.countPublicProfiles(),
    });
    // The recipient queries of the notifications emit (add-notifications-inbox design D1 · D4).
    this.recipientDirectory.use(this.recipients);
    // add-global-search design D1: `platform` declares the ports, `people` answers the employees group.
    this.searchPorts.useEmployees(this.employeeSearch);
    // The maintenance gate decides on the same grant rows as the access guard (design D9).
    this.gateGrants.use(this.grantSource);
    // The realtime gateway's rooms for a company-scope reader: every branch (add-realtime-gateway design D1).
    this.realtimeDirectory.use(() => this.directory.allBranchIds());
    // sync.code_tables (design D10): the catalogue first, then the base seed that reads it.
    this.codeTables.contribute('permission catalogue', 10, async () => {
      await this.runner.run((tx) => this.catalogue.sync(tx, PERMISSIONS));
    });
    this.codeTables.contribute('base seed', 20, () =>
      this.runner.run((tx) => this.baseSeed.run(tx)),
    );
  }

  /**
   * After every module's onModuleInit: booking and sales have registered their counts of a branch's
   * use; a build without one of them does not start (add-branch-management design D1 · R8).
   */
  onApplicationBootstrap(): void {
    this.usage.assertComplete();
    this.invitedUsers.assertComplete();
  }
}
