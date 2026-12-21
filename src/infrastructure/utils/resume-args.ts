/**
 * Claude Code's flags for an agent call that resumes this session
 * (GLOSSARY.md). drain passes `--resume` itself, and Claude finds the
 * session in the story's Claude folder. sandcastle's own `resumeSession`
 * would first look for the session's file on the host, where an isolated
 * provider never puts it.
 */
export function resumeArgs(session: string): readonly string[] {
  return ["--resume", session];
}
