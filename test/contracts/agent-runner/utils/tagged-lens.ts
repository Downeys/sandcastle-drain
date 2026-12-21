/** A lens's reply that ends with this result. */
export function taggedLens(json: unknown): string {
  return `Reviewed the story.\n\n<lens-result>\n${JSON.stringify(json)}\n</lens-result>`;
}
