# N.A. Pad for N.A. Football

## Install the field controls

Use the N.A. Football Unity 6 project with the Y passing update. The game and phone must both support runner calls. The import package updates the phone receiver and relay client. The companion patch updates the existing control, decision and cursor code.

1. In a clean copy of the matching game project, apply [Field-controls.patch](Unity/Field-controls.patch) from the Unity root containing Assets and Packages. If the project already has MatchEngine.SupportCursor and MatchEngine.PadJump, check for the existing update before applying the patch again.
2. Import [NA-Pad.unitypackage](Unity/NA-Pad.unitypackage) through Assets → Import Package → Custom Package. Include both scripts. Let Unity compile before entering Play Mode. Rebuild Windows players from the updated project.
3. Update the relay and phone site together. Reload the phone page after deployment.

## Host the phone controller on Coolify

1. Extract the contents and use the folder containing `Dockerfile` as the build context. In a Coolify Dockerfile application, use the root Dockerfile and expose **8787**. The service runs as the Node user. Its JavaScript dependencies are included.
2. Assign one public HTTPS domain to port 8787. For the official service, set `PAD_PUBLIC_URL=https://nasportpad.com`. For a private installation, use your own HTTPS origin. Keep one replica. Both `/game` and `/control` use WebSocket upgrades on the same domain.
3. Use the image's built-in Docker health check. Leave the Coolify dashboard health-check override disabled when using the image check. The image runs `node healthcheck.mjs` against the app listener at `127.0.0.1:8787/health`. It expects HTTP 200 and JSON with `ok: true`. The default interval is 10 seconds with a 3-second timeout, 5-second start period and three retries.
4. After deployment check `/health` on your domain. The official endpoint is [nasportpad.com/health](https://nasportpad.com/health). An idle relay should return 200. `/ready` returns 503 until a match sends fresh status and then returns 200. After a phone joins, `controllersAcknowledged` should reach 1. Keep the diagnostic listener on 8789 internal.

For an existing Docker host with its own proxy, the included `compose.yaml` also builds the same Dockerfile. The optional Caddy overlay is for separate Docker installations that terminate their own HTTPS.

## Pair the phone

The Windows game connects to [nasportpad.com](https://nasportpad.com) automatically. Click **N.A. Pad** at the top right of the match to see the six-digit code. On the phone, open [https://nasportpad.com](https://nasportpad.com), enter that code and tap **Connect**. If you used the previous official domain, pair once on the new site.

The game keeps custom servers and local connector settings. To switch from a custom server, enter `https://nasportpad.com` in the game and choose **Connect**. A new code replaces an idle code after five minutes. The phone can be on a different network. A site installed on the phone's home screen can be opened there on subsequent visits.

The Windows game connects directly. The game writes the host and a SHA-256 verifier to `na-pad-pairing.json` under Unity's per-user `Application.persistentDataPath`. The phone keeps the corresponding random enrollment token in its browser storage for that origin. After a restart, both reconnect to the relay and the phone resumes the matching game. The server holds live sessions in memory. A new manual enrollment replaces the remembered phone. A second controller cannot take over an active session. **Forget phone** in the match revokes the saved credential. **Forget pad** in phone settings clears that browser's local copy.

To use a private server, set `PAD_PUBLIC_URL` in the game's launch environment before its first run or enter its address in **N.A. Pad** and choose **Connect**. Open that same address on the phone. For operator-managed registration, also set matching `PAD_GAME_TOKEN` values on the relay and in that Windows launch environment. The game sends that operator credential only to the preconfigured origin. A blank game domain selects the existing local connector mode.

## Match controls

| Control | In possession | In defense |
|---|---|---|
| Stick | Steer relative to the match camera. Partial throw controls pace | Position or chase |
| Sprint | Hold while steering, or choose latch in settings | Accelerate in pursuit |
| Run / Jump | Send a teammate to support the carrier | Jump for an aerial ball |
| Call / Back | Take control of a runner or return to the carrier | Unavailable |
| Pass | Ground pass | Hold to press, release to stop |
| Through | Through ball | Hold to send a teammate to press |
| Shoot | Hold to charge, release to shoot | Attempt a slide tackle |
| C | Cross from a wide position with an eligible runner, otherwise play a lofted pass | Disabled |
| Skill / Switch | Tap or swipe an equipped skill | Switch the controlled player |
| Pause | Pause or resume | Pause or resume |

Stick movement sends at the next animation frame, and releasing the stick sends neutral immediately. Action buttons transmit on touch-down or release according to the action. The phone can hold Sprint or another button while steering. The relay expires stale input after 350 ms. The pad requests separate vibration patterns for a recorded tackle, a scored goal and accelerating across sprint pace. A border flash provides feedback where vibration is unavailable. Actual feedback depends on the phone and browser.

### Call a teammate

Point the stick toward a teammate and tap **Run**. The white marker stays on your player and the yellow marker follows the supporting runner. Tap **Call** to control that runner. You can also use Call directly. The yellow marker then identifies the player holding the ball. The stick keeps steering when control changes.

While controlling a runner, use **Receive** for a ground pass, **Through** for a lead pass or **C** to call a cross from a wide position. The same button requests a lofted delivery elsewhere. Tap **Back** to return to the carrier. **Jump** is available without the ball. Timing and reach still decide contact. Hold **Help** in defence to call a second marker and release it to end the press.

With no manual control the game follows the carrier or intended receiver. With a connected pad, releasing the stick allows automatic decisions unless an action or a runner lock is active.

## Repeat the checks

Run `node verify.mjs` with Node 24+ for relay liveness, registration, exclusivity, acknowledgement, session timeout and two-match routing. Run `node verify-touch.mjs` with Playwright and Chromium installed to exercise the phone page, saved pairing after restart, touch controls and feedback events. The touch suite uses simulated match peers. The package includes a test record in `VERIFICATION.md`.

Coolify reference: https://coolify.io/docs/applications/configuration/health-checks
