'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import type { ServiceDto } from '@point/shared';

import { OptionsEditor } from '../../../../../../../components/services/OptionsEditor';
import { OptionsValues } from '../../../../../../../components/services/OptionsValues';
import { useServiceAccess } from '../../../../../../../lib/services/access';
import { draftsOf } from '../../../../../../../lib/services/options-form';
import {
  type OptionsSaved,
  type OptionsWarning,
  useSetServiceOptions,
} from '../../../../../../../lib/services/options-queries';
import { useServicePage } from '../../../../../../../lib/services/service-context';
import { useStoredService } from '../../../../../../../lib/services/use-stored-service';

// /settings/services/[id]/options — the Options tab in edit mode (add-option-services spec "The Options tab of the
// service form edits the groups and values" · AD-SVC-02 · ADR-012 · AD-PERM-02 · design D9 / D5): for
// `service.update` at company scope the groups and values are inputs, saved with one PUT; the `warnings[]` of
// the save are listed under the form (they stay after the form starts again from the stored options). For a
// branch-scope holder — and for an archived service — the names are text, with no input and no Save.

const signature = (service: ServiceDto) => JSON.stringify(service.options);

function Editor({
  service,
  reload,
}: Readonly<{ service: ServiceDto; reload: () => Promise<ServiceDto> }>) {
  const t = useTranslations('services.options');
  const tWarning = useTranslations('warning');
  const { base, version, setDirty, restart } = useStoredService(service, signature);
  const stored = useMemo(() => draftsOf(base.options), [base]);
  const set = useSetServiceOptions(service.id);
  const [warnings, setWarnings] = useState<readonly OptionsWarning[]>([]);
  return (
    <div className="grid gap-6">
      <OptionsEditor
        key={version}
        stored={stored}
        save={(body) => set.mutateAsync(body)}
        onDirtyChange={setDirty}
        onSaved={async (saved: OptionsSaved) => {
          setWarnings(saved.warnings);
          restart(await reload());
        }}
      />
      {warnings.length === 0 ? null : (
        <section className="grid gap-2" data-testid="options-warnings">
          <h3 className="text-sm font-semibold">{t('warnings')}</h3>
          <ul className="grid gap-1 text-sm">
            {warnings.map((warning) => (
              <li key={warning.code}>
                {tWarning(warning.code as 'variants_archived_with_prices', {
                  count: warning.params.count,
                })}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function OptionsTab() {
  const { service, reload } = useServicePage();
  const access = useServiceAccess();
  return access.update && service.archived_at === null ? (
    <Editor service={service} reload={reload} />
  ) : (
    <OptionsValues options={service.options} />
  );
}
