import { type CodecField, or } from "@prisma/orm-postgres/orm-client";
import type { Contract } from "./contract.d";

/** Better Auth declares `banned` optional, so a null counts as not banned. */
export const notBanned = (user: { banned: CodecField<Contract, "pg/bool@1", true> }) =>
  or(user.banned.isNull(), user.banned.eq(false));
