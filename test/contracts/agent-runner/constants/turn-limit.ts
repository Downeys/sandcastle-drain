import type { ResultFields } from "../../../stub-claude/types/result-fields.ts";

/** The `result` event of an agent call that reached its turn limit. */
export const TURN_LIMIT: ResultFields = {
  subtype: "error_max_turns",
  is_error: true,
  terminal_reason: "max_turns",
  result: "",
};
