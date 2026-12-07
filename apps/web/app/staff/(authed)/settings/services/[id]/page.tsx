import { redirect } from 'next/navigation';

// /settings/services/[id] opens on its Details tab (add-service-catalogue design D11).
export default async function ServicePage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/settings/services/${id}/details`);
}
