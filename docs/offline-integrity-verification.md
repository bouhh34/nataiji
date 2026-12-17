# Offline data integrity, reporting and performance

Baseline: `2801f6c86d8de0583855c080521878b1a8036d6c`. Target branch: `fix/offline-data-integrity-performance`. Tests used synthetic accounts, browser profiles and databases on loopback. Production data and deployment were out of scope.

## Data handling

- The professor roster endpoint applies row changes under a PostgreSQL lock. It verifies the original pupil for edits, checks NNS and call number when changed, accepts separate pupils with the same name, and returns the committed pupil identities and count. Retrying an already applied creation with its original stable ID does not insert a duplicate. An explicit conflict keeps the local operation for review.
- Whole-profile writes use a revision computed from the roster, assignments and settings. Changes to grades use a separate comparison. Versioned writes that omit pupils require a matching explicit removal; versioned writes cannot remove a class or reassign an existing subject through the snapshot endpoint. Older clients keep their read and additive write paths. For versionless writes the server retains existing class and pupil records and assignment membership. An older client uses the current web bundle for roster edits and explicit removals.
- The professor and school interfaces queue pupil changes locally by account. The school outbox also partitions by institution and active shared grant. It keeps rows or imports until the server acknowledges matching stable IDs. Synchronization is gated on the account and the network. The professor grade journal persists keyed rows and reads changes from other tabs. Separate fields of a pupil's grade can be edited independently. Competing edits to the same field on the same device remain last-write-wins locally, while the server checks the expected grade across devices. The outbox uses browser storage and surfaces a failure when a write cannot commit. Local storage eviction or device loss can remove entries that never reached the server.
- Existing school student IDs already in use are retained on current-client edits, including an NNS change. The legacy API path still handles a client that expects the historical NNS key. Cloud OCR requires connectivity. Reviewed or pasted rows can be queued for later submission.
- Attendance filtering is driven by explicit exam absence. Numeric zero stays rankable and missing grades are not graded zero. The annual visibility policy keeps available earlier-term results. The professor can calculate own and individual reports offline from local data; the collective report uses its last verified snapshot when available and labels it as such. A collective report needs at least one successful online load for that period.

## Verification results

| Check | Result |
| --- | --- |
| Node 22 release gate | `npm run release:check` covers syntax, smoke, 218 + 11 Node Test cases, sequential formula/history checks and 226 release checks. |
| Isolated PostgreSQL | `scripts/offline-data-integrity-acceptance.mjs` covers duplicate names with separate NNS values, idempotent row and batch replay, stale and incomplete snapshots, preservation of grade zero, exam absence and stable school IDs. The existing data-loss, teacher scope, local recovery and owner staff checks also passed locally. |
| Browser and session | `scripts/offline-data-browser-acceptance.mjs` uses a persistent Firefox profile, kills and reopens the browser, disables network, advances the app clock 30 days, expires a test session in PostgreSQL, and checks reopening, offline add/edit/grade and individual reports, then verifies persistence after reauthentication. The script explicitly dispatches the browser's online event because Playwright's Firefox offline toggle does not emit it in this environment. |
| Offline PDF | Headless Chromium produced one- and two-page PDFs with the seal while the test counted zero HTTP requests. `pdfimages` detected the 168×168 image on every page. The native bridge regression checks ran. |
| Broader Chromium browser suite | The professor UI/offline, weak-network, pagination, director, mobile and collaboration browser flows were attempted. They reached a browser crash or selector/navigation timeout in this environment. The collaboration API assertions passed before the browser timeout. Keep the existing acceptance jobs enabled. |
| Android | A physical device, ADB and an emulator were unavailable locally. App reboot and printing in actual Android WebView are still release checks. The existing Android offline-bundle workflow also runs for a PR with these paths. It can verify the build and assets, which is a separate check from running the device. |

Run the two acceptance scripts against a disposable localhost service with PostgreSQL. They require `NATAIJI_TEST_URL`; the browser script also uses `DATABASE_URL` pointing to the same disposable database and Playwright Firefox. Never use a real user account for the expiry and replay experiments.

## Measurements for a 500-pupil workspace

Same synthetic data, same executor, local PostgreSQL and Node 22. Before/after application builds ran in separate disposable databases. HTTP body sizes are decoded bytes. The startup trace is one Firefox sample per build at 390×844 and is not a device benchmark.

| Metric | Before | After |
| --- | ---: | ---: |
| Startup API requests in the observation window | 8, including 5 workspace requests | 3, including 0 workspace requests |
| Resource Timing transfer bytes | 1,012,744 | 779,201 |
| DOMContentLoaded | 390 ms | 436 ms |
| One roster addition request / response | 126,013 / 126,039 B | 198 / 3,769 B |
| One grade response for a populated subject | 55,008 B | 226 B |
| Roster addition with shaped 2G transport | 24.094 s | 1.084 s |
| Roster addition with shaped 3G transport | 4.072 s | 0.320 s |

The shaping harness timed serialized request chunks, round-trip delay, and receipt of the uncompressed reply. 2G used 8 KiB/s up, 16 KiB/s down and 800 ms RTT. 3G used 50 KiB/s up, 100 KiB/s down and 250 ms RTT. Results show lower transfer volume and mutation duration under those profiles. The single local startup sample did not improve in elapsed time. Remaining performance work is role-based bundle loading and profiling real low-end devices across cold starts and navigation.

## Selective recovery of earlier incidents

The isolated audit recovered a dropped pupil and grade from a prior professor profile. To investigate a real report, identify and verify the affected account, class, school year and approximate time. Work from an authorized read-only copy or restored backup. Compare the current data against the professor profile versions and grade history, and against any export available from the affected device. For a school record previously edited or removed, examine its scoped backups first. Use internal pupil IDs before attempting any NNS or name matching.

Produce a case-specific preview containing only candidate rows missing from the current records and the grade keys attached to them. Keep currently populated cells, flag uncertain matches and require explicit review. If authorized later, apply the approved merge in a transaction accepting the expected current revision, then re-read both the pupil IDs and the grades. Include results and the operation ID in the case record. If a name was dropped before any upload, consult the source roster or an export from the device. No production restoration job is included in this branch.
