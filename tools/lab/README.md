# Rendering and interaction lab

Use this in addition to the ordinary Gallery snapshot test. This workload checks reproducible input, layout and interaction behavior. Keep open-ended evaluation in [evals](../../evals/README.md).

```sh
export GALLERY_SIMULATOR_UDID="<available iPhone simulator>"
npm run lab -- --out examples/gallery/.output/run-a
npm run lab -- --out examples/gallery/.output/run-b --workload examples/gallery/.output/run-a
```

The native command stages a test-only host in `examples/.derived-lab-<configuration>`. It builds the unchanged message row and replays events through a test extension on a copy of the view model. The Equatable wrapper measures row submissions. Its counts exclude descendant invalidations and cannot be compared directly with historical body counters. Gallery and IUIChat contain no lab hooks. The four chat regressions run alongside the native workload. Use one run per build configuration at a time.

Each run needs a fresh directory. Use `--node` for the compiler and sandbox only, or `--perf` to skip the expensive iOS stills. Choose `--release` to run optimized simulator tests with `ENABLE_TESTABILITY=YES` (required by the hosted test bundle). The build products are isolated from Debug. `trace.json` records the configuration. The optional workload directory pins the native feed and six benchmark payloads to the earlier run. Normal screenshots and the streaming film are recompiled each time. To inspect a subset of iOS scenes, use `--focus ledger,columns,red-eye`. The trace keeps the complete original corpus. Capture runs with this option are marked with `focus`. Compare at least three launches on the same simulator and build configuration, with no concurrent build or benchmark. Use the median of per-run statistics and report the range.

- `trace.json` records one Unicode scalar per call to createUISession with throttling off, isolation of incomplete prefixes, real emitted patches, repeated program bodies, targeted checks for source-like text and 600 measured control changes. A prefix can safely wait for more input. The source detector is corpus-specific and is not a general Markdown validator.
- `input.json` pins the native workload, allowed offline media and sequential partial payloads. Filmstrips use at most five scalars per push, with exact 15/40/70/100 percent boundaries and a final compilation. Only the actual retained frame at each boundary is eligible for capture. Test inputs are fixed replays, not an external model request.
- `native.json` records the iOS Simulator run (Debug by default), screenshots, layout height including 16 pt insets, runtime errors and DisplayLink timestamps. Message content widths are 280/320/350 pt. The live feed includes 48 history rows, an interactive row and one streaming row. The test target builds the real IUIChat message surface, model, event handling and stack. Navigation and networking are excluded. The script scrolls via content offset while delivering 120 programs and 120 slider/tab callbacks, paced up to 60 updates per second. It does not synthesize physical finger events.
- The isolated single-surface workload excludes 20 warmups, measures 120 JSC callback round trips including store application, and forces a SwiftUI update and layout. The 50-message test separately counts main-runloop display intervals and history-row submissions. A delayed tick exceeds 1.5 times the observed display period. This is not a GPU frame counter. RSS is a sample of the whole simulator app process, not allocation attribution. Do not extrapolate simulator timings to a physical 120 Hz device.

The `*-end` stills scroll the native wide table to its trailing edge and verify the actual offset. The `*-large` stills set SwiftUI Dynamic Type to XXXL. These extra probes cover cross-midnight connections, signed values, absent observations, wrapped row labels and math accents. They do not change the baseline stream count.

For a local Web renderer specimen run `npm run typecheck && node tools/lab/web.mjs examples/gallery/.output/web`. It emits static light and dark samples from live compiler/runtime outputs. The Web unit tests separately inspect geometry, semantic labels and markup.

## Message history

Run `node examples/chat-agent/test/conversation.mjs --out examples/gallery/.output/roundtrip` after building the workspace. Pass `--root <built checkout>` to run the same upstream workload against another revision. Both HTTP servers bind only to loopback. The upstream sends one scalar per SSE event. The real agent serves a session and persists its result, then a newly created server opens the same SQLite database. Each persisted program must mount in a fresh sandbox, without carrying an unrelated entity. Two turns are intentionally cancelled. The JSON report describes the final cold presentation and stream volume. Partial visual states are measured by the Swift filmstrip separately.

The six [personal replies](../../examples/shared/personal-examples.mjs) additionally exercise a packing list, two-room comparison, a meal decision, a meeting overrun, a paired light study and a cash-flow explanation. The example metadata supplies 15 actual callback arguments and expected readings. The iOS test checks the JSC results, takes screenshots and remounts each interactive program with the exported widget state. These scenarios do not change the pinned historical benchmark. At normal size the seven-day forecast must fit without scrolling. In enlarged type its final visible group is exercised with the same overflow assertion as a wide table.

## Retained tree microbenchmark

On the host run `IUI_MEASURE_STORE=1 swift test -c release --filter patchSnapshotBenchmark`. Repeat with `--skip-build` for at least three runs per revision and compare the median per-run percentiles. Each size keeps the previous value alive until the write completes. The test separately measures nine warm loads, 300 single text mutations across 16 leaf IDs and 75 full ID scans. Units are microseconds. The checksum and mutation assertions protect the workload. This isolates Swift value storage from JSC, layout, display timing and image decoding. It describes mostly dense IDs, not the sparse fallback. The separate `mixedSnapshotStorage` differential test covers holes, deletion history and out-of-range keys.

## Replaying generated work

After evaluating a pack, run `npm run lab -- --pack <directory-with-submission.json> --out <fresh-directory>`. This reads the sealed submissions with the evaluation runner's own contract, byte locks and public primitive checks. It uses the per-brief local media. One-scalar measurements go to `trace.json → drafts.checks`, separate from the fourteen standard streams. The default native focus becomes the submitted IDs. Each draft gets the four light-mode keyframes, with no second design score. A missing early frame, for example a leading image whose source has yet to close, means the renderer is still waiting. It is distinct from an emitted empty subtree. Use `--focus G14-01,G20-03` to narrow native capture while retaining all trace samples.

The workload hashes serve different purposes. `fingerprint` includes the original static fixtures and stream probes. `streamFingerprint` covers just the fourteen ordered streamed sources with their associated data. `drafts.checks[].draftHash` identifies an unedited submitted answer. No saved MDX is imported as a module.

## Chart selection

Use `IUI_MEASURE_CHART=1 swift test -c release --filter measureChartScrubbing`, then repeat with `--skip-build`. The same optimized test reconstructs the series, point runs, categories, extrema and scale domains, and compares them with the mounted chart's one-entry dataset and selection index. It verifies category order and selected IDs for 120 cases after 15 warmups over 365 rows with missing values. This covers data preparation only, excluding chart drawing, gesture and frame latency. The palette and data invalidation test also checks that replaced datasets are released.
