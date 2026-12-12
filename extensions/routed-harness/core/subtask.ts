export interface SubtaskSpec { goal: string; files: string[]; constraints: string[]; acceptance: string[]; notes?: string }

export function validateSpec(s: SubtaskSpec, maxChars: number): string[] {
  const errs: string[] = [];
  if (!s.goal || s.goal.trim().length < 10) errs.push("goal missing or too short");
  if (!s.acceptance?.length) errs.push("at least one acceptance check is required");
  if (!s.files?.length) errs.push("name at least one file or directory in scope");
  if (renderSpec(s).length > maxChars) errs.push(`spec longer than ${maxChars} chars`);
  return errs;
}

// A sub-task runs in a FRESH context: the child sees only this text, never the parent's history.
export function renderSpec(s: SubtaskSpec): string {
  return [
    `# Sub-task`, `Goal: ${s.goal}`, `Files in scope: ${s.files.join(", ")}`,
    `Constraints:`, ...s.constraints.map((c) => `- ${c}`),
    `Done when:`, ...s.acceptance.map((c) => `- ${c}`),
    s.notes ? `Notes: ${s.notes}` : "", `Return a short summary of what you changed and the result of the checks.`,
  ].filter(Boolean).join("\n");
}

// Delegate only when carrying the parent's prefix costs more than a fresh cold start on a cheaper model.
export function shouldDelegate(prefixTokens: number, minPrefix: number, enabled: boolean): boolean {
  return enabled && prefixTokens >= minPrefix;
}
