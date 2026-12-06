/**
 * Vietnamese dictionary: English source text -> Vietnamese. One file per area so translations
 * can be reviewed alongside the pages that use them. COMMON is merged last, so it wins on a
 * duplicate key; the unit test fails on duplicates that disagree.
 */
import { COMMON } from "./common";
import { CUSTOMERS } from "./customers";
import { CAMPAIGNS } from "./campaigns";
import { CONTENT } from "./content";
import { SOCIAL } from "./social";
import { OPERATIONS } from "./operations";
import { ADMIN } from "./admin";

export const VI_SOURCES = { COMMON, CUSTOMERS, CAMPAIGNS, CONTENT, SOCIAL, OPERATIONS, ADMIN } as const;

export const VI: Record<string, string> = Object.assign({}, CUSTOMERS, CAMPAIGNS, CONTENT, SOCIAL, OPERATIONS, ADMIN, COMMON);
