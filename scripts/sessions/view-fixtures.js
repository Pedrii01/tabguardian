import { session } from "./session.js";

// Stage 1 shaped synthetic snapshots. Columns after the introductory sample
// are evaluation-only task, subject, project and expected purpose labels.
export function workspace(id, rows) {
  const sample = session(id, ...rows.map(([title, url, , , , , task, , project]) => [title, url, task, project]));
  const snapshots = rows.map(([title, , type, heading, subtitle, introduction]) => ({
    status: "ok", page: { title, type, heading, headings: subtitle ? [subtitle] : [], introduction },
  }));
  return { ...sample, snapshots, subjects: rows.map(row => row[7]), purposes: rows.map(row => row[9]) };
}

export const calibration = [
  workspace("calibration-pottery", [
    ["Overview", "craft.test/start", "article", "Coil building", "Clay vessels", "Roll clay into ropes to form a pot without a wheel.", "pot", "clay", null, null],
    ["Lesson", "school.test/1", "article", "Handmade pottery", "Joining coils", "Stack and blend clay coils by hand to make bowls.", "pot", "clay", null, "learning"],
    ["Guide", "sport.test/home", "article", "Bowling", "", "Practice rolling a ball into the pins at the end of the lane.", null, "sport"],
    ["Home", "portal.test/", "dashboard", "", "", "", null, null, null, "administration"],
  ]),
];
