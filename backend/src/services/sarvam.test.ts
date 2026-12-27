import assert from "node:assert/strict";
import test from "node:test";
import type { Bill } from "../types.js";
import {
  buildExpenseSummary,
  buildFallbackAnalysis,
  getSampleBill,
  parseBillJsonWithZod,
} from "./sarvam.js";

test("buildExpenseSummary handles empty bill list cleanly", () => {
  const res = buildExpenseSummary([]);
  assert.equal(res.totalAmount, 0);
  assert.equal(res.count, 0);
  assert.match(res.summaryText, /koi bill add nahi hua/i);
});

test("buildExpenseSummary computes exact INR total and soonest due action", () => {
  const bills: Bill[] = [
    getSampleBill("electricity"),
    getSampleBill("grocery"),
    getSampleBill("pharmacy"),
  ];
  const res = buildExpenseSummary(bills);

  assert.equal(res.totalAmount, 6130);
  assert.equal(res.count, 3);
  assert.match(res.summaryText, /6,130 rupaye/);
  assert.match(res.summaryText, /UP Electricity Board/);
  assert.match(res.summaryText, /2027-01-05/);
  assert.match(res.summaryText, /210 rupaye late fee/);
});

test("getSampleBill returns structured payloads for all 3 samples", () => {
  const elec = getSampleBill("electricity");
  const groc = getSampleBill("grocery");
  const pharm = getSampleBill("pharmacy");

  assert.equal(elec.amount, 4200);
  assert.equal(elec.category, "Utility");
  assert.equal(groc.amount, 1250);
  assert.equal(groc.category, "Grocery");
  assert.equal(pharm.amount, 680);
  assert.equal(pharm.category, "Medical");
});

test("parseBillJsonWithZod parses valid fenced JSON and normalizes category/dueDate", () => {
  const fallback = buildFallbackAnalysis("JioFiber Rs. 999");
  const raw = `\`\`\`json
  {
    "merchant": "JioFiber",
    "item": "Broadband 150Mbps",
    "category": "utility",
    "amount": "999",
    "previousArrears": null,
    "currentCharges": 999,
    "dueDate": "2027-01-10",
    "latePenalty": "₹100 late fee",
    "hindiLine": "JioFiber ka bill 999 rupaye hai."
  }
  \`\`\``;

  const parsed = parseBillJsonWithZod(raw, fallback);
  assert.equal(parsed.merchant, "JioFiber");
  assert.equal(parsed.category, "Utility");
  assert.equal(parsed.amount, 999);
  assert.equal(parsed.dueDate, "2027-01-10");
});

test("parseBillJsonWithZod throws on malformed JSON so caller falls back safely", () => {
  const fallback = buildFallbackAnalysis("Electricity Rs. 1500");
  assert.throws(() => parseBillJsonWithZod("{bad json", fallback));
});
