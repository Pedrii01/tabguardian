// Synthetic held-out sessions. One user's intended outcome is the task label.
// Each probe tests one fact. Unknown or unannotated facts remain unscored.
import { scenario } from "./quality-fixtures.js";

export default [
  scenario("learn-typescript", [
    ["TypeScript narrowing", "typescriptlang.org/docs/handbook/2/narrowing.html", "documentation", "Narrowing", "Type predicates", "Use a runtime check to refine a union of possible types.", "lesson", "typescript", "study"],
    ["Working with type guards", "workshop.test/ts/guards", "article", "TypeScript type guards", "Discriminated unions", "Follow the exercises on narrowing an API result before rendering it.", "lesson", "typescript", "study"],
    ["TypeScript compiler options", "typescriptlang.org/tsconfig", "documentation", "TSConfig reference", "Module resolution", "Configure the build to resolve imports from a monorepo.", null, "typescript", "work"],
    ["TypeScript engineer openings", "jobs.test/typescript", "website", "Front end engineer", "Apply now", "", null, "typescript", "search"],
  ], [["1/3","SAME_TOPIC",true],["1/4","SAME_PROJECT",false]]),
  scenario("research-urban-noise", [
    ["Traffic noise at night", "journal.test/articles/3281", "article", "Road noise and sleep", "Methods", "Nightly sound measurements were compared with reported sleep interruptions.", "paper"],
    ["Effects of environmental noise", "agency.test/noise/effects", "article", "Sleep disturbance", "Exposure estimates", "A review of nocturnal traffic exposure in large cities.", "paper"],
    ["Noise maps", "data.test/city/layers", "website", "Road traffic sound levels", "Download night estimates", "", "paper"],
    ["Noise cancellation headphones review", "audio.test/noise", "product", "Best wireless headphones", "Flight test", "", null],
  ]),
  scenario("debug-build", [
    ["Vite build fails on Linux", "github.com/studio/spool/issues/82", "repository", "Case mismatch on import", "Stack trace", "", "linux", "vite", "spool"],
    ["Import paths break CI", "github.com/studio/spool/issues/82#issuecomment-137", "repository", "Rename tracked file", "Test result", "", "linux", "git", "spool"],
    ["git mv", "git-scm.com/docs/git-mv", "documentation", "Move or rename a file", "Case changes", "Update the index when correcting mixed-case paths on a Mac.", "linux", "git", "spool"],
    ["Vite build fails on Linux", "github.com/studio/spool/issues/103", "repository", "Out of memory", "Heap dump", "", null, "vite", "spool"],
  ], [["1/2","SAME_TASK",true],["1/4","SAME_PROJECT",true],["1/4","SAME_TASK",false],["1/4","CONTRADICTORY",true]]),
  scenario("parallel-projects", [
    ["Project Sable: Redis memory limit", "github.com/lab/sable/issues/41", "repository", "Evictions at peak", "Memory policy", "", "memory", "redis", "sable"],
    ["Project Rowan: Redis memory limit", "github.com/lab/rowan/issues/41", "repository", "Increase limit in staging", "Budget", "", "budget", "redis", "rowan"],
    ["Project Sable: cache deployment", "notes.test/sable/cache", "article", "Replica sizing", "Measure evictions", "Reduce memory pressure during the overnight import job.", "memory", "redis", "sable"],
    ["Project Rowan: capacity planning", "notes.test/rowan/plan", "article", "Budget approval", "Staging costs", "Estimate the memory charge for our staging environment.", "budget", "redis", "rowan"],
    ["Redis documentation", "redis.io/docs/latest", "documentation", "Redis documentation", "Get started", "Find the commands and examples for your preferred client.", null],
  ], [["1/2","CONTRADICTORY",true],["1/2","SAME_TASK",false],["1/3","SAME_PROJECT",true],["1/5","SAME_PROJECT",false]]),
  scenario("compare-hosting", [
    ["Fly machines pricing", "fly.io/docs/about/pricing", "documentation", "Compute costs", "Regions", "Estimate the monthly spend for one small application.", "host"],
    ["Render pricing", "render.com/pricing", "product", "Web services", "Instance types", "", "host"],
    ["Where to run a side project?", "forum.test/hosting/alternatives", "article", "Render vs Fly", "Free tier", "The comparison includes outbound traffic charges and disk costs.", "host"],
    ["Render a transparent background", "graphics.test/tutorial/render", "article", "Alpha channel", "Output settings", "Export an image sequence for compositing in another editor.", null],
  ]),
  scenario("shop-bike-lights", [
    ["Ridge 600 front light review", "cycling.test/reviews/ridge-600", "article", "Night ride test", "Beam pattern", "The front light covered the whole trail for three hours.", "light"],
    ["Ridge 600 specifications", "maker.test/lights/ridge-600", "product", "Front bicycle light", "Run time", "", "light"],
    ["Beacon 500 vs Ridge 600", "shop.test/compare/front", "product", "Compare bike headlights", "Price and battery", "", "light"],
    ["Ridge trail conditions", "cycling.test/routes/ridge", "article", "Trail closure", "Diversion", "Bridge repairs block the descent until next month.", null],
  ], [["1/2","COMPLEMENTARY_WORKFLOW",true],["1/4","SAME_TASK",false]]),
  scenario("docs-and-implementation", [
    ["Streaming CSV export", "github.com/bay/ledger/pull/78", "repository", "Stream records", "Memory limit", "", "export", "csv", "ledger"],
    ["Streams API", "developer.mozilla.org/en-US/docs/Web/API/Streams_API", "documentation", "Writable streams", "Backpressure", "Avoid buffering the whole file when a client reads slowly.", "export", "streams", "ledger"],
    ["CSV export configuration", "notes.test/ledger/exports", "article", "Large reports", "Download batches", "Replace cached report downloads with a streaming response.", "export", "csv", "ledger"],
    ["CSV export configuration", "github.com/ivy/payroll/issues/11", "repository", "Spreadsheet encoding", "Delimiter", "", null, "csv", "payroll"],
  ], [["1/4","SAME_PROJECT",false],["1/4","CONTRADICTORY",true]]),
  scenario("database-incident", [
    ["PostgreSQL deadlock detected", "github.com/crest/orders/issues/74", "repository", "Checkout stalls", "Transaction log", "", "locks", "database", "orders"],
    ["Explicit locking", "postgresql.org/docs/current/explicit-locking.html", "documentation", "Deadlocks", "Lock acquisition order", "Applications should acquire locks on multiple objects in the same order.", "locks", "database", "orders"],
    ["Why can two updates block each other?", "dba.stackexchange.com/questions/123/updates", "article", "Concurrent updates", "Ordering rows", "Both transactions are waiting for locks held by the other transaction.", "locks", "database", "orders"],
    ["PostgreSQL backup tutorial", "postgresql.org/docs/current/backup.html", "documentation", "Backup and restore", "SQL dump", "Schedule a nightly dump before the server migration.", null, "database", "migration"],
  ], [["2/4","SAME_PROJECT",false]]),
  scenario("keyword-collisions", [
    ["Spring boot repair", "boots.test/repair", "article", "Waterproof walking boots", "Sole glue", "Reseal a loose rubber sole before the spring walking season.", "repair"],
    ["Repair hiking boots", "hiking.test/gear/boots", "article", "Reattach loose soles", "Clamps", "Allow the adhesive to cure overnight before hiking.", "repair"],
    ["Spring Boot startup failure", "server.test/spring/boot", "article", "Bean creation exception", "Configuration", "Check the Java classpath before deploying the server.", null],
    ["Spring planting calendar", "garden.test/spring", "website", "First frost dates", "Sowing", "", null],
  ]),
  scenario("switch-activities", [
    ["Portland train tickets", "rail.test/portland", "product", "Return journey", "Departure", "", "trip", "rail", "trip"],
    ["Project Walnut: release checklist", "board.test/walnut/release", "dashboard", "Tag version", "Rollout", "", "release", "release", "walnut"],
    ["Station to convention center", "maps.test/portland/walk", "website", "Walking route from Union Station", "Arrival", "", "trip", "walk", "trip"],
    ["Project Walnut: Docker deployment", "github.com/team/walnut/actions", "repository", "Publish image", "Release tag", "", "release", "docker", "walnut"],
    ["Portland concert tickets", "gig.test/portland", "product", "Summer concerts", "Seats", "", null, "music", "concert"],
  ], [["2/4","SAME_PROJECT",true],["1/5","SAME_TASK",false]]),
];
