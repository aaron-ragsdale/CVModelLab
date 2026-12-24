# Controlled tracking tests

These are synthetic stress tests on one still photograph of a person with both arms extended. They isolate sensitivity to known image movement. They cannot measure natural hand articulation, identity swaps during crossings, game rendering or a particular player's hardware.

## Translation · 24 sequences

Each sequence used a fresh MediaPipe Pose Landmarker (Tasks Vision 0.10.21, CPU, VIDEO, one person, detection, presence and tracking at 0.5). The grid crossed Lite, Full and Heavy with 15 and 30 samples/s, ordinary and digitally dimmed pixels, and sharp and simulated motion-blurred frames. One pass per combination in headless Chromium. Inference times are approximate and include machine load. There were 1,620 model calls, with both markers computed from each output.

The image occupied 540 × 360 pixels centered horizontally on a 640 × 360 black canvas. It stayed still for one second then shifted horizontally by a rounded sine wave of amplitude 60 px at 1 Hz for two seconds. The simulated blur averaged seven offsets spaced 5 ms apart around the nominal time. Digital dimming applied a black overlay at 63% opacity. This does not simulate sensor noise or auto-exposure. Exclude the first third of a second for warmup.

For each anatomical side and marker, subtract its own mean hold position, then compare the displacement with the known horizontal shift. Pool squared 2D errors over both sides and take the square root. This cancels constant offsets and cannot establish absolute landmark accuracy. The visibility gate was 0.55. [Per-condition results](translation.csv) have two rows per sequence, sharing the same timing.

| Model | Median hold RMS (px) | Median movement RMS (px) | Median of sequence inference medians (ms) |
| --- | ---: | ---: | ---: |
| Lite | 0.285 | 2.753 | 37.0 |
| Full | 0.056 | 2.657 | 54.9 |
| Heavy | 0.046 | 2.330 | 193.0 |

No evaluated markers went missing. Across all 24 sequences, median motion RMS was 2.74 px for wrists and 2.52 px for finger means. This test did not reproduce severe jitter from finger averaging. The pattern can change when individual fingers move or become hidden.

## Occlusion · 4 sequences

Repeat the sharp 30 FPS translation with Lite and Full. On frames 40 through 59 (zero indexed), cover the left forearm and hand with a 120 × 100 gray rectangle at (360 + shift, 120). In another run also cover the other side at (155 + shift, 120). These rectangles travel with the image. The reference remains the known displacement of the original image. Treat missing output separately from inaccurate output.

| Model | Covered arms | Left wrist missing during mask / 20 | Largest accepted left wrist error (px) | Left wrist missing after mask / 30 |
| --- | --- | ---: | ---: | ---: |
| Lite | One | 0 | 86.8 | 0 |
| Lite | Both | 0 | 86.6 | 0 |
| Full | One | 12 | 82.2 | 2 |
| Full | Both | 12 | 84.3 | 4 |

In the one-arm case all accepted masked wrist estimates were over 20 px from the reference. At cutoffs of 0.35, 0.55 and 0.75, Full accepted 20, 8 and 4 of those frames, respectively, while missing 0, 2 and 8 unmasked frames after warmup. Lite accepted all 20 masked estimates at all three thresholds. Visibility alone was insufficient. A tracker that is always visible can still be wrong.

The next check is to label visible wrists during fast reaches and after crossing, and compare errors, missing frames and recovery time on the same clip. Keep these synthetic results separate from webcam measurements.


## 08 · Spatial estimation (prospective)
Compare full-frame and pose-guided hand model on identical source captures. Freeze settings, annotate wrist and palm independently, test stationary/rotation/rapid/reversal/edge/cross/face/reentry, compare coverage and common-label errors; record raw candidates and association failures. Offline timing only. See README 08 for exact controls, caveats and export details. Not yet live validated.


### Spatial lighting ablation (2026-12-24)
On Spatial estimation choose **Image preprocessing → Compare all 4 on same clip** before recording, or re-evaluate the retained source capture. Raw, gamma 0.65 (same RGB LUT as ReactionTimeCV), global contrast (2nd/98th luminance percentile centered, max gain 2, skip range <24), and gamma followed by global contrast. Processing is applied at original source resolution before pose downsample and hand/crop inference; identical JPEG frames and labels, fresh pose/hand worker/model per mode, fixed order. Raw remains unmodified; raw timing includes diagnostic readback, not production overhead. Export all completed modes in one CSV with preprocess column and JSON preprocessingRuns. Include raw/output luma mean, percentile range, dark/bright fractions, contrast applied and preprocessing ms. Review condition selector preserves labels across modes. Compare common-valid manual-label RMSE across preprocessing modes, availability, candidate counts and timing; step P95 is own valid steps only, not accuracy. Fixed order can affect performance, repeat reversed/single-mode runs if assessing timing rigor. Physical lighting is distinct from preprocessing. 15 synthetic and mocked-worker tests passed; real browser/model inference not yet validated. No changes to game defaults, no CLAHE yet.


## 09 · Adaptive hand refinement (Test F)
[Open Adaptive refinement](https://aaron-ragsdale.github.io/CVModelLab/refinement.html). Choose Compare all 5, 720p request, 15 FPS source sampling, Lite/GPU worker, ROI 2.1; record a 10-second clip once. Compare A pose-only, C continuous ROI, D 5 Hz per side, E 10 Hz per side, F adaptive. B direct full-frame hand measurement is in Spatial estimation; it is not in this scheduling ablation. Fixed deadlines are quantized to retained source timestamps; actual calls per source second exported. Pose runs on every sampled source image, raw preprocessing held fixed. All runs fresh workers/models, same captured JPEG images. Calls actually executed only on scheduled sides; no hand model initialized for pose-only. Adaptive triggers acquisition/reentry, low wrist visibility/presence (<.85), rapid motion (>.65 source image diagonal/s), near image edge (8%), recent pose/hand disagreement (>4% diagonal in last 500 ms), or periodic refresh (500 ms), with minimum per-side call interval 100 ms. Missing eligible ROI blocks calls. Existing association gate/duplicate logic unchanged. Fused wrist = fresh associated hand wrist on success, else current pose wrist, else missing. No stale hand observations, predictions, hand smoothing, automatic recovery when pose absent or score events. This is a wrist measurement-selection experiment rather than validated fusion. Source capture 15 Hz by default, not a live 30 Hz benchmark. Cold and fixed run order may affect offline cost; repeat with single mode/order when assessing timing. Report actual calls, successful refinements, availability, paired and common-label wrist RMSE, offline p50/p95 and total ROI component time. Annotate visible anatomical wrist centers on the original source frame, labels shared across all conditions. Export CSV and JSON motion coordinates only; no images. Eight synthetic/mocked worker tests pass, real browser inference not yet validated. No ReactionTimeCV or SDK changes.
