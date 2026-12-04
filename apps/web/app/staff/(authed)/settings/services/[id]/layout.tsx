import type { ReactNode } from 'react';

import { ServicePageFrame } from '../../../../../../components/services/ServicePageFrame';

// /settings/services/[id]/… — the frame of the service page: header, Archive and the tab links
// (add-service-catalogue design D11).
export default async function ServiceLayout({
  children,
  params,
}: {
  readonly children: ReactNode;
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ServicePageFrame id={id}>{children}</ServicePageFrame>;
}
