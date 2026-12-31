import type { Email, EmailPage, Newsletter } from "@dockpost/sdk";

/** What the user unsubscribed from, by `keyOf`; the core may forget the sender once their mail is gone. */
export type Left = Record<string, { at: string; name: string | null; account: string; address: string }>;

export interface Row {
  key: string;
  account: string;
  address: string;
  name: string | null;
  /** Null once nothing from the sender is left on this device. */
  mail: Newsletter | null;
  /** When the user unsubscribed, or null. */
  left: string | null;
  /** Mail came although the sender had time to stop. */
  ignores: boolean;
}

/** Senders may take some days to stop. */
const GRACE_MS = 10 * 86_400_000;

export const keyOf = (n: { account: string; address: string }) => `${n.account}\n${n.address.toLowerCase()}`;

/** Every sender in one list: who writes most comes first, and who writes in spite of all before them. */
export function rowsOf(newsletters: Newsletter[], left: Left): Row[] {
  const known = new Map(newsletters.map((n) => [keyOf(n), n]));
  const rows = [...new Set([...known.keys(), ...Object.keys(left)])].map((key): Row => {
    const mail = known.get(key) ?? null;
    const gone = left[key] ?? null;
    const { account, address, name } = (mail ?? gone)!;
    const ignores = Boolean(mail && gone && Date.parse(mail.last) > Date.parse(gone.at) + GRACE_MS);
    return { key, account, address, name: name || gone?.name || null, mail, left: gone?.at ?? null, ignores };
  });
  const rank = (row: Row) => (row.ignores ? 0 : row.left ? 2 : 1);
  return rows.sort(
    (a, b) => rank(a) - rank(b) || (b.left ?? "").localeCompare(a.left ?? "") || (b.mail?.count ?? 0) - (a.mail?.count ?? 0) || a.address.localeCompare(b.address),
  );
}

/** The ids of everything in one mailbox from this address. */
export async function mailFrom(
  emails: (page: EmailPage) => Promise<Pick<Email, "id" | "from">[]>,
  { account, mailbox, address }: { account: string; mailbox: string; address: string },
): Promise<string[]> {
  const found = new Set<string>();
  // ponytail: reads the whole mailbox from the device; a filter by sender in the SDK if that gets slow.
  for (let offset = 0; ; ) {
    const page = await emails({ account, mailbox, offset, limit: 500 });
    if (!page.length) return [...found];
    offset += page.length;
    for (const email of page) if (email.from.some((from) => from.email.toLowerCase() === address.toLowerCase())) found.add(email.id);
  }
}
