import { session } from "./session.js";

// Each synthetic session labels one forbidden pair. The third page in the
// first case forces real inference even after the repository veto is known.
export const conflicts = [
  session("repository-owners",
    ["Redis implementation", "github.com/alpha/redis", null, "alpha"],
    ["Redis implementation", "github.com/bravo/redis", null, "bravo"],
    ["Cache invalidation strategies", "third.test/guide", null]),
  session("repository-names",
    ["Docker tutorial", "gitlab.com/team/docker-one", null, "one"],
    ["Docker tutorial", "gitlab.com/team/docker-two", null, "two"]),
  session("development-intent",
    ["Example", "github.com/team/project", null, "one"],
    ["Projects", "gitlab.com/team/other", null, "two"]),
  session("named-projects",
    ["Project Falcon Redis deployment", "notes.test/redis", null, "falcon"],
    ["Project Juniper Redis deployment", "board.test/redis", null, "juniper"]),
  session("conflicting-names-in-one-repository",
    ["Project Cypress React dashboard", "github.com/team/react/issues/1", null, "cypress"],
    ["Project Jasmine React dashboard", "github.com/team/react/issues/2", null, "jasmine"]),
  session("conflicting-repositories-with-one-name",
    ["Project Falcon Redis backend", "github.com/one/redis", null, "one"],
    ["Project Falcon Redis backend", "github.com/two/redis", null, "two"]),
];

export const control = session("same-repository",
  ["Redis implementation", "github.com/alpha/redis", "setup", "alpha"],
  ["Redis implementation", "github.com/alpha/redis/tree/main", "setup", "alpha"]);
