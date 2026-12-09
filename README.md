# N.A. Pad for N.A. Football

## Install the match button

Import `Unity/NA-Pad.unitypackage` into the existing N.A. Football Unity 6 project from **Assets → Import Package → Custom Package**. Import both scripts. This update uses the phone-control engine, MatchRunner and HudViewport already in the current Baller project. Enter Play Mode to use it in the Editor. Windows players need a build made from the updated project.

## Host the phone controller on Coolify

1. Extract the contents and use the folder containing `Dockerfile` as the build context. In a Coolify Dockerfile application, use the root Dockerfile and expose **8787**. The service runs as the Node user. Its JavaScript dependencies are included.
2. Assign one public HTTPS domain to port 8787. Set `PAD_PUBLIC_URL` to that domain, for example `https://pad.example.com` with your own hostname. Keep one replica. Both `/game` and `/control` use WebSocket upgrades on the same domain.
3. Use the image's built-in Docker health check. Leave the Coolify dashboard health-check override disabled when using the image check. The image runs `node healthcheck.mjs` against the app listener at `127.0.0.1:8787/health`. It expects HTTP 200 and JSON with `ok: true`. The default interval is 10 seconds with a 3-second timeout, 5-second start period and three retries.
4. After deployment open `https://YOUR-DOMAIN/health`. An idle relay should return 200. `/ready` returns 503 until a match sends fresh status and then returns 200. After a phone joins, `controllersAcknowledged` should reach 1. Keep the diagnostic listener on 8789 internal.

For an existing Docker host with its own proxy, the included `compose.yaml` also builds the same Dockerfile. The optional Caddy overlay is for separate Docker installations that terminate their own HTTPS.

## Pair the phone

Click **N.A. Pad** at the top right of the Windows match. Enter the Coolify domain once and choose **Connect**. On the phone, open that domain, type the six digits shown in the match and tap **Connect**. A new code replaces an idle code after five minutes. The phone can be on a different network. A site installed on the phone's home screen can be opened there on subsequent visits.

The Windows game connects directly. The game writes the host and a SHA-256 verifier to `na-pad-pairing.json` under Unity's per-user `Application.persistentDataPath`. The phone keeps the corresponding random enrollment token in its browser storage for that origin. After a restart, both reconnect to the relay and the phone resumes the matching game. The server holds live sessions in memory. A new manual enrollment replaces the remembered phone. A second controller cannot take over an active session. **Forget phone** in the match revokes the saved credential. **Forget pad** in phone settings clears that browser's local copy.

For a preconfigured Windows installation, set `PAD_PUBLIC_URL` in the game's launch environment before its first run. For operator-managed registration, also set matching `PAD_GAME_TOKEN` values on the relay and in that Windows launch environment. The game sends that operator credential only to the preconfigured origin. A blank game domain selects the existing local connector mode.

## Match controls

| Control | In possession | In defense |
|---|---|---|
| Stick | Steer relative to the match camera. Partial throw controls pace | Position or chase |
| Sprint | Hold while steering, or choose latch in settings | Accelerate in pursuit |
| Pass | Ground pass | Hold to press, release to stop |
| Through | Through ball | Hold to send a teammate to press |
| Shoot | Hold to charge, release to shoot | Attempt a slide tackle |
| C | Cross from a wide position with an eligible runner, otherwise play a lofted pass | Disabled |
| Skill / Switch | Tap or swipe an equipped skill | Switch the controlled player |
| Pause | Pause or resume | Pause or resume |

Stick movement sends at the next animation frame, and releasing the stick sends neutral immediately. Action buttons transmit on touch-down or release according to the action. The phone can hold Sprint or another button while steering. The relay expires stale input after 350 ms. The pad requests separate vibration patterns for a recorded tackle, a scored goal and accelerating across sprint pace. A border flash provides feedback where vibration is unavailable. Actual feedback depends on the phone and browser.

## Repeat the checks

Run `node verify.mjs` with Node 24+ for relay liveness, registration, exclusivity, acknowledgement, session timeout and two-match routing. Run `node verify-touch.mjs` with Playwright and Chromium installed to exercise the phone page, saved pairing after restart, touch controls and feedback events. The touch suite uses simulated match peers. The package includes a test record in `VERIFICATION.md`.

Coolify reference: https://coolify.io/docs/applications/configuration/health-checks
