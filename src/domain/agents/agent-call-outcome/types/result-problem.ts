/** Why an agent call's reply holds no structured result drain can use. */
export type ResultProblem =
  | { readonly kind: "missing" }
  | {
      readonly kind: "invalid-json" | "fails-schema";
      /** What's wrong, in the words of the JSON parser or of zod. */
      readonly detail: string;
      /** The text between the result's tags, as the agent wrote it. */
      readonly block: string;
    };
