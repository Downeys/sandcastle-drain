/** Why an agent call's reply holds no structured result drain can use. */
export type ResultProblem =
  | { readonly kind: "missing" }
  | { readonly kind: "invalid-json"; readonly detail: string }
  | { readonly kind: "fails-schema"; readonly detail: string };
