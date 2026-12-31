// Only compare identities of the same kind. A missing identity neither
// establishes a shared project nor contradicts the other page.
export function projectConflict(a, b) {
  return Boolean((a.project && b.project && a.project !== b.project) ||
    (a.namedProject && b.namedProject && a.namedProject !== b.namedProject));
}

export const implementationRole = /\b(api|implement(ing|ation)?|integration|deploy(ing|ment)?|middleware|setup|configuration|debugging|backend|frontend|dashboard)\b/;
export const separateWorkflow = /\b(news|earnings|job|jobs|salary|interview|hiring|recruitment|vacancies|engineer openings|developer openings|review|reviews|pricing|sponsored|careers)\b/;

// Also guard lexical documentation headings when the model is unavailable.
export function referenceConflict(ctx) {
  const text = ctx.titleText + " " + ctx.pathText;
  return Boolean(ctx.project) || separateWorkflow.test(text) ||
    /\b(project|projects|sponsor|sponsorship|advertisement|powered by)\b/.test(text);
}

// Apply these boundaries in every planner pass, including lexical fallback.
// Only compare issue numbers inside an established repository.
export function differentWork(a, b) {
  if (a.project && a.project === b.project && a.issue && b.issue) return a.issue !== b.issue;
  // Two explicitly scoped lessons on the same platform can have separate
  // subjects even when both the course name and the broad intent agree.
  const section = /\b(?:tutorial|lesson|guide|course) (?:about|on|for) (.+)$/;
  const x = section.exec(a.titleText)?.[1], y = section.exec(b.titleText)?.[1];
  if (x && y && !x.split(" ").some(t => t.length >= 4 && y.split(" ").includes(t))) return true;
  const left = a.titleText + " " + a.pathText;
  const right = b.titleText + " " + b.pathText;
  const conflict = (x, y) => x.test(left) !== x.test(right) && y.test(left) !== y.test(right) &&
    x.test(left) !== y.test(left);
  const research = /\b(research|study|findings|dataset|paper)\b/;
  // A troubleshooting guide is instructional. Keep concrete failure cues.
  const problem = /\b(debugging|troubleshoot\w*(?! (?:guide|tutorial|manual)\b)|failure|fails?|error|exception|crash|deadlock|regression)\b/;
  const lesson = /\b(tutorial|lesson|course|lecture|beginners?)\b/;
  return conflict(research, /\b(docs|documentation|reference|tutorial)\b/) ||
    conflict(research, implementationRole) || conflict(research, problem) ||
    conflict(lesson, problem) || conflict(lesson, /\b(deployment|configuration|migration|rollout)\b/);
}

export function contradiction(a, b) {
  if (a.ctx.windowId !== b.ctx.windowId || a.ctx.incognito !== b.ctx.incognito) return "boundary";
  if (a.separate || b.separate) return "different-workflow";
  if (projectConflict(a.ctx, b.ctx)) return "different-project";
  if (differentWork(a.ctx, b.ctx)) return "different-task";
}

// Negative evidence is available without vectors, even on lexical fallback.
export function taskConstraints(pairs) {
  const blocked = new Map();
  const isolated = new Set();
  for (const [a, b] of pairs.values()) {
    const reason = contradiction(a, b);
    if (reason === "different-workflow") {
      for (const page of [a, b]) if (page.separate) blocked.set(page.ctx.id, reason);
    }
    if (reason === "different-project") {
      isolated.add(a.ctx.id);
      isolated.add(b.ctx.id);
    }
  }
  return { blocked, isolated };
}
