// Windows runs every sandbox command through Git for Windows' sh, which is slow to start.
export const SANDBOX_TIMEOUT = 60_000;
