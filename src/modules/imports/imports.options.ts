/**
 * The values of the dropdown columns. The same labels are written in the
 * template and read back on import, so a filled sheet needs no ids.
 */
import { prisma } from "../../prisma/client";
import { schoolOrganizationWhere } from "../aboneh/aboneh-membership";
import { OptionSource } from "./imports.columns";

export interface OptionRow {
  id: string;
  name: string;
  nameAr: string | null;
  parent?: { id: string; name: string; nameAr: string | null };
}

export interface ImportOption {
  id: string;
  label: string;
  name: string;
  nameAr: string | null;
  parentId: string | null;
}

const select = { id: true, name: true, nameAr: true } as const;
const orderBy = [{ name: "asc" as const }, { id: "asc" as const }];

export const importOptionsRepository = {
  /** Only what the caller may use in the create endpoint. organizationId null = super admin. */
  async find(source: OptionSource, organizationId: string | null): Promise<OptionRow[]> {
    switch (source) {
      case "countries":
        return prisma.country.findMany({ select, orderBy });
      case "cities": {
        const rows = await prisma.city.findMany({ select: { ...select, country: { select } }, orderBy });
        return rows.map(({ country, ...city }) => ({ ...city, parent: country }));
      }
      case "orgTypes":
        return prisma.organizationType.findMany({ where: schoolOrganizationWhere.orgType, select, orderBy });
      case "plans":
        return prisma.plan.findMany({ select, orderBy });
      case "vehicleTypes":
        return prisma.vehicleType.findMany({ where: { status: "active" }, select, orderBy });
      case "roles":
        return prisma.role.findMany({ where: { organizationId }, select, orderBy });
      case "zones":
        if (!organizationId) return [];
        return prisma.zone.findMany({
          where: { city: { organizations: { some: { id: organizationId } } } },
          select,
          orderBy,
        });
    }
  },
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const norm = (s: string) => clean(s).toLowerCase();
const labelOf = (o: { name: string; nameAr: string | null }) =>
  clean(o.nameAr && norm(o.nameAr) !== norm(o.name) ? `${o.name} - ${o.nameAr}` : o.name);

/** Adds a suffix to every label that appears more than once. */
function separate<T extends { label: string }>(items: T[], suffix: (item: T) => string): T[] {
  const counts = new Map<string, number>();
  for (const i of items) counts.set(norm(i.label), (counts.get(norm(i.label)) ?? 0) + 1);
  return items.map((i) => (counts.get(norm(i.label))! > 1 ? { ...i, label: `${i.label}${suffix(i)}` } : i));
}

/** Labels are unique: "Cairo - القاهرة", then with the parent, then with a short id. */
export function buildOptions(rows: OptionRow[]): ImportOption[] {
  const items = rows.map((r) => ({ ...r, label: labelOf(r) }));
  const byParent = separate(items, (i) => (i.parent ? ` (${clean(i.parent.name)})` : ""));
  return separate(byParent, (i) => ` [${i.id.slice(0, 8)}]`).map(({ parent, ...o }) => ({
    ...o,
    parentId: parent?.id ?? null,
  }));
}

/**
 * The id of a cell value: an id, a label of the list, or a name in either
 * language. "ambiguous" when a name fits several records; null when none does.
 */
export function resolveOption(
  options: readonly ImportOption[],
  value: string,
  parentId?: string
): { id: string } | "ambiguous" | null {
  const key = norm(value);
  const exact = options.find((o) => o.id === value.trim()) ?? options.find((o) => norm(o.label) === key);
  if (exact) return { id: exact.id };
  let matches = options.filter((o) => norm(o.name) === key || (o.nameAr !== null && norm(o.nameAr) === key));
  if (matches.length > 1 && parentId) matches = matches.filter((o) => o.parentId === parentId);
  if (matches.length > 1) return "ambiguous";
  return matches[0] ? { id: matches[0].id } : null;
}
