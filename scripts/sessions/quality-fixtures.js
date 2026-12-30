import { workspace } from "./view-fixtures.js";

// Labels describe the user's intended work, never a feature supplied to the graph.
// Each typed probe specifies an independently checkable fact, not a full type set.
export function scenario(id, rows, probes = []) {
  return { ...workspace(id, rows), probes };
}

export const development = [
  scenario("same-repo-two-goals", [
    ["Project Cedar: checkout failure", "github.com/org/cedar/issues/91", "repository", "Expired cart", "Trace", "", "cart", "store", "cedar"],
    ["Shopping cart expiry", "github.com/org/cedar/issues/91#issuecomment-19", "repository", "Expiry on refresh", "Reproduction", "", "cart", "store", "cedar"],
    ["Project Cedar: release artwork", "github.com/org/cedar/tree/main/art", "repository", "New icons", "Exports", "", null, "brand", "cedar"],
    ["Project Cedar: repair VAT rounding", "github.com/org/cedar/issues/92", "repository", "Tax rounding bug", "Tests", "", null, "tax", "cedar"],
  ], [["1/2","SAME_TASK",true],["1/4","SAME_TASK",false],["1/3","SAME_PROJECT",true]]),
  scenario("overloaded-keywords", [
    ["Pipeline corrosion report", "water.test/safety", "article", "Inspecting steel pipes", "Damage", "Coatings help protect metal from moisture.", "water"],
    ["Water pipeline corrosion", "civil.test/water", "article", "Metal loss", "Coatings", "Inspect tunnels for signs of rust and cracks.", "water"],
    ["Pipeline build failure", "ci.test/jobs/4", "dashboard", "Failed tests", "", "", null],
    ["Pipeline sales forecast", "crm.test/report", "dashboard", "Sales this quarter", "", "", null],
  ]),
];

export const calibration = [
  scenario("two-searches", [
    ["Rust ownership lesson", "rust-lang.org/book/ownership", "documentation", "Understanding ownership", "Borrowing", "", "study"],
    ["Rust borrowing tutorial", "academy.test/borrow", "article", "Mutable references", "Ownership", "A reference lets you borrow a value without moving it.", "study"],
    ["Rust job openings", "work.test/rust", "website", "Systems engineer", "Apply", "", null],
    ["Rust prevention", "garden.test/tools", "article", "Oil garden tools", "Storage", "", null],
  ]),
  scenario("independent-caches", [
    ["Redis TTL regression", "github.com/alpha/frost/issues/3", "repository", "Cache entries never expire", "Steps", "", "ttl", "redis", "alpha"],
    ["Redis key timeout", "github.com/alpha/frost/issues/3#comment", "repository", "Key expiry", "Trace", "", "ttl", "redis", "alpha"],
    ["Redis TTL regression", "github.com/beta/frost/issues/3", "repository", "Expire after write", "Test", "", null, "redis", "beta"],
    ["Redis guide", "redis.io/docs/", "documentation", "Redis data types", "Strings", "", null],
  ], [["1/2","SAME_TASK",true],["1/3","CONTRADICTORY",true],["1/3","SAME_PROJECT",false]]),
];
