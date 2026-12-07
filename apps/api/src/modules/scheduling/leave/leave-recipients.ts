// Who is told about a leave (add-leave-requests design D9 · task 4.2): the approvers of every branch of the
// employee's assignments active today, once each, without the employee's own user and without the actor. Pure.

/** The union of the approvers of each branch, minus the employee's user and the actor's; first-seen order. */
export function approverRecipients(
  perBranch: readonly (readonly string[])[],
  employeeUser: string,
  actorUser: string | null,
): string[] {
  const users = new Set<string>();
  for (const branch of perBranch) {
    for (const id of branch) {
      if (id !== employeeUser && id !== actorUser) users.add(id);
    }
  }
  return [...users];
}
