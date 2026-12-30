// Mesmos tipos de .github/workflows/semantic-pr.yml. Não exige inglês.
export default {
  rules: {
    "type-enum": [2, "always", [
      "build", "chore", "ci", "docs", "feat", "fix", "perf", "refactor", "revert", "test",
    ]],
    "type-empty": [2, "never"],
    "subject-empty": [2, "never"],
  },
};
