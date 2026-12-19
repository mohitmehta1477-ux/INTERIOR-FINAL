export interface PortalTeamContact {
  id: string;
  full_name: string | null;
  designation: string | null;
  phone: string | null;
}

export interface PortalTeamInvolvement {
  userId: string;
  role: string;
}

// Only professional contact fields are accepted; personal contacts never enter this projection.
export function buildPortalTeam(involvement: PortalTeamInvolvement[], contacts: PortalTeamContact[]) {
  const roles = new Map<string, Set<string>>();
  for (const person of involvement) {
    const labels = roles.get(person.userId) ?? new Set<string>();
    labels.add(person.role);
    roles.set(person.userId, labels);
  }
  return [...roles].flatMap(([id, labels]) => {
    const contact = contacts.find((person) => person.id === id);
    if (!contact) return [];
    return [{ name: contact.full_name || "Team member", role: [...labels].join(" · "), phone: contact.phone }];
  });
}