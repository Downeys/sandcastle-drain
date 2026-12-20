/**
 * The folder in the target repo that holds a folder for each drain, named
 * for the drain's id. A drain's folder holds its ledger, its drain summary,
 * and a folder for each story run with its transcripts and patches. Beside them, `story-runs/`
 * holds each story run's state, which outlasts any one drain (ADR 0004).
 */
export const RUNS_FOLDER = ".sandcastle-drain/runs";
