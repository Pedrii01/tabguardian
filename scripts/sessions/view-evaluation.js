// Evaluation only. No page content from these sessions is used for calibration.
import { workspace } from "./view-fixtures.js";

export default [
  workspace("sensor", [
    ["Quick start", "circuits.test/1", "documentation", "Neraval sensor", "Wiring", "Connect the optical probe to collect dissolved oxygen readings.", "probe", "neraval", null, "reference"],
    ["Tutorial", "lab.test/page", "article", "Measuring oxygen in ponds", "Neraval probe", "Calibrate the dissolved oxygen sensor before sampling water.", "probe", "neraval", null, "learning"],
    ["Specifications", "store.test/products/1", "product", "Neraval oxygen probe", "Price", "", "buy", "neraval", null, "purchasing"],
    ["Review", "reviews.test/1", "article", "Comparing Neraval sensor prices", "", "Compare supplier costs, shipping and warranty before purchasing a probe.", "buy", "neraval", null, "comparison"],
    ["Overview", "home.test/", "dashboard", "", "", "", null, null, null, "administration"],
  ]),
  workspace("sound", [
    ["Introduction", "music.test/1", "article", "Temperament", "", "Equal temperament divides the octave into twelve evenly spaced semitones.", "tuning", "tuning"],
    ["Lesson", "theory.test/2", "article", "Pitch ratios", "", "Calculate equal tempered tuning frequencies for a twelve note octave.", "tuning", "tuning", null, "learning"],
    ["Introduction", "pets.test/3", "article", "Temperament", "", "Assess personality and sociability when adopting a rescue dog.", "adopt", "pets"],
    ["Guide", "animals.test/4", "article", "Shelter visits", "", "Choosing a dog for adoption requires watching its behavior with people.", "adopt", "pets"],
    ["Home", "portal.test/", "website", "", "", "", null, null],
  ]),
  workspace("separate-repos", [
    ["Build error", "github.com/one/marble/issues/8", "repository", "Marble build failure", "Compiler error", "", "build", "marble", "one", "debugging"],
    ["Configuration", "github.com/one/marble/tree/main", "repository", "Marble compiler configuration", "Build flags", "", "build", "marble", "one", "implementation"],
    ["Build error", "github.com/two/marble/issues/8", "repository", "Marble build failure", "Compiler error", "", "fix", "marble", "two", "debugging"],
    ["Configuration", "github.com/two/marble/tree/main", "repository", "Marble compiler configuration", "Build flags", "", "fix", "marble", "two", "implementation"],
    ["Home", "desk.test/", "dashboard", "", "", "", null, null, null, "administration"],
  ]),
  workspace("field-research", [
    ["Findings", "journal.test/a", "article", "Recovery after wildfire", "Seed banks", "Native seedlings emerge from buried seeds after woodland fires.", "regrowth", "fire", null, "research"],
    ["Study", "ecology.test/b", "article", "Forest regeneration", "", "Researchers count germination of soil seeds after a forest burn.", "regrowth", "fire", null, "research"],
    ["Overview", "travel.test/c", "article", "Forest trail itinerary", "", "Plan a walking holiday along the ridge between woodland campsites.", "hike", "travel", null, "planning"],
    ["Planning", "routes.test/d", "website", "Hiking itinerary", "Ridge campsites", "", "hike", "travel", null, "planning"],
    ["Overview", "portal.test/", "website", "", "", "", null, null],
  ]),
  workspace("cinema", [
    ["Trailer", "media.test/show", "video", "The Glass Quay", "Film preview", "", "film", "quay", null, "entertainment"],
    ["Soundtrack", "songs.test/x", "video", "Glass Quay film score", "Closing credits", "", "film", "quay", null, "entertainment"],
    ["Guide", "guide.test/1", "article", "The Glass Quay", "Ferry routes", "Plan the harbor crossing from the glass pier to the island.", "boat", "quay", null, "planning"],
    ["Schedule", "port.test/2", "website", "Island ferry", "Glass Quay departures", "", "boat", "quay", null, "planning"],
    ["Home", "desk.test/", "dashboard", "", "", "", null, null, null, "administration"],
  ]),
  workspace("workspaces", [
    ["Project Lantana API", "notes.test/lantana", "website", "Export records", "API setup", "", "export", "export", "lantana", "implementation"],
    ["Project Lantana backend", "code.test/lantana", "documentation", "CSV export", "Streaming rows", "", "export", "export", "lantana", "implementation"],
    ["Project Juniper API", "notes.test/juniper", "website", "Export records", "API setup", "", "other", "export", "juniper", "implementation"],
    ["Project Juniper backend", "code.test/juniper", "documentation", "CSV export", "Streaming rows", "", "other", "export", "juniper", "implementation"],
    ["Home", "office.test/", "dashboard", "", "", "", null, null, null, "administration"],
  ]),
];
