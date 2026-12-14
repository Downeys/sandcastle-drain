/** How a process that a test started ended, and what it wrote. */
export type ProcessRun = {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
};
