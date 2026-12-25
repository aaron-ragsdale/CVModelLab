# CVModelLab

Baseline for creating the CV SDK for OSS

CVModelLab is the OpenSportSense experiment repo. We want to find out where tracking breaks during fast sports movements, starting upstream of the model. Each experiment should explain one part of the system, expose its measurements and leave the previous baseline available.

## Experiment 01 · Camera

**Question** Does the browser deliver frames consistently enough for a fast reach?

Start with one camera, a fixed distance, steady lighting and no pose model. The lab requests video only. It processes the preview on the device and keeps measurements in memory until reload. Export saves a CSV of measurements and settings, with no images, device names or device IDs.

### Run the lab

Serve this directory from localhost or HTTPS. No package installation is needed.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [localhost](http://127.0.0.1:8000/). For GitHub Pages, choose **Settings → Pages → Deploy from a branch → main → / (root)**. Once enabled the [hosted lab](https://aaron-ragsdale.github.io/CVModelLab/) uses the same files.

### First experiment

1. Request 1280 × 720 at 30 FPS. Click **Start camera** and allow access. Make sure you can see both hands at full extension. Wait for exposure to settle.
2. Turn on the grid and note where you stand. For a scale reference, place a ruler parallel to the camera at wrist depth. In **Framing & scale**, enter its length, click **Mark endpoints** and click both ends. A 30 cm ruler spanning 150 source pixels gives 5 px/cm. Repeat when distance, zoom, camera or resolution changes. This local estimate cannot correct lens distortion, perspective or movement in depth.
3. Run the 10-second test. Hold still for five seconds, then wave both hands at game speed for five seconds. The two phases are timed prompts. The lab does not detect motion. Keep the tab visible.
4. Repeat twice. Change only the resolution request to 640 × 360, click **Apply settings** and repeat the three runs. Check whether the actual stream changed. If both requests yield the same settings, you did not test two resolutions.
5. Export CSV before reloading. Keep notes on browser, hardware, distance and lighting. For another experiment, hold resolution constant and vary the light. Check whether fingers smear during a wave even when FPS stays high.

### Reading the instruments

| Measurement | How to read it |
| --- | --- |
| Requested | The preferred camera size and rate. Auto omits that preference. |
| Reported | Dimensions decoded by the video element and the frame rate reported by the active track. A dash means unavailable. |
| Observed FPS | Live rate uses intervals in a rolling three-second window. A run counts observations divided by ten seconds, or five per phase. These are browser delivery measurements. They do not measure sensor capture times, inference speed or end-to-end latency. |
| Frame gaps | At 30 FPS, the expected interval is about 33.3 ms. At 60 FPS it is 16.7 ms. A p95 of 65 ms means at least 95% of observed gaps were at or below 65 ms. Look at the CSV maximum too. A single stall can hide behind a good average. |
| Mean luma | About five times per second, a 160 × 90 thumbnail is sampled. Each pixel contributes 0.2126 R + 0.7152 G + 0.0722 B on a 0–255 scale. The histogram shows 64 bins. Near limits counts the outer bins, approximately 0–3 and 252–255. This measures image brightness in the whole scene, not physical illumination or wrist visibility. |
| Exposure and focus | Controls appear for adjustable capabilities with readable settings. Manual focus or exposure may reveal more sliders. Check the reported result after each adjustment. Units and ranges depend on the device. |
| Scale | Native pixel distance between clicks divided by reference centimeters. Preview mirroring leaves distance unchanged. |

The app uses video frame callbacks where available and otherwise samples changes in playback time on animation frames. The fallback may overcount unique images. A browser stall can delay callbacks even if the camera is stable. The CSV records the observation method, per-phase FPS and p95, and the longest gap including test boundaries. Camera index is the selector position in this session. Hardware fields are snapshots at the start of each test.

### Learning path

Experiments 01 and 02 are live. Replay includes a first comparison of three pose models. Keep game logic and SDK releases separate from this lab.

| Next experiment | What to vary | What would we learn? |
| --- | --- | --- |
| 02 · Frame replay | Save one short sequence locally with timestamps, then step through it | Can every pipeline receive identical frames? |
| 03 · Pose models | MediaPipe Pose Lite, Full and Heavy, MoveNet, then a YOLO Pose adapter | For the same wrist, compare inference time, missing frames, left/right swaps and error against manually marked points. |
| 04 · Landmark choice | Wrist, finger mean, confidence gates | Does a changing set of visible fingers move the marker even when the hand is steady? |
| 05 · Filtering | Unfiltered model output, moving average, One Euro, then constant-velocity Kalman | Compare stationary spread against lag during direction reversals. Inspect the prediction and correction separately. |
| 06 · Optical flow | Track local image features near the wrist between pose detections | How quickly do points drift to the sleeve or background? Check forward and backward agreement. |
| 07 · Combined tracking | Compare pose alone, pose with flow, pose with Kalman, then both | Let pose identify the wrist, flow estimate short displacements and Kalman predict through brief gaps. Track measurement age and reject stale predictions. Count false hits after occlusion. |
| 08 · SDK | Reuse the same tests on multiple devices and in both games | Promote modules with documented inputs, units, failure cases, performance measurements and regression tests. |

A stable camera baseline lets us investigate later stages. It cannot establish why MathReact lost a particular landmark.

### Code map

- [lab.js](lab.js) handles capture, browser callbacks, device controls, calibration, timed runs and export.
- [metrics.mjs](metrics.mjs) contains the calculations without UI dependencies. Run `node --test metrics.test.mjs` with a recent Node installation.
- [index.html](index.html) and [style.css](style.css) define the lab interface.

## Experiment 02 · [Tracking replay](https://aaron-ragsdale.github.io/CVModelLab/replay.html)

**Question** When a marker jumps or disappears, did the browser deliver an irregular frame, did the pose estimate move, or did the visibility gate hide a measurement?

1. Start the camera. It requests 720p at 30 FPS. Keep your whole upper body and both hands visible. Capture after the three-second countdown. Hold still for two seconds, then reach out and return over two seconds.
2. Run Lite and Full at the default 0.55 visibility cutoff. Heavy is optional. The camera stops before analysis. Each model receives the same images and media timestamps in sequence. Try three captures each of one moving arm with the other held still, two moving arms, and crossing the wrists. Keep lighting and distance fixed. Export before clearing, navigating away or closing the tab.
3. Scrub around a jump. Compare the wrist and the finger mean, then switch the model on the same frame. **Check wrist accuracy** lets you click a visible wrist center. The white cross is shared between models. The error is the distance from your click to the estimated wrist. Mark before inference to reduce bias. Skip occluded wrists. The wrist and finger mean target different anatomical points.
4. Try visibility thresholds of 0.35, 0.55 and 0.75. Lowering the threshold can expose a poor estimate. A disappearing marker can mean no pose, low visibility, low presence or a point outside the frame. The CSV includes the underlying coordinates, scores and number of contributing fingers. Missing presence scores are blank and pass the presence check. Retain a 0.55 export for comparisons.

**Timing and limits.** The app keeps up to 120 frames in memory, fits each within 640 × 480 without upscaling, skips samples less than 23 ms apart and stores the original media timestamps. The preview is mirrored. Exported coordinates use the unmirrored replay image with the origin at the upper left. Frame intervals describe retained samples, which can skip camera frames. Phase boundaries use browser time. The prompts do not verify movement. The export has one row per model, frame and side. Do not sum inference time across sides.

MediaPipe Tasks Vision 0.10.21 and its WebAssembly files load from jsDelivr. Model weights load from Google Storage. Images stay in browser memory. Clear & stop discards the clip and results. Each selected model starts fresh in VIDEO mode on CPU with one person and detection, presence and tracking thresholds of 0.5. The SDK and games are independent. No game smoothing or fallback is applied. The model can still have its own temporal behavior. Finger mean uses available pinky, index and thumb points. Hold spread uses valid frames only and needs at least three points. Low spread does not guarantee accuracy. Replay time excludes startup from the median and cannot measure live camera-to-display delay.

See [controlled tests](EXPERIMENTS.md) for the initial diagnostic runs. Run all calculation tests with `node --test *.test.mjs`.


## Experiment 03 · LiteRT runtime
Open [Runtime benchmark](runtime.html) from the lab (HTTPS or localhost). Select a local .tflite file, optionally the fixture JSON produced by CVTrainingStudio's export script, and choose WASM / WebGPU / WebNN. The browser lazily loads pinned LiteRT.js 2.6.0 from jsDelivr; no model or fixture is uploaded. Use the same artifact across devices.
- First version: one fixed-shape float32 input and float32 outputs, no preprocessing, no direct game or camera integration. GPU/NPU delegation is not proven; some requests may fall back or fail.
- Startup compilation, warmup, measured raw samples, p50/p95, calls/s, output differences vs reference and first WASM run are separate; results JSON includes model SHA-256, device/browser details and a fixture hash if supplied, not the input values. Keep the original fixture securely for repeatability.
- Run three repeats of 10 warmups + 50 measured calls per configuration with tab visible; compare the same file, same input, same device. Reverse order using separate runs; note power mode, browser and thermal state. No accuracy claim from synthetic inputs.
- To compare an INT8-weight variant use float32 I/O and the identical fixture. Check reference difference first, then file size, timings and held-out classification performance. Do not compare a quantized model with changed preprocessing. No direct ONNX benchmark yet.
- If conversion or browser compatibility fails, use [Google Model Tester](https://developers.google.com/edge/litert/web/get_started) as an independent check.
- Run `node --test *.test.mjs` for calculation tests.


## Experiment 04 · Inference scheduling (Tracking Replay)
Record a clip in [Tracking Replay](https://aaron-ragsdale.github.io/CVModelLab/replay.html). The new **Inference scheduling** panel runs seven fresh CPU MediaPipe VIDEO-mode instances on the same captured frames: every frame, 15 Hz hold, 15 Hz Kalman, 15 Hz patch flow, 15 Hz hybrid, 10 Hz hybrid, and adaptive hybrid. The selector chooses Lite, Full or Heavy independently of the model comparison. Start with Lite. The threshold is fixed at the start of a run. Use the overlay menu to see detector, flow and predicted wrist estimates. Export scheduling CSV before clearing. Choose the same threshold and model for repeated clips.
- Fixed policies schedule by source media timestamps, not browser wall clock; adaptive requests 30 Hz on uncertainty/rapid motion, 15 Hz moderate and 7.5 Hz idle. Actual calls/video second depend on retained frames. A detection failure immediately clears that wrist; stale estimates expire at 150 ms. Local patch flow is a bounded, integer-displacement grayscale image matcher with texture/residual/forward-backward gates, not dense or learned optical flow. Kalman settings and thresholds are initial hypotheses (not tuned).
- Full-rate output is an approximate reference, not independent ground truth. RMS is on jointly valid points; check paired counts and coverage. Mark visible wrist centers using the existing annotation tool, export to compare against manual references. Hold spread measures stability, not accuracy. Wrist-only; no finger-mean, game-hit or motion-to-display measurements. No 60 Hz rendering simulation in offline replay.
- Work time includes inference, grayscale extraction and wrist tracking, but excludes model setup, UI and yields; CSV repeats per-frame timing for each wrist (deduplicate when aggregating). p95 is processing time per retained frame, not live end-to-end latency. Actual calls/video second estimates scheduling rate rather than achieved realtime throughput. A high rate with slow work is not evidence it can meet that target live.
- Begin with three normal fast reaches; then three hand crossings, three occlusions/out-of-frame and three low-light clips, identical camera position where possible. Export each recording separately. Run `node --test scheduling.test.mjs` for synthetic algorithm checks.


## Experiment 05 · Execution architecture
Open [Execution](https://aaron-ragsdale.github.io/CVModelLab/execution.html). Capture once, select Lite and the four configurations, then run. The recorded 4-second clip is replayed at source media timestamps, using the latest available frame and dropping old ones when busy. Each configuration creates its own fresh model, warms up on the first bitmap three times, and closes/terminates after the run. Repeat three times and reverse order via individual checkboxes to check thermal/order effects. Export CSV summary and JSON raw measurements.
- The experiment pins MediaPipe `0.10.36-rc.20260613` for **all four** configurations because this release provides a classic bundle that can load in a dedicated worker via importScripts (see https://github.com/google-ai-edge/mediapipe/issues/5479). The existing replay/scheduling lab remains at 0.10.21; do not attribute cross-page differences solely to threading. GPU delegate availability, WebGL in OffscreenCanvas, and CDN access are device-dependent. Failed configurations are kept; no explicit silent CPU retry. The requested delegate is not proof that all ops ran on GPU.
- The main and worker adapters prepare the same ImageBitmap; worker transfers ownership and returns only wrist coordinates plus inference time. One frame in flight; no stale queue. Main uses a detached HTMLCanvasElement, worker uses an OffscreenCanvas. MediaPipe VIDEO mode continues to track across submitted frames. Input sequences may differ because the modes skip different frames in paced replay. This is intentionally a responsiveness test, not a per-frame accuracy comparison.
- Model init includes loading/compilation; three warm-up calls excluded from measured replay. Inference time is the synchronous detectForVideo call. Prep time includes bitmap creation. Round-trip time includes inference and result handling; non-inference round trip subtracts model call time (not a pure transfer measurement). Age is from nominal source availability in replay, not physical camera-to-display delay. Animation callback rate/gaps measure main-thread responsiveness, not display FPS. Wrist fraction uses submitted frames only, so interpret alongside skipped frame counts. No live game or power profiling yet. Input remains in memory and frames are not exported.
- Run `node --test execution-metrics.test.mjs` for scheduling and metric checks.


## Hardware profile and sustained execution
Use [Hardware](hardware.html) to inspect browser-exposed CPU threads, approximate device memory, WebGL renderer, WebGPU adapters and dedicated worker capabilities. Export JSON; identity may be masked and no exact device utilization or temperature is measured. No camera access or uploads. In Execution select single, 8, 15 or 30 loops of the same clip. A single model instance receives monotonically increasing source timestamps throughout each run; loop boundaries are artificial scene transitions. JSON includes 10-second inference windows and a hardware snapshot taken at export (outside timed replay). Browser capability probes are not validation of a particular inference delegate. Compare identical models, duration and power conditions; repeat individual configurations in different orders.


## Experiment 06 · Paired temporal tracking
Open [Temporal tracking](temporal.html), select one movement task, enable camera, and record after countdown. Lite / GPU-worker is the default, with CPU or Full/Heavy selectable. The pinned 0.10.36-rc.20260613 worker runs a fresh pose model per camera session; three warm-up images are excluded. Each submitted frame yields all 33 image-space landmarks or an empty observation. The camera input is scaled to fit 640×480 without enlarging; actual dimensions and observed/skipped frames are exported. One request in flight, no silent fallback. A dedicated worker records only available frames; a skipped input is not a missing pose detection. All estimators receive the same strictly increasing source timestamps and raw landmark stream.

- Raw wrist is the control. One Euro is causal with variable cutoff and derivative smoothing. Kalman estimates per-axis position and velocity from observed measurements; it does not output a position on missing samples. Hybrid uses normalized innovations with a coarse image-space anatomy gate (recent accepted forearm lengths and upper-arm length; subject to foreshortening), an extreme innovation gate, and up to 100 ms bounded prediction. Three consecutive rejected measurements clear state; missing observations expire after 150 ms. Parameters are exploratory, not tuned; fast legitimate reaches can be rejected. No predictions score game events.
- Record each task individually (stationary, rotation, slow, rapid, reversal, edge, face occlusion, crossed arms, exit/reentry). Repeat at least three times, freeze filter settings before held-out evaluation. Approximately 0.5-second sampled snapshots stay in RAM for review/optional reference points. Label only visible wrists, ideally hide estimator dots during manual annotation. Sparse annotation cannot establish motion-to-display latency. Step displacement includes real movement; raw disagreement is not accuracy; reference RMS is only on paired visible labels. Report coverage, prediction counts and conditional reference errors together. Stationary RMS only for stationary/rotation tasks, provided wrist actually remains still. Filter work is offline CPU work, not GPU runtime or measured end-to-end latency.
- Export JSON before replacing a clip (all raw pose observations, parameters, estimator outputs, summaries, and labeled coordinates; no snapshots or images). CSV gives per-frame per-side outputs, source, rejection reason and independent labels. Keep raw landmark exports private. Export before refreshing or starting a new clip. Test `node --test temporal.test.mjs`.

### 07 · Simulated hand / virtual interaction anchors
Open [the hand-anchor benchmark](https://aaron-ragsdale.github.io/CVModelLab/projection.html). It keeps the original temporal benchmark unchanged and evaluates eight matched anchor variants from a single guided recording: original fingertip average, wrist, wrist One Euro, wrist Kalman, wrist hybrid, projected raw, projected guarded and projected guarded + One Euro. Projection extends the current elbow→wrist vector by a configurable fraction (default 0.35). The provisional guard rejects very short or grossly changed forearm lengths relative to recent observations and reseeds after three consecutive length rejects. It does not reconstruct an occluded wrist. A short apparent forearm can be real foreshortening.

Run stationary, wrist rotation, rapid reaches/reversal, arms crossing, then edge/reentry. Use multiple snapshots to manually label **palm center**, not wrist; these are different landmarks. The per-anchor overlay selector helps isolate each point; disable overlays when labeling. Compare coverage, common-step jump count, reference error and paired counts. Raw wrist disagreement is not accuracy. Export both CSV and JSON: CSV includes projection/filter settings, captured dimensions and geometry, JSON also retains full pose observations and labels (no images). Keep source files private. Results are prospective, not validated improvements. Same implementation is used by ReactionTimeCV; original temporal benchmark remains separate. Run `node --test hand-projection.test.mjs temporal.test.mjs` to verify synthetic cases and exact streaming/batch wrist parity.


### 08 · Spatial estimation: pose + hand inference
[Open Spatial estimation](https://aaron-ragsdale.github.io/CVModelLab/spatial.html). Enable camera (720p requested), choose a movement, record a 10-second clip sampled at 10 FPS by default, then wait for matched offline evaluation. The original camera-resolution JPEG captures (quality .95) remain only in memory. Both hand methods decode exactly the same frames. Pose fits 640×480 in VIDEO mode; the pinned hand task uses IMAGE mode for both full-frame and pose-guided cropped inference, alternating their order. ROI is a padded square centered at measured wrist (forearm length × 2.1, minimum 18% of short image side, clipped to fit); no projected interaction anchor. Full and crop detections use the same pose-wrist association gate (12% source diagonal), one-to-one assignment, near-duplicate exclusion; cropped detections are restricted to their anatomical ROI. Missing pose wrist means no hand is attributed, even if the detector returns candidates. Raw candidates and model handedness retained for further analysis; this is not an independent hand-only identity evaluation. Crossed hands close together may be conservatively withheld. Hand palm center = mean of landmark 0 and MCP 5, 9, 13, 17. Compare wrist vs wrist reference and palm vs palm separately.

- Wrist controls: raw, One Euro, ordinary Kalman on pose-sized coordinates, reprojected to source pixels. Full and ROI hand wrist/palm positions are raw. No temporal hand filtering, optical flow or automatic fusion yet.
- Start with rotation, rapid reaches and arms crossing. Manually annotate visible anatomical wrists and palms on multiple sampled frames, with overlays hidden. Report availability and matched-reference RMSE plus paired counts; steps are not necessarily errors. Export CSV and JSON; both contain motion coordinates, not images. Re-evaluate same in-memory clip with alternate pose model/delegate/ROI size. Export before replacing or refreshing.
- Timing measured offline in a GPU-requested or CPU classic worker; hand timings include postprocessing/crop work, ROI timing includes 0–2 calls, cold frame included; no sustained FPS or motion-to-display inference from these times. Combined pose+ROI is a component-time estimate, not a live benchmark. No fallback. Synthetic and mocked-worker tests: `node --test spatial.test.mjs spatial-worker.test.mjs`. Actual browser/model loading needs live validation.


### Spatial lighting ablation (2026-12-24)
On Spatial estimation choose **Image preprocessing → Compare all 4 on same clip** before recording, or re-evaluate the retained source capture. Raw, gamma 0.65 (same RGB LUT as ReactionTimeCV), global contrast (2nd/98th luminance percentile centered, max gain 2, skip range <24), and gamma followed by global contrast. Processing is applied at original source resolution before pose downsample and hand/crop inference; identical JPEG frames and labels, fresh pose/hand worker/model per mode, fixed order. Raw remains unmodified; raw timing includes diagnostic readback, not production overhead. Export all completed modes in one CSV with preprocess column and JSON preprocessingRuns. Include raw/output luma mean, percentile range, dark/bright fractions, contrast applied and preprocessing ms. Review condition selector preserves labels across modes. Compare common-valid manual-label RMSE across preprocessing modes, availability, candidate counts and timing; step P95 is own valid steps only, not accuracy. Fixed order can affect performance, repeat reversed/single-mode runs if assessing timing rigor. Physical lighting is distinct from preprocessing. 15 synthetic and mocked-worker tests passed; real browser/model inference not yet validated. No changes to game defaults, no CLAHE yet.


## 09 · Adaptive hand refinement (Test F)
[Open Adaptive refinement](https://aaron-ragsdale.github.io/CVModelLab/refinement.html). Choose Compare all 5, 720p request, 15 FPS source sampling, Lite/GPU worker, ROI 2.1; record a 10-second clip once. Compare A pose-only, C continuous ROI, D 5 Hz per side, E 10 Hz per side, F adaptive. B direct full-frame hand measurement is in Spatial estimation; it is not in this scheduling ablation. Fixed deadlines are quantized to retained source timestamps; actual calls per source second exported. Pose runs on every sampled source image, raw preprocessing held fixed. All runs fresh workers/models, same captured JPEG images. Calls actually executed only on scheduled sides; no hand model initialized for pose-only. Adaptive triggers acquisition/reentry, low wrist visibility/presence (<.85), rapid motion (>.65 source image diagonal/s), near image edge (8%), recent pose/hand disagreement (>4% diagonal in last 500 ms), or periodic refresh (500 ms), with minimum per-side call interval 100 ms. Missing eligible ROI blocks calls. Existing association gate/duplicate logic unchanged. Fused wrist = fresh associated hand wrist on success, else current pose wrist, else missing. No stale hand observations, predictions, hand smoothing, automatic recovery when pose absent or score events. This is a wrist measurement-selection experiment rather than validated fusion. Source capture 15 Hz by default, not a live 30 Hz benchmark. Cold and fixed run order may affect offline cost; repeat with single mode/order when assessing timing. Report actual calls, successful refinements, availability, paired and common-label wrist RMSE, offline p50/p95 and total ROI component time. Annotate visible anatomical wrist centers on the original source frame, labels shared across all conditions. Export CSV and JSON motion coordinates only; no images. Eight synthetic/mocked worker tests pass, real browser inference not yet validated. No ReactionTimeCV or SDK changes.

## 10 · Capture resolution and ROI
[Open Capture & ROI](https://aaron-ragsdale.github.io/CVModelLab/capture-roi.html). Capture 1080p (verify actual dimensions), 15 FPS sampling, Lite GPU, raw, rapid reaches, Compare B–E. Fresh IMAGE-mode pose sessions on identical JPEG images for native full frame, downsample to fit 640×480, previous-pose padded body ROI with global refresh or loss/edge fallback, and downsample with adaptive native-source hand crops. IMAGE mode is held fixed because moving crops invalidate the VIDEO tracker coordinate system. Compare actual input pixels, measured worker and round-trip timings, visible wrist availability, shared annotated errors and hand calls. Offline, not live throughput; Test A gameplay is a separate application-level benchmark. Still need a matched 360p offline clip and repeated same-camera live trials. Mocked worker and syntax checks passed, physical camera/model validation pending.

Capture & ROI camera selector: enable camera once for permission, stop, select the intended camera, enable again. Explicit device selection uses exact deviceId without automatic fallback. Requested and delivered resolution are displayed and exported; device IDs stay in the page and are not exported. Model and capture settings remain unchanged.

## 11 · Input pipeline
[Open Input pipeline](https://aaron-ragsdale.github.io/CVModelLab/input-pipeline.html). Select EMEET 1080p, Lite/GPU, 15 Hz capture and forward order; record once. Five input paths: native bitmap, native canvas, worker low canvas, worker low bitmap, main resized bitmap. All IMAGE pose only; three warmups excluded per fresh session. Separate 12 no-model ACK probes per condition, raw probe and frame timings in JSON. CSV includes decode/resize, synchronous post, frame RPC, draw, snapshot, model, worker total and round trip, input and transferred dimensions, order and ACK median. Re-evaluate reverse order on retained source; export before re-evaluation. Label every tenth frame with overlay hidden; visible anatomical wrist centers only, common-label errors. Timings include deferred browser work, ACK is not pure GPU transfer, main resize API may use different resampling. Offline JPEG replay, not live FPS. Mocked worker and syntax checks pass; physical browser/model validation pending.
