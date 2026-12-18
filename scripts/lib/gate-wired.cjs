#!/usr/bin/env node
/**
 * Shared build-wiring check helper for retained gates.
 *
 * Returns true if `buildCmd` invokes `scripts/run-checks.cjs` AND
 * `scripts/run-checks.cjs` registers `gateFilename`.
 */
const fs = require("fs");
const path = require("path");

function isWiredViaRunner(buildCmd, gateFilename) {
  if (!String(buildCmd || "").includes("scripts/run-checks.cjs")) return false;
  try {
    const runner = fs.readFileSync(path.join(__dirname, "..", "run-checks.cjs"), "utf8");
    return runner.includes(gateFilename);
  } catch {
    return false;
  }
}

module.exports = { isWiredViaRunner };
