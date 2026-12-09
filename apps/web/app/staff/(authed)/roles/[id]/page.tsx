import { RoleScreen } from './role-screen';

// /roles/<id> — one role's editor (add-role-permission-matrix design D9 · task 8.7).
export default async function RolePage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <RoleScreen id={id} />;
}
