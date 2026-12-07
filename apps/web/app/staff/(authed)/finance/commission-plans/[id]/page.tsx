import { PlanScreen } from './plan-screen';

// /finance/commission-plans/[id] — a plan: the form in edit or read-only mode (add-commission-plans design D9;
// the header actions and the assignments panel come with part B2).
export default async function PlanPage({ params }: { readonly params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PlanScreen id={id} />;
}
