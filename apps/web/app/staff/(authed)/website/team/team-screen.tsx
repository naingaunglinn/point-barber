'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { type TeamProfile, localized } from '@point/shared';
import { DataText, EmptyState, ErrorState, PageHeader, Skeleton } from '@point/ui';

import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useWebsiteAccess } from '../../../../../lib/website/access';
import { useTeam } from '../../../../../lib/website/queries';

// /website/team — Website › Team public profiles (spec "Team, services, company info and booking QR screens reuse
// their owners' forms" · AD-WEB-02 · P8.WEB.09 · AD-STATE-01 … 04 · AD-PERM-02 · design D15 · task 8.1): every
// active employee with photo, name, *On the website* / *Not shown*, specialty, the shop rating with its caption,
// today's branches, and *Edit profile* / *Rate* by the row's own `actions`, which open the employee page. The
// profile itself is edited there, never here. No phone, e-mail or note is in the answer. Without a website
// code the 403 page; a failed first load shows the error state with Retry.

/** An optional bilingual text in the page language: English falls back to Myanmar. */
function specialtyOf(profile: TeamProfile, locale: Locale): string | null {
  const text =
    locale === 'en'
      ? (profile.public_specialty_en ?? profile.public_specialty_mm)
      : profile.public_specialty_mm;
  return text === null || text.trim() === '' ? null : text;
}

function TeamRow({ profile }: Readonly<{ profile: TeamProfile }>) {
  const t = useTranslations('website.team');
  const locale = useLocale() as Locale;
  const specialty = specialtyOf(profile, locale);
  const today = profile.today_branches.map((branch) => branch.code).join(', ');
  const href = `/employees/${profile.employee_id}`;
  return (
    <li
      className="grid grid-cols-[auto_1fr] items-start gap-x-4 gap-y-2 p-4"
      data-testid={`team-row-${profile.employee_code}`}
    >
      {profile.photo_url === null ? (
        <span aria-hidden className="size-12 rounded-full bg-muted" />
      ) : (
        <img
          src={profile.photo_url}
          alt=""
          width={48}
          height={48}
          loading="lazy"
          className="size-12 rounded-full object-cover"
        />
      )}
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">{localized(profile, 'name', locale)}</span>
          <span
            className={
              profile.shown_on_site
                ? 'rounded-sm bg-primary px-2 py-0.5 text-sm text-primary-foreground'
                : 'rounded-sm bg-muted px-2 py-0.5 text-sm text-muted-foreground'
            }
            data-testid="team-status"
          >
            {profile.shown_on_site ? t('on_website') : t('not_shown')}
          </span>
        </div>
        {specialty === null ? null : <span>{specialty}</span>}
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
          {profile.public_rating === null ? (
            <span>{t('no_rating')}</span>
          ) : (
            <>
              <span data-testid="team-rating">
                <DataText>{profile.public_rating.toFixed(1)}</DataText>
              </span>
              <span>{t('rating_caption')}</span>
            </>
          )}
        </div>
        <p className="text-sm" data-testid="team-today">
          {today === '' ? t('not_today') : t('today_at', { branches: today })}
        </p>
        {profile.actions.can_edit_profile || profile.actions.can_rate ? (
          <div className="flex flex-wrap gap-4 pt-1">
            {profile.actions.can_edit_profile ? (
              <Link className="text-sm font-semibold underline" href={href}>
                {t('edit_profile')}
              </Link>
            ) : null}
            {profile.actions.can_rate ? (
              <Link className="text-sm font-semibold underline" href={href}>
                {t('rate')}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function TeamScreen() {
  const t = useTranslations('website');
  const access = useWebsiteAccess();
  const team = useTeam(access.any);
  if (!access.any) return <RefusedPage code="forbidden" />;
  let content;
  if (team.data === undefined && team.isError) {
    const { code, request_id } = screenProblem(team.error);
    content = (
      <MainQueryState error={team.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => team.refetch()}
        />
      </MainQueryState>
    );
  } else if (team.data === undefined) {
    content = (
      <div aria-busy="true" data-testid="team-loading">
        <Skeleton shape="row" count={4} />
      </div>
    );
  } else if (team.data.length === 0) {
    content = <EmptyState title={t('team.empty')} />;
  } else {
    content = (
      <ul
        className="grid divide-y divide-border rounded-md border border-border"
        data-testid="team-list"
      >
        {team.data.map((profile) => (
          <TeamRow key={profile.employee_id} profile={profile} />
        ))}
      </ul>
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="website-team-screen">
      <title>{t('nav.team')}</title>
      <PageHeader title={t('nav.team')} />
      {content}
    </div>
  );
}
