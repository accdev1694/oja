/** How a space is shown to the people in it. */

import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { memberNames } from "./helpers";

/** Shown where a spend was added by someone whose account has since gone */
export const FORMER = "Former member";

export async function describe(ctx: QueryCtx, space: Doc<"moneySpaces">) {
  const members =
    space.kind === "joint"
      ? [...(await memberNames(ctx, space._id))].map(([userId, name]) => ({ userId, name }))
      : [];
  return { id: space._id, kind: space.kind, name: space.name, members };
}
