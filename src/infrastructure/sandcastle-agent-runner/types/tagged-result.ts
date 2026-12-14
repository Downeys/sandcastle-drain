/** A structured result read from an agent's output, or why there's none. */
export type TaggedResult<T> =
  | { readonly kind: "ok"; readonly value: T }
  | { readonly kind: "missing" }
  | {
      readonly kind: "invalid-json" | "fails-schema";
      /** What's wrong, in the words of the JSON parser or of zod. */
      readonly detail: string;
      /** The text between the tags, as the agent wrote it. */
      readonly block: string;
    };
