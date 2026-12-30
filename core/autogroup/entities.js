// Aliases for especially common or ambiguous entities. Other topics are
// discovered from repeated phrases and corroborated terms in this batch.
export const entities = [
  ["Redis", /\bredis\b/, "redis.io"],
  ["PostgreSQL", /\b(postgresql|postgres|pgsql)\b/, "postgresql.org"],
  ["React", /\b(reactjs|react js|react)\b/, "react.dev", "reactjs.org"],
  ["Kubernetes", /\b(kubernetes|k8s)\b/, "kubernetes.io"],
  ["Machine learning", /\bmachine learning\b/],
  ["Operating systems", /\boperating systems?\b/],
  ["TypeScript", /\btypescript\b/, "typescriptlang.org"],
  ["JavaScript", /\bjavascript\b/],
  ["Python", /\bpython\b/, "python.org"],
  ["Docker", /\bdocker\b/, "docker.com"],
  ["Node.js", /\bnode ?js\b/, "nodejs.org"],
  ["Next.js", /\bnext ?js\b/, "nextjs.org"],
];
