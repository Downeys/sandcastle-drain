import { DECLINED_NAMING } from "./declined-naming.ts";
import { FIXED_INJECTION } from "./fixed-injection.ts";

/** The polisher's dispositions, which answer each routed finding once. */
export const COVERING = { dispositions: [FIXED_INJECTION, DECLINED_NAMING] };
