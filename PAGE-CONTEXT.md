# Local page understanding

Open **TabGuardian → Extension options** in Chrome. Add excluded hostnames, one per line, and save. Each hostname covers its subdomains. Choose an inactive tab and click **Check locally**. The check shows the page type and field counts. The exclusion list also applies to the optional [AutoGroup page analysis](SEMANTIC.md). Saving a site exclusion does not change ordinary AutoGroup metadata processing or favicon behavior.

## Analysis boundary

The async `readPage(api, store, tab, { signal, timeout })` entry point in `core/autogroup/extraction/page-context.js` takes a Chrome tab snapshot and a storage instance from `createStorage(api)`. Success returns `{ status: "ok", page }`. Other outcomes carry only a status. Treat missing fields as unknown. The optional subject-first planner consumes the returned fields alongside `extractContext(tab)` within the same request. Keep the raw page out of planner snapshots, journals, caches, telemetry and error reports.

Extraction runs only on an explicit local check or an opt-in AutoGroup run. The standalone check leaves groups unchanged. Existing HTTP/HTTPS host access and scripting permission allow a top-frame isolated-world read. The manifest registers an options page. No permissions were added.

## Privacy and lifetime

- Check normal window membership, placements, activity, permissions at injection time, user exclusions, URL and title. Skip incognito, protected, sensitive and grouped tabs. Fail closed if eligibility cannot be verified.
- The isolated reader checks the expected URL and sensitive document markers. It prunes editable controls, hidden regions, forms and common boilerplate. Dashboard output is title and type only. Canonical identity requires same-origin metadata and drops query and fragment. Public page metadata and canonical paths can still contain sensitive details. Site classification is heuristic. Exclude private sites before checking them.
- The text budget includes UTF-8 and JSON escaping. The configurable limits also bound traversal depth, elements and text nodes. Only article and documentation regions with sparse descriptive metadata qualify for a short introductory paragraph. Other pages use Tier 1. No frames, shadow trees, transcripts or additional pages are fetched.
- Compare two reads separated by 40 ms and pin the second to the original document ID. Recheck current tab state and exclusions around the reads. On cancellation or the default 2.5 second timeout, discard pending output. An already dispatched Chrome script may finish. No continuous observers or page caches are installed. A snapshot cannot detect future changes. Always read again for a later operation.

## Reproduction

Run `node --test tests/autogroup-extraction.test.js` for mocked permission, activity, cancellation and invalidation checks. After `npm run build`, set `CHROME_BIN` to a Chrome for Testing executable and run `node scripts/benchmark-extraction.js`. The benchmark launches a temporary profile, blocks DNS, serves synthetic documents through Chrome DevTools Protocol interception and deletes only its own profile on completion.

The benchmark checks selected expected fields, maximum serialized page bytes, deliberately planted leakage markers, sensitive and excluded cases, the options UI and an in-place heading change between reads. Reported times include tab and storage checks, two script calls and the stability wait. Synthetic pages cannot establish general extraction accuracy, privacy coverage or performance on large live applications.
