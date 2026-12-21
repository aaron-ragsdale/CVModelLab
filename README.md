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

Only experiment 01 is implemented. Keep game logic and SDK releases separate from this lab.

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
