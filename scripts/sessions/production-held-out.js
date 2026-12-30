// Synthetic holdout authored after the production changes. Task keys and
// project labels stay outside input and snapshots. Never calibrate here.
import { workspace } from "./view-fixtures.js";

const sample = (id, rows) => workspace(id, rows.map(([title, url, type, heading, intro, task, project]) =>
  [title, url, type, heading, "", intro, task, null, project]));
const windows = sample("windows", [1,1,2,2,3].map((w,i) =>
  ["Python tutorial", "academy.test/python/"+i, "article", "Python loops", "Iterate over a list.", w === 3 ? null : "loops"+w]));
windows.input.tabs.forEach((t,i) => t.windowId = [1,1,2,2,3][i]);
const missing = sample("missing", [
  ["Index", "materials.test/a", "article", "Oxidation of copper", "", "oxidation"],
  ["Lecture notes", "chemist.test/2", "article", "Copper oxidation", "", "oxidation"],
]);
missing.snapshots[1] = { status:"unavailable" };

export default [
  sample("runtime", [
    ["Node.js — Run JavaScript Everywhere","nodejs.org/","website","Run JavaScript Everywhere","Explore the Node.js runtime.", "runtime"],
    ["Node.js basics","training.test/nodejs/start","article","Understanding Node.js","A first server in JavaScript.", "runtime"],
    ["Node.js - Simple English Wikipedia","simple.wikipedia.org/wiki/Node.js","article","Node.js","A runtime environment for JavaScript.", "runtime"],
  ]),
  sample("different-work", [
    ["Kubernetes tutorial","lessons.test/k8s","article","Kubernetes for beginners","Learn pods and services.",null],
    ["Kubernetes deployment","ops.test/deployment","documentation","Rolling upgrades","Deploy a production replica set.",null],
    ["Kubernetes developer openings","employer.test/work","website","Open positions","Platform engineering roles.",null],
  ]),
  sample("projects", [
    ["Docker configuration","github.com/north/harbor/issues/77","repository","Docker registry mirror","Configure the registry mirror.", "mirror","north"],
    ["Docker setup","github.com/north/harbor/blob/main/docker","repository","Docker registry mirror","Registry mirror setup.", "mirror","north"],
    ["Docker configuration","github.com/south/harbor/issues/77","repository","Docker registry mirror","Configure the registry mirror.",null,"south"],
    ["Docker configuration","github.com/north/harbor/issues/92","repository","Container limits","Apply CPU budgets.",null,"north"],
  ]),
  sample("implementation", [
    ["PostgreSQL integration","github.com/delta/backend/issues/19","repository","PostgreSQL logical replication","Implement logical replication slots for streaming.", "stream","delta"],
    ["Logical decoding","postgresql.org/docs/current/logicaldecoding.html","documentation","Logical replication slots","Streaming changes from PostgreSQL.", "stream"],
    ["Overview","library.test/docs","documentation","Getting started","Introduction and examples.",null],
  ]),
  sample("debug", [
    ["ERR_HTTP_HEADERS_SENT error","github.com/acme/proxy/issues/82","repository","Response already sent","Fix duplicate response headers.", "headers","proxy"],
    ["Cannot set headers after they are sent","forum.test/questions/8142","article","Fix ERR_HTTP_HEADERS_SENT","Prevent writing twice to the response.", "headers"],
    ["Errors","nodejs.org/api/errors.html","documentation","ERR_HTTP_HEADERS_SENT","Headers sent twice.", "headers"],
  ]),
  sample("boilerplate", [
    ["Quick start","atlas.test/docs","documentation","Getting started","Prepare a hiking map.",null],
    ["Quick start","maps.test/docs","documentation","Getting started","Map network drives.",null],
    ["Map tutorial","js.test/map","article","Map objects","Store key value pairs.",null],
  ]),
  sample("paraphrase", [
    ["Cold proofing","bread.test/overnight","article","Refrigerating shaped loaves","Slow fermentation overnight before baking sourdough.", "bread"],
    ["Retarding dough","baker.test/ferment","article","Overnight sourdough","Chilling bread dough delays fermentation for better flavour.", "bread"],
    ["Yeast cultures","lab.test/process","article","Microbial growth","Measuring growth in a petri dish.",null],
  ]),
  sample("sections", [
    ["Docker documentation","docs.docker.com/build/cache/","documentation","Build cache invalidation","Rebuild image layers.",null],
    ["Docker documentation","docs.docker.com/engine/network/","documentation","Bridge networking","Connect containers to virtual networks.",null],
  ]),
  windows, missing,
];
