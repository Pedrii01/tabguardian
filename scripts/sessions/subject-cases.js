import { workspace } from "./view-fixtures.js";

export default [
  workspace("deployment", [
    ["Redis deployment", "github.com/team/atlas/issues/31", "repository", "Redis failover deployment", "Replica health", "", "failover", "redis", "atlas"],
    ["Redis configuration", "github.com/team/atlas/tree/main", "repository", "Redis replica failover", "Deployment configuration", "", "failover", "redis", "atlas"],
    ["Redis integration", "github.com/team/atlas/blob/main/setup", "repository", "Redis failover setup", "Replica configuration", "", "failover", "redis", "atlas"],
    ["Redis deployment", "github.com/other/atlas/issues/31", "repository", "Redis failover deployment", "Replica health", "", null, "redis", "other"],
    ["Redis documentation", "redis.io/docs/latest/", "documentation", "Redis failover", "Replica configuration", "", null, "redis"],
    ["Redis research", "journal.test/study", "article", "Redis failover research", "Replica health", "", null, "redis"],
  ]),
  workspace("different-issues", [
    ["Redis deployment", "github.com/team/atlas/issues/14", "repository", "Redis deployment", "Startup failure", "", null, "redis", "atlas"],
    ["Redis deployment", "github.com/team/atlas/issues/45", "repository", "Redis deployment", "Health checks", "", null, "redis", "atlas"],
  ]),
  workspace("research", [
    ["Redis performance", "journal.test/study", "article", "Research on Redis latency", "Study findings", "", null, "redis"],
    ["Redis performance", "dev.test/setup", "documentation", "Redis latency configuration", "Implementation", "", null, "redis"],
  ]),
  workspace("spectrometry", [
    ["Quick start", "lab.test/docs", "documentation", "Orvellan spectrometer", "Wavelength calibration", "", "calibration", "optics"],
    ["First lesson", "science.test/tutorial", "article", "Calibrating the Orvellan spectrometer", "Wavelength reference", "", "calibration", "optics"],
    ["Quick start", "machines.test/docs", "documentation", "Welding supplies", "Safety equipment", "", null, "metal"],
  ]),
];
