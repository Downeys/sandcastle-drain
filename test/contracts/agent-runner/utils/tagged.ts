/** An implementer's reply that ends with this result. */
export function tagged(json: unknown): string {
  return `All done.\n\n<implementer-result>\n${JSON.stringify(json)}\n</implementer-result>`;
}
