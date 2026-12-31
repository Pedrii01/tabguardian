// Synthetic holdout. Titles, addresses and optional page evidence are
// planner inputs. Task labels and project annotations are evaluation only.
import { workspace } from "./view-fixtures.js";

function study(id, rows) {
  return workspace(id, rows.map(([title,url,label,heading=title,type="article",project,summary=""]) =>
    [title,url,type,heading,"",summary,label,null,project]));
}
const windows = study("parallel workspaces", [
  ["Phasors explained","ee.test/ac","left"],
  ["Phasors worked example","lab.test/practice","left"],
  ["Phasors explained","ee.test/ac","right"],
  ["Phasors worked example","lab.test/practice","right"],
  ["Phasors explained","ee.test/ac",null],
]);
windows.input.tabs.forEach((tab,i) => tab.windowId = 1 + Math.floor(i/2));

export default [
  study("graphics research", [
    ["Ray tracing explained","school.test/light","rays"],
    ["Ray tracing tutorial","graphics.test/render","rays"],
    ["GPU prices this month","market.test/gpus",null],
    ["Ray diagram for a concave lens","optics.test/lesson",null],
  ]),
  study("astronomy lecture", [
    ["Exoplanets explanation","observatory.test/reading","planet"],
    ["Exoplanets tutorial","astro.test/unit-4","planet"],
    ["Searching for planets beyond our solar system","lab.test/videos/82","planet",undefined,"video"],
    ["Orbits of artificial satellites","space.test/orbit",null],
  ]),
  study("engineering maths", [
    ["Fourier transform theory","signals.test/unit/8","fourier"],
    ["Fast Fourier transform example","dsp.test/radix","fourier"],
    ["Laplace transform exercises","math.test/12",null],
    ["Transform layers in Photoshop","art.test/layers",null],
  ]),
  study("service migration", [
    ["PostgreSQL documentation","postgresql.org/docs/current","migration","PostgreSQL","documentation"],
    ["Configuring PostgreSQL","admin.test/guide","migration"],
    ["PostgreSQL careers","jobs.test/openings",null],
    ["Salary by city","compare.test/pay",null],
  ]),
  study("shared dependency", [
    ["Redis integration","github.com/port/queue/issues/57","queue","Redis stream consumer","repository","port"],
    ["Redis configuration","github.com/port/queue/tree/main","queue","Redis stream consumer","repository","port"],
    ["Redis integration","github.com/farm/queue/issues/57",null,"Redis stream consumer","repository","farm"],
    ["Redis error","github.com/port/queue/issues/91",null,"Disk capacity","repository","port"],
  ]),
  study("separate assignments", [
    ["Project Linden: React dashboard","boards.test/linden","dash","Reaction times chart","website","linden"],
    ["Project Linden: API integration","backend.test/routes","dash","Reaction times chart","website","linden"],
    ["Project Marigold: React dashboard","boards.test/marigold",null,"Reaction times chart","website","marigold"],
  ]),
  study("short titles", [
    ["Start","lab.test/42","sensor","Calibrating a fluxgate magnetometer","documentation"],
    ["Overview","electro.test/chapter","sensor","Fluxgate magnetometer calibration","article"],
    ["Overview","north.test/chapter",null,"Polar hiking routes"],
    ["Welcome","public.test/",null],
  ]),
  study("economics", [
    ["Elasticity explanation","econ.test/unit","prices"],
    ["Price elasticity worked example","college.test/calculate","prices"],
    ["Elastic deformation of metals","materials.test/stretch",null],
    ["Bond yields this week","economy.test/rates",null],
  ]),
  study("confusable lessons", [
    ["Cell biology explanation","academy.test/a",null],
    ["Marine biology tutorial","ocean.test/b",null],
    ["Database normalization tutorial","schema.test/normal",null],
    ["Audio normalization example","studio.test/levels",null],
  ]),
  study("unrelated browsing", [
    ["Bicycle repairs","road.test/repair",null],
    ["Pasta tutorial","meals.test/making",null],
    ["Event tickets","events.test/seat",null],
    ["Cat adoption guide","rescue.test/shelter",null],
    ["Dashboard","workspace.test/",null],
  ]),
  study("public speaking", [
    ["Rhetoric explained","speech.test/start","speech"],
    ["Rhetoric examples","literature.test/rules","speech"],
    ["Concert review","music.test/tour",null],
    ["Social media analytics","metrics.test/channels",null],
  ]),
  study("networking lab", [
    ["TCP congestion control","protocols.test/transport","tcp"],
    ["Understanding TCP congestion control","video.test/episode","tcp",undefined,"video"],
    ["Traffic jams on city roads","metro.test/commute",null],
    ["Remote procedure calls","rpc.test/docs",null],
  ]),
  study("troubleshooting", [
    ["Address conflict EADDRINUSE","github.com/grove/relay/issues/7","bind","Socket error EADDRINUSE","repository","grove"],
    ["Fix EADDRINUSE","forum.test/replies","bind","Socket error EADDRINUSE","article"],
    ["DNS lookup failure","help.test/dns",null],
  ]),
  study("different terminology", [
    ["Plate tectonics explanation","science.test/crust","geology"],
    ["Continental drift tutorial","earth.test/plates","geology"],
    ["Map projections","maps.test/poles",null],
    ["Ocean currents","ocean.test/climate",null],
  ]),
  study("leisure and platforms", [
    ["Instagram","instagram.com/","social"],
    ["Facebook","facebook.com/","social"],
    ["Reddit","reddit.com/","social"],
    ["Weekend baking","home.test/bread",null],
  ]),
  windows,
];
