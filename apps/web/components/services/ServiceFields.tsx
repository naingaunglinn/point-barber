'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  type BranchSummary,
  CatalogueLimits,
  errorMessageKey,
  type ServiceCategoryDto,
  type ServiceCreateBody,
  type ServiceUpdateBody,
  type BranchesSetBody,
  localized,
} from '@point/shared';
import {
  BilingualInput,
  ChoiceGroup,
  DataText,
  FormField,
  Switch,
  TextInput,
  fieldErrorOf,
  useAppForm,
  useTextField,
} from '@point/ui';

import {
  PRICING,
  type Pricing,
  type ServiceFormValues,
  STATE,
  withPricing,
} from '../../lib/services/form-values';

// The parts of the service form (add-service-catalogue design D11 · AD-SVC-02 · AD-FORM-01 … 05 ·
// AD-FORM-09): the Details inputs, the Website inputs and the branch rows. Each sits in a wrapper
// `service-field-<member>` for the tests (CG-TEST-06). The same values feed the create form and the three
// tabs of the service page; each tab's schema reads only its own members.

export type ServiceBody = ServiceCreateBody | ServiceUpdateBody | BranchesSetBody;
export type ServiceForm<B extends ServiceBody> = ReturnType<
  typeof useAppForm<ServiceFormValues, B>
>;

type BilingualMember = 'name' | 'description' | 'public_description';

function BilingualField<B extends ServiceBody>({
  form,
  member,
  label,
  required,
  multiline = false,
  maxLength,
}: Readonly<{
  form: ServiceForm<B>;
  member: BilingualMember;
  label: string;
  required: boolean;
  multiline?: boolean;
  maxLength?: number;
}>) {
  const mm = useTextField(form, `${member}_mm`);
  const en = useTextField(form, `${member}_en`);
  const errors = form.formState.errors;
  return (
    <div data-testid={`service-field-${member}`}>
      {/* The asterisk is the Myanmar input's own (AD-FORM-01 · AD-FORM-09). */}
      <FormField
        label={label}
        error={fieldErrorOf(errors, `${member}_mm`) ?? fieldErrorOf(errors, `${member}_en`)}
      >
        {(control) => (
          <BilingualInput
            {...control}
            required={required}
            multiline={multiline}
            {...(maxLength === undefined ? {} : { maxLength })}
            value={{ mm: mm.value, en: en.value === '' ? null : en.value }}
            onChange={(next) => {
              mm.onChange(next.mm);
              en.onChange(next.en ?? '');
            }}
            onBlur={(event) => {
              mm.onBlur(event);
              en.onBlur(event);
            }}
            ref={mm.ref}
            enRef={en.ref}
            testIds={{ mm: `service-${member}-mm`, en: `service-${member}-en` }}
          />
        )}
      </FormField>
    </div>
  );
}

/** The category of the service: ACTIVE and INACTIVE categories (SC3 ★), in catalogue order. */
function CategoryField<B extends ServiceBody>({
  form,
  categories,
}: Readonly<{ form: ServiceForm<B>; categories: readonly ServiceCategoryDto[] }>) {
  const t = useTranslations('services.form');
  const locale = useLocale() as Locale;
  const field = useTextField(form, 'category_id');
  return (
    <div data-testid="service-field-category_id">
      <ChoiceGroup
        label={t('category')}
        required
        options={categories.map((category) => ({
          value: category.id,
          label: localized(category, 'name', locale),
          testId: `service-category-${category.id}`,
        }))}
        value={field.value === '' ? null : field.value}
        onChange={field.onChange}
        error={fieldErrorOf(form.formState.errors, 'category_id')}
      />
    </div>
  );
}

/** The Details inputs. `edit` adds the Active / Inactive choice (P2.SVC.04 `status`). */
export function DetailsFields<B extends ServiceBody>({
  form,
  categories,
  storedPricing,
  edit,
}: Readonly<{
  form: ServiceForm<B>;
  categories: readonly ServiceCategoryDto[];
  /** The pricing mode of the stored service; absent on the create form, where both modes can be chosen. */
  storedPricing?: Pricing;
  edit: boolean;
}>) {
  const t = useTranslations('services.form');
  const buffer = useTextField(form, 'buffer_minutes');
  const pricing = form.watch('pricing');
  // Simple → Options is the save of the Options tab (add-option-services D5), so Options is not a choice
  // on the Details tab of a Simple service.
  const optionsApart = storedPricing === PRICING.SIMPLE;
  const choosePricing = (next: Pricing) => {
    const patch = withPricing(form.getValues(), next);
    form.setValue('pricing', patch.pricing ?? next, { shouldDirty: true });
    if (patch.groups !== undefined) form.setValue('groups', patch.groups, { shouldDirty: true });
  };
  const status = useTextField(form, 'status');
  return (
    <>
      <CategoryField form={form} categories={categories} />
      <BilingualField
        form={form}
        member="name"
        label={t('name')}
        required
        maxLength={CatalogueLimits.SERVICE_NAME_MAX}
      />
      <BilingualField
        form={form}
        member="description"
        label={t('description')}
        required={false}
        multiline
      />
      <div data-testid="service-field-pricing_mode" className="grid gap-2">
        <ChoiceGroup
          label={t('pricing')}
          options={[
            { value: PRICING.SIMPLE, label: t('pricingSimple'), testId: 'service-pricing-simple' },
            {
              value: PRICING.OPTIONS,
              label: t('pricingOptions'),
              testId: 'service-pricing-options',
              disabled: optionsApart,
            },
          ]}
          value={pricing}
          onChange={choosePricing}
        />
        {optionsApart ? (
          <p className="text-sm text-muted-foreground" data-testid="service-pricing-hint">
            {t('pricingOptionsHint')}
          </p>
        ) : null}
      </div>
      <div data-testid="service-field-buffer_minutes">
        <FormField
          label={t('buffer')}
          error={fieldErrorOf(form.formState.errors, 'buffer_minutes')}
        >
          {(control) => (
            <TextInput {...control} {...buffer} inputMode="numeric" data-testid="service-buffer" />
          )}
        </FormField>
      </div>
      {edit ? (
        <div data-testid="service-field-status">
          <ChoiceGroup
            label={t('status')}
            options={[
              { value: STATE.ACTIVE, label: t('active'), testId: 'service-status-active' },
              { value: STATE.INACTIVE, label: t('inactive'), testId: 'service-status-inactive' },
            ]}
            value={status.value === STATE.INACTIVE ? STATE.INACTIVE : STATE.ACTIVE}
            onChange={status.onChange}
          />
        </div>
      ) : null}
    </>
  );
}

/** The Website inputs: the switch and the public description (the image comes with task group 9). */
export function WebsiteFields<B extends ServiceBody>({ form }: Readonly<{ form: ServiceForm<B> }>) {
  const t = useTranslations('services.form');
  const shown = form.watch('show_on_website');
  return (
    <>
      <div data-testid="service-field-show_on_website">
        <FormField label={t('showOnWebsite')}>
          {(control) => (
            <Switch
              id={control.id}
              aria-labelledby={`${control.id}-label`}
              checked={shown}
              onChange={(next) => form.setValue('show_on_website', next, { shouldDirty: true })}
              data-testid="service-show-on-website"
            />
          )}
        </FormField>
      </div>
      <BilingualField
        form={form}
        member="public_description"
        label={t('publicDescription')}
        required={false}
        multiline
      />
    </>
  );
}

/** How the Branches section treats one branch. */
export type BranchRowMode = 'edit' | 'view' | 'hidden';

export interface BranchRowsProps<B extends ServiceBody> {
  readonly form: ServiceForm<B>;
  readonly branches: readonly BranchSummary[];
  /** `edit` an input row, `view` the stored row as text, `hidden` a branch outside the caller's read scope. */
  readonly modeOf: (branchId: string) => BranchRowMode;
  /** The member path of a row in the body (`branches.0`, `items.1`) while it is sent; its errors sit under it. */
  readonly errorPrefixOf: (branchId: string) => string | undefined;
}

/** The Sold switch and the duration of every branch (AD-SVC-02 · AD-PERM-02). */
export function BranchRows<B extends ServiceBody>({
  form,
  branches,
  modeOf,
  errorPrefixOf,
}: Readonly<BranchRowsProps<B>>) {
  const t = useTranslations('services.form');
  const tError = useTranslations();
  const locale = useLocale() as Locale;
  const rows = form.watch('branches');
  return (
    <ul className="grid gap-3" data-testid="service-branches">
      {branches.map((branch, index) => {
        const row = rows[index];
        const mode = modeOf(branch.id);
        const name = localized(branch, 'name', locale);
        const prefix = errorPrefixOf(branch.id);
        const errors = form.formState.errors;
        const durationError =
          prefix === undefined ? undefined : fieldErrorOf(errors, `${prefix}.duration_minutes`);
        const branchError =
          prefix === undefined ? undefined : fieldErrorOf(errors, `${prefix}.branch_id`);
        return (
          <li
            key={branch.id}
            className="grid gap-3 rounded-md border border-border p-3 md:grid-cols-[1fr_auto_10rem] md:items-start"
            data-testid={`service-branch-${branch.code}`}
          >
            <div className="flex min-w-0 flex-col">
              <DataText>{branch.code}</DataText>
              <span className="text-sm text-muted-foreground">
                <DataText>{name}</DataText>
              </span>
            </div>
            {mode === 'edit' && row !== undefined ? (
              <>
                <div className="flex min-h-11 items-center gap-2">
                  <Switch
                    aria-label={t('soldAt', { code: branch.code })}
                    checked={row.sold}
                    onChange={(next) =>
                      form.setValue(`branches.${index}.sold`, next, { shouldDirty: true })
                    }
                    data-testid={`service-sold-${branch.code}`}
                  />
                  <span className="text-sm">{t('sold')}</span>
                </div>
                <FormField label={t('duration')} error={durationError}>
                  {(control) => (
                    <TextInput
                      {...control}
                      value={row.duration}
                      inputMode="numeric"
                      disabled={!row.sold}
                      onChange={(next) =>
                        form.setValue(`branches.${index}.duration`, next, { shouldDirty: true })
                      }
                      data-testid={`service-duration-${branch.code}`}
                    />
                  )}
                </FormField>
              </>
            ) : (
              <p
                className="text-sm md:col-span-2"
                data-testid={`service-branch-text-${branch.code}`}
              >
                {mode === 'hidden'
                  ? t('none')
                  : row?.sold === true
                    ? t('soldFor', { n: row.duration })
                    : t('notSold')}
              </p>
            )}
            {branchError === undefined ? null : (
              <p role="alert" className="text-sm text-destructive md:col-span-3">
                {tError(errorMessageKey(branchError.code))}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
