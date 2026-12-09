# Verification record

| Check | Observed result |
|---|---|
| Windows scripting compilation | The current project's Football.Game sources compiled with the Editor and Windows player conditional defines using Unity 6000.0.64f1's compiler and the project's current assemblies. |
| Pair and reconnect | An isolated Windows Unity player connected directly to the relay, enrolled a phone client, wrote the expected verifier and host to JSON, and acknowledged a movement magnitude of 1 with Sprint active. The test restarted the player without a server address in its environment. It reloaded its saved host and accepted the original token. |
| Relay restart and isolation | A Chromium phone page automatically rejoined after a reload, a game socket reconnect, and a relay/game restart. Two simulated matches had separate inputs. Bad codes, a second controller and stale sessions were rejected. |
| Action dispatch | The match-engine fixture produced a wide cross, a central lofted pass, a short pass and a through ball. It verified shot charge/release, a tap skill, press/release, teammate press/release, tackle arming, player switching and pause. A defensive C press produced no kick. |
| Touch input | Chromium touch emulation ran touch-down and release for the action buttons, plus steering in eight directions while holding Sprint. It checked dead-zone, partial throw, full throw, neutral release and a single down edge per tap. |
| Feedback | Simulated match status changes requested distinct tackle, goal and sprint-acceleration vibration patterns. Repeated status frames produced no repeated tackle or goal patterns. |
| Deployment files | Checked the Dockerfile's COPY sources against the build-context allowlist, unprivileged runtime user, app and diagnostics ports, startup command and health-check command. Ran the copied application files on Node 24.22.3. The probe exited 0 for a healthy idle relay and 1 for a wrong port or stopped service. Idle match readiness returned 503. |
| Package | The ZIP contains the root Dockerfile and the Unity import package. The two Unity script assets and their metadata were checked byte-for-byte against the sources used for verification. |

The Windows player used the real pad component and engine with a controlled match fixture and a separate test profile. The live project was open outside the writable workspace. A second Editor process could not initialize its headless license, so runtime testing used the isolated Windows player. The Docker engine, a deployed Coolify instance and a physical phone were unavailable. A live container build, public HTTPS/WebSocket routing, on-screen placement in the full match HUD, and tactile strength still need verification on the deployment or device.
