import { Injectable } from '@nestjs/common';
import type { PublicService, PublicServiceGroup } from '@point/shared';

// What the website management reads from the other modules (add-website-management design D1 ·
// ADR-001 rule 1): `people`, `catalog` and `scheduling` build on `platform`, so each registers its read
// here at start-up, as `people` does for `WebsitePeople` and `booking` for `ClosureBookings`.

/** A branch as the website screens read it (`PeopleDirectory.branchesForWebsite`). */
export interface WebsiteBranch {
  readonly id: string;
  readonly code: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly address_mm: string | null;
  readonly address_en: string | null;
  readonly is_public: boolean;
  readonly map_url: string | null;
}

/** The company's names and logo (`companies`). */
export interface WebsiteCompany {
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly logo_url: string | null;
}

export interface WebsiteBranchName {
  readonly id: string;
  readonly code: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

/** An ACTIVE employee's public fields and open assignments (`PublicPeople.activeProfiles`). No phone, e-mail or note. */
export interface WebsiteProfile {
  readonly employee_id: string;
  readonly employee_code: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly photo_url: string | null;
  readonly public_profile: boolean;
  readonly public_specialty_mm: string | null;
  readonly public_specialty_en: string | null;
  readonly public_rating: number | null;
  /** The open assignments (no end date), ordered by branch code. */
  readonly branches: readonly WebsiteBranchName[];
}

/** The company's public contact data (D-WEB-03): never a staff phone or e-mail. */
export interface WebsiteCompanyContact extends WebsiteCompany {
  readonly phone: string | null;
  readonly email: string | null;
  readonly address_mm: string | null;
  readonly address_en: string | null;
  readonly website_url: string | null;
  /** The stored `social_links` (`SocialLinks`), `{}` when none. */
  readonly social_links: Readonly<Record<string, unknown>>;
}

/** An ACTIVE public branch with the members of `PublicBranch` (add-public-website-pages design D1). */
export interface WebsitePublicBranch extends WebsiteBranch {
  readonly phone: string | null;
  readonly email: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly social_links: Readonly<Record<string, unknown>>;
}

export interface WebsiteDirectoryReads {
  company(): Promise<WebsiteCompany>;
  /** The company with its contact members (P8.PUB.01). */
  companyContact(): Promise<WebsiteCompanyContact>;
  /** The ACTIVE branches with `is_public`, ordered by code (P8.PUB.01 – 03). */
  publicBranches(): Promise<WebsitePublicBranch[]>;
  /** The ACTIVE branches, ordered by code; every one when `ids` is undefined. */
  branchesForWebsite(ids?: readonly string[]): Promise<WebsiteBranch[]>;
  /** The ACTIVE employees ordered by `employee_code`. */
  activeProfiles(): Promise<WebsiteProfile[]>;
  /** How many ACTIVE employees have `public_profile`. */
  countPublicProfiles(): Promise<number>;
}

@Injectable()
export class WebsiteDirectory implements WebsiteDirectoryReads {
  private reads: WebsiteDirectoryReads | undefined;

  use(reads: WebsiteDirectoryReads): void {
    this.reads = reads;
  }

  company(): Promise<WebsiteCompany> {
    return this.registered().company();
  }

  companyContact(): Promise<WebsiteCompanyContact> {
    return this.registered().companyContact();
  }

  publicBranches(): Promise<WebsitePublicBranch[]> {
    return this.registered().publicBranches();
  }

  branchesForWebsite(ids?: readonly string[]): Promise<WebsiteBranch[]> {
    return this.registered().branchesForWebsite(ids);
  }

  activeProfiles(): Promise<WebsiteProfile[]> {
    return this.registered().activeProfiles();
  }

  countPublicProfiles(): Promise<number> {
    return this.registered().countPublicProfiles();
  }

  private registered(): WebsiteDirectoryReads {
    if (this.reads === undefined)
      throw new Error('WebsiteDirectory: nothing registered (PeopleModule not loaded)');
    return this.reads;
  }
}

export interface WebsiteCatalogReads {
  /** ACTIVE, non-archived services with `show_on_website`. */
  countOnWebsite(): Promise<number>;
  /** P8.PUB.01 — the services overview, never a price (`PublicCatalog.servicesForSite`). */
  servicesForSite(): Promise<PublicServiceGroup[]>;
  /** P8.PUB.03 — the services sold at a branch, with prices only when `withPrices` (`PublicCatalog.branchServices`). */
  branchServices(query: {
    readonly branch_id: string;
    readonly date: string;
    readonly withPrices: boolean;
  }): Promise<PublicBranchServiceGroup[]>;
  /** The P3.PUB.01 `home_available` rule at a branch on a date (`HomeService.availableAt`). */
  homeAvailableAt(query: { readonly branch_id: string; readonly date: string }): Promise<boolean>;
}

export interface PublicBranchServiceGroup {
  readonly category: PublicServiceGroup['category'];
  readonly items: PublicService[];
}

@Injectable()
export class WebsiteCatalog implements WebsiteCatalogReads {
  private reads: WebsiteCatalogReads | undefined;

  use(reads: WebsiteCatalogReads): void {
    this.reads = reads;
  }

  countOnWebsite(): Promise<number> {
    return this.registered().countOnWebsite();
  }

  servicesForSite(): Promise<PublicServiceGroup[]> {
    return this.registered().servicesForSite();
  }

  branchServices(query: {
    readonly branch_id: string;
    readonly date: string;
    readonly withPrices: boolean;
  }): Promise<PublicBranchServiceGroup[]> {
    return this.registered().branchServices(query);
  }

  homeAvailableAt(query: { readonly branch_id: string; readonly date: string }): Promise<boolean> {
    return this.registered().homeAvailableAt(query);
  }

  private registered(): WebsiteCatalogReads {
    if (this.reads === undefined)
      throw new Error('WebsiteCatalog: nothing registered (CatalogModule not loaded)');
    return this.reads;
  }
}

/** One public branch a barber works at on a day, with the shift's times. */
export interface ShiftBranch extends WebsiteBranchName {
  readonly starts_at: Date;
  readonly ends_at: Date;
}

export interface WebsiteShiftReads {
  /**
   * For each employee, the public ACTIVE branches of its non-archived shifts on the business date
   * `date`, in shift order (`TodayShifts.branchesOf`); an employee without one is absent.
   */
  branchesOf(query: {
    readonly employee_ids: readonly string[];
    readonly date: string;
  }): Promise<ReadonlyMap<string, readonly ShiftBranch[]>>;
}

@Injectable()
export class WebsiteShifts implements WebsiteShiftReads {
  private reads: WebsiteShiftReads | undefined;

  use(reads: WebsiteShiftReads): void {
    this.reads = reads;
  }

  branchesOf(query: {
    readonly employee_ids: readonly string[];
    readonly date: string;
  }): Promise<ReadonlyMap<string, readonly ShiftBranch[]>> {
    if (this.reads === undefined)
      throw new Error('WebsiteShifts: nothing registered (SchedulingModule not loaded)');
    return query.employee_ids.length === 0
      ? Promise.resolve(new Map())
      : this.reads.branchesOf(query);
  }
}
