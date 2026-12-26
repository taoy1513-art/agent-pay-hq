// Agent Pay HQ — pure planning logic (no network, no keys).
// Shared by the browser app (app.js) and the Node test suite (test.mjs).

export const AGENTS = [
  { id: "captain", name: "Captain", role: "Orchestrator / treasury", emoji: "🧭",
    keywords: ["plan", "coordinate", "launch", "manage", "strategy", "roadmap"] },
  { id: "scout", name: "Scout", role: "Research", emoji: "🔭",
    keywords: ["research", "market", "competitor", "survey", "find", "compare", "trend", "user"] },
  { id: "forge", name: "Forge", role: "Engineering", emoji: "🛠️",
    keywords: ["build", "code", "app", "api", "bug", "deploy", "website", "bot", "automate", "software"] },
  { id: "pixel", name: "Pixel", role: "Design & content", emoji: "🎨",
    keywords: ["design", "logo", "brand", "video", "write", "content", "landing", "ui", "poster"] },
  { id: "ledger", name: "Ledger", role: "Data & finance", emoji: "📊",
    keywords: ["data", "budget", "price", "finance", "report", "analytics", "cost", "forecast", "sales"] },
  { id: "shield", name: "Shield", role: "Risk & review", emoji: "🛡️",
    keywords: ["risk", "security", "review", "audit", "legal", "compliance", "check", "safe"] },
];

export const MAX_PAYROLL_XLM = 500; // Shield guardrail for a single demo payroll
export const MIN_PAYMENT_XLM = 0.0000001; // 1 stroop

/** Score every specialist against a task description. Captain & Shield always join. */
export function routeTask(task) {
  const text = ` ${String(task || "").toLowerCase()} `;
  const scored = AGENTS.map((a) => {
    let score = 0;
    for (const k of a.keywords) if (text.includes(k)) score += 2;
    if (a.id === "captain") score += 2; // coordination is always paid work
    if (a.id === "shield") score += 1;  // review is never optional
    return { ...a, score };
  });
  const specialists = scored.filter((a) => !["captain", "shield"].includes(a.id));
  if (specialists.every((a) => a.score === 0)) {
    // No keyword hit: default to a research + build crew instead of paying nobody.
    for (const a of scored) if (["scout", "forge"].includes(a.id)) a.score = 2;
  }
  return scored.filter((a) => a.score > 0).sort((x, y) => y.score - x.score);
}

/** Split a budget across routed agents, proportional to score, exact to the stroop. */
export function splitBudget(routed, budgetXlm) {
  const budget = Number(budgetXlm);
  const units = Math.round(budget * 1e7);
  if (!routed.length || !Number.isSafeInteger(units) || units < routed.length || budget > MAX_PAYROLL_XLM || Math.abs(budget * 1e7 - units) > 1e-5) return [];
  const totalScore = routed.reduce((s, a) => s + a.score, 0);
  let assigned = 0;
  return routed.map((a, i) => {
    let amount;
    if (i === routed.length - 1) {
      amount = units - assigned; // last agent absorbs rounding
    } else {
      amount = Math.max(1, Math.floor(units * a.score / totalScore));
      amount = Math.min(amount, units - assigned - (routed.length - i - 1));
      assigned += amount;
    }
    return { ...a, amount: (amount / 1e7).toFixed(7) };
  }).filter((a) => Number(a.amount) >= MIN_PAYMENT_XLM);
}

/** Shield's pre-flight checks. Returns a list of blocking problems (empty = go). */
export function validatePayroll(plan, budgetXlm, treasuryBalanceXlm) {
  const problems = [];
  const budget = Number(budgetXlm);
  if (!plan.length) problems.push("No valid split — check task, budget precision and amount per agent.");
  if (!Number.isFinite(budget) || !(budget > 0)) problems.push("Budget must be greater than 0 XLM.");
  if (budget > MAX_PAYROLL_XLM) problems.push(`Budget exceeds the ${MAX_PAYROLL_XLM} XLM demo guardrail.`);
  const units = Math.round(budget * 1e7);
  const total = plan.reduce((s, a) => s + Math.round(Number(a.amount) * 1e7), 0);
  if (plan.length && (total !== units || Math.abs(budget * 1e7 - units) > 1e-5)) problems.push("Split does not add up to the budget.");
  if (treasuryBalanceXlm != null && budget > Number(treasuryBalanceXlm) - 1) {
    problems.push("Treasury balance too low (keep ≥1 XLM reserve for fees/base reserve).");
  }
  return problems;
}

/** Short, memo-safe job id (Stellar text memos are capped at 28 bytes). */
export function jobMemo(task, now = Date.now()) {
  const slug = String(task || "job").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 14) || "job";
  return `APHQ:${slug}:${String(now).slice(-6)}`.slice(0, 28);
}

export function shortKey(pk) {
  return pk ? `${pk.slice(0, 6)}…${pk.slice(-6)}` : "—";
}
