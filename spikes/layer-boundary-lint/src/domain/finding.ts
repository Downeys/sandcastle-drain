export type Category = "defect" | "convention" | "accessibility";

export interface Finding {
  readonly category: Category;
  readonly evidence: string;
}
