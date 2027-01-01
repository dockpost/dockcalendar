import type { Address, CalendarEvent, Contact } from "@dockpost/sdk";

/** What to call someone. */
export const nameOf = (person: Address | null | undefined) => person?.name || person?.email || "";

const same = (a: Address, b: Address) => a.email.toLowerCase() === b.email.toLowerCase();

/** Whether both name the same people, in any order. */
export const sameGuests = (a: Address[], b: Address[]) => a.length === b.length && a.every((guest) => b.some((other) => same(guest, other)));

/** Whether others hear of a change to this event, as the user invited them. */
export const tells = (event: CalendarEvent | null) => event?.isOrganizer !== false && Boolean(event?.guests?.length);

/** Adds the addresses in `text`, such as `Ada <ada@example.com>, joe@example.com`; `rest` is what is none. */
export function withTyped(guests: Address[], text: string): { guests: Address[]; rest: string } {
  const added = [...guests];
  const rest: string[] = [];
  for (const part of (text.match(/(?:"[^"]*"|[^,;\n])+/g) ?? []).map((p) => p.trim()).filter(Boolean)) {
    const named = /^(.*?)\s*<([^<>\s]+)>$/.exec(part);
    const email = named?.[2] ?? part;
    const guest = { name: named?.[1]?.replace(/^"|"$/g, "").trim() || null, email };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) rest.push(part);
    else if (!added.some((other) => same(other, guest))) added.push(guest);
  }
  return { guests: added, rest: rest.join(", ") };
}

/** The contacts that `text` could mean and that are not invited yet: each word starts one of theirs. */
export function suggest(contacts: Contact[], guests: Address[], text: string): Address[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const people = contacts.flatMap((c) => c.emails.map(({ value }): Address => ({ name: c.name || null, email: value })));
  const fits = (person: Address) => {
    const has = `${person.name ?? ""} ${person.email}`.toLowerCase().split(/[\s@._-]+/);
    return words.every((word) => person.email.toLowerCase().startsWith(word) || has.some((part) => part.startsWith(word)));
  };
  // Searched first: two contacts can share an address under different names.
  const found = people.filter((p) => fits(p) && !guests.some((guest) => same(guest, p)));
  return found.filter((p, i) => found.findIndex((other) => same(p, other)) === i).slice(0, 5);
}
