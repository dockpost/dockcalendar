import type { Contact } from "@dockpost/sdk";
import { describe, expect, it } from "vitest";

import { sameGuests, suggest, withTyped } from "./guests";

const contact = (name: string, ...emails: string[]) => ({ name, emails: emails.map((value) => ({ value })) }) as Contact;
const ada = { name: "Ada Byron", email: "ada@example.com" };

describe("guests", () => {
  it("are read from what was typed or pasted, each once", () => {
    const typed = withTyped([ada], '"Doe, Jane" <jane@example.com>; joe@example.com, ADA@example.com, Bob');
    expect(typed.guests).toEqual([ada, { name: "Doe, Jane", email: "jane@example.com" }, { name: null, email: "joe@example.com" }]);
    expect(typed.rest).toBe("Bob");
  });

  it("are the same in another order", () => {
    const joe = { name: null, email: "joe@example.com" };
    expect(sameGuests([ada, joe], [joe, { ...ada, name: null, email: "Ada@example.com" }])).toBe(true);
    expect(sameGuests([ada], [joe])).toBe(false);
  });

  it("are suggested by the start of a name or an address, unless invited", () => {
    const contacts = [contact("Ada Byron", "ada@example.com", "byron@example.org"), contact("Joe", "joe@example.com"), contact("Nobody")];
    expect(suggest(contacts, [], "by ad").map((p) => p.email)).toEqual(["ada@example.com", "byron@example.org"]);
    expect(suggest(contacts, [ada], "ada").map((p) => p.email)).toEqual(["byron@example.org"]);
    expect(suggest(contacts, [], "joe@ex").map((p) => p.email)).toEqual(["joe@example.com"]);
    const shared = [contact("Front desk", "office@example.com"), contact("Max Office", "office@example.com")];
    expect(suggest(shared, [], "max").map((p) => p.name)).toEqual(["Max Office"]);
    expect(suggest(shared, [], "office")).toHaveLength(1);
    expect(suggest(contacts, [], "da")).toEqual([]);
    expect(suggest(contacts, [], " ")).toEqual([]);
  });
});
