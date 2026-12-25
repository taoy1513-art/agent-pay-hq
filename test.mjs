// Offline unit tests for the planning logic. Run: node test.mjs
import assert from "node:assert";
import { routeTask, splitBudget, validatePayroll, jobMemo } from "./core.js";

let n = 0; const ok = (name, fn) => { fn(); console.log(`ok ${++n} - ${name}`); };

ok("routes a build+research job to Forge, Scout, Captain, Shield", () => {
  const ids = routeTask("Research the market and build an app").map((a) => a.id);
  for (const id of ["forge", "scout", "captain", "shield"]) assert.ok(ids.includes(id), id);
});
ok("keyword-free task still gets a default crew", () => {
  const ids = routeTask("do the thing").map((a) => a.id);
  assert.ok(ids.includes("scout") && ids.includes("forge"));
});
ok("split adds up exactly to the budget, to the stroop", () => {
  const plan = splitBudget(routeTask("design a logo, write content, audit the budget report"), 100);
  const total = plan.reduce((s, a) => s + Number(a.amount), 0);
  assert.ok(Math.abs(total - 100) < 1e-9, `total=${total}`);
  assert.ok(plan.every((a) => /^\d+\.\d{7}$/.test(a.amount)));
});
ok("Shield blocks over-cap and under-funded payrolls", () => {
  const plan = splitBudget(routeTask("build an app"), 600);
  assert.ok(validatePayroll(plan, 600, 10000).some((p) => p.includes("guardrail")));
  const plan2 = splitBudget(routeTask("build an app"), 50);
  assert.ok(validatePayroll(plan2, 50, 40).some((p) => p.includes("too low")));
  assert.deepEqual(validatePayroll(plan2, 50, 10000), []);
});
ok("memo fits Stellar's 28-byte text limit", () => {
  assert.ok(jobMemo("A very long task description that goes on and on!!!").length <= 28);
});
console.log(`\n${n} tests passed`);
