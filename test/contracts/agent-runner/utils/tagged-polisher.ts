/** The polisher's reply that ends with this result. */
export function taggedPolisher(json: unknown): string {
  return `Polished the story.\n\n<polisher-result>\n${JSON.stringify(json)}\n</polisher-result>`;
}
