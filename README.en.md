# OpenShanshui · PICO Edition

[简体中文](README.md) · [Original project](https://github.com/flowith-ai/OpenShanshui) · [Original web demo](https://flowith-ai.github.io/OpenShanshui/examples/web/)

A WebXR landscape adapted from Flowith’s interactive Chinese ink painting. This version retains the upstream world layout, 570 painted peaks, guided camera path, and four palettes. It does not redistribute the original soundtrack.

- **Window mode:** Play the guided film, scrub the timeline, or enable free flight. Drag to look, use WASD to move, Q/E to go down/up, Shift to accelerate, or 1–4 to switch palettes.
- **PICO immersive mode:** On an HTTPS page, select **Enter PICO VR**. Look around and look down for the ink-and-silk control scroll. Aim the controller or supported hand ray at Previous or Next, then select with a trigger or pinch. Viewpoints use a short fade with no forced camera travel. Use Leave, hold your head gaze on Leave for about 1.25 seconds, or use system Back. Browsers without WebXR fall back to window mode.
- **Languages:** English and Simplified Chinese.
- **Run locally:** From the repository root, run `python3 -m http.server 8000` and open `http://localhost:8000/`. GitHub Pages can deploy the `main` branch root directly, with no build or third-party network asset requests.

![Window mode screenshot](docs/preview.webp)

## Credits and licensing

Thank you to **[Flowith](https://github.com/flowith-ai)**, creator of [OpenShanshui / Ink, Then Mountains](https://github.com/flowith-ai/OpenShanshui). This edition adapts the `examples/web` demo at [a468ff0](https://github.com/flowith-ai/OpenShanshui/commit/a468ff02c67ef5e705d9072b2dd2dfb31346e6f4) and uses its MIT-licensed code, paintings, and scene layout. See the retained [LICENSE](LICENSE) and [NOTICE](NOTICE). The excluded original music and logo are not redistributed. Three.js r170 retains its [separate MIT notice](vendor/LICENSE-three.txt).

**Validation scope:** Desktop Chromium verified film playback, timeline seeking, free-flight keyboard controls, language switching, narrow viewport, and window fallback after a simulated immersive request denial. Mock two-eye session also verified Previous, Next, Leave, dwell cancellation and window-state restoration. PICO headset stereo, gestures, comfort and performance have not been tested.

## 90 FPS headset profiling

The default XR path uses 0.78 framebuffer scale, up to 132 painted cards per landmark, lower-cost fog noise and less texture sampling outside palette transitions. Window mode retains the full render. The app requests 90 Hz only if the runtime explicitly advertises it; otherwise the runtime's selected rate remains.

1. Open with `?xrstats=1` and enter XR. Fix firmware, device temperature and the route. Rest for 10 seconds at each view, then make the same head sweep; time first frame, transitions and recovery separately.
2. Exit and read `getPicoFrameSummary()` in the debug console. This samples once per stereo render callback, breaking intervals across transitions, hidden or obscured states and tracking gaps. It reports average FPS, P95, longest interval, intervals ≥50 ms and runtime-reported refresh rate. It never sends or stores data.
3. Alternate three runs with `?xrstats=1&xrquality=reference` for higher render scale and full fog. Check scroll readability, stereo alignment and mountain layers. At 90 Hz the budget is 11.1 ms. Callback cadence is not compositor presentation; check headset compositor diagnostics separately.

**90 FPS is the target, not a verified headset result.**

## Input precedence and device capabilities

- **Window / Shared Space:** native HTML buttons and sliders accept ordinary browser clicks, which may be delivered by system gaze-and-pinch where the browser supports it. The app does not read eye vectors, movement, or pupils. Touch, mouse and keyboard remain available.
- **Immersive WebXR:** browser-provided gaze or transient targeting rays take priority. Where WebXR exposes hand joints, a distinct open-then-close pinch can also confirm; tracking loss forces a new open gesture, and an accompanying native select does not fire a second time. When a tracked hand ray is off the scroll, head aim can identify a button and pinch can confirm. A controller remains a fallback where usable hand or system targeting is absent. Keep head aim on Leave for a hands-free exit.
- Head aim measures head pose; the system-target ray is a browser-exposed pointer. Neither implies raw eye tracking access. Simulated tests do not establish the exact PICO runtime support.
