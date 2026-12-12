/**
 * Open step panels are owned by their ActivityTiles instance, not by a single
 * boolean. One panel closing or unmounting must not release another's claim.
 */
export function updateStepPanelOwners(
  current: Set<string>,
  ownerID: string,
  open: boolean,
): Set<string> {
  if (current.has(ownerID) === open) return current;
  const next = new Set(current);
  if (open) next.add(ownerID);
  else next.delete(ownerID);
  return next;
}

export function hasOpenStepPanel(owners: ReadonlySet<string>): boolean {
  return owners.size > 0;
}
