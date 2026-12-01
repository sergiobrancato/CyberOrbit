# CyberOrbit

**Browser-Simulated Satellite Telemetry, Tracking & Command Ground Station**

CyberOrbit is an interactive, pure client-side spacecraft operations simulator that combines orbit propagation, pass planning, spacecraft telemetry, cryptographic command signing, ordered validation, fault injection, and a tamper-evident audit ledger in a static web application.

Built with **Next.js App Router, TypeScript, and Tailwind CSS**, with **satellite.js** for SGP4/SDP4 propagation, **tweetnacl** for Ed25519 signatures, and **lucide-react** for icons. The static export produces an `out/` directory that can be hosted on GitHub Pages with zero backend, database, or API key requirements.

> **Demonstration only:** CyberOrbit is not an operational ground station, a flight-qualified command system, or a security boundary. See [Architecture & Simulation Scope](#architecture--simulation-scope) before applying its patterns to a real mission.

![CyberOrbit Overview](https://raw.githubusercontent.com/sergiobrancato/CyberOrbit/main/public/screenshots/header-overview.png)

---

## 🛰️ What's in the App

CyberOrbit is a single-page application organized into four main panels that work together as a simulated ground segment:

| Panel | Purpose |
|-------|---------|
| **Orbital Map & Pass Geometry** | 2D world map, ground tracks, visibility footprints, look-angle telemetry, AOS/LOS prediction |
| **Spacecraft Bus Telemetry** | Real-time simulated bus state (mode, battery, RPM, temperature) |
| **Command Console & Fault Injection** | Signed command builder, canonical preview, one-click fault tests |
| **Hash-Chained Audit Ledger** | Immutable command history with tamper detection |

---

## 📋 Section Walkthrough

### 1. Header Bar — Mission Clock & Time Warp

![Header Bar](https://raw.githubusercontent.com/sergiobrancato/CyberOrbit/main/public/screenshots/header-bar.png)

The header is the topmost control surface and provides:

- **Mission Clock (UTC):** The simulated time that drives propagation, telemetry, and command timestamps. Runs at real-world speed by default and advances when the time warp is set above `1x`.
- **Simulation Scope Badge:** A permanent reminder that all Ed25519 signing, RF gating, and state validation are browser-side demonstrations. Production ground segments isolate signing keys in HSMs and enforce link/command validation on isolated ground processors and onboard flight software.
- **Time Warp Selector:** `PAUSE`, `1x`, `10x`, `60x`, `600x`. Higher speeds compress the mission clock so passes can be observed in minutes rather than hours.
- **Jump to Next AOS:** Skips the mission clock to 10 seconds before the next Acquisition of Signal event for the active satellite/station pair so a live pass entry can be observed immediately.

---

### 2. Orbital Map & Pass Geometry

![Orbital Map](https://raw.githubusercontent.com/sergiobrancato/CyberOrbit/main/public/screenshots/orbital-map.png)

This panel is the orbital visualization engine and the source of truth for the link state.

**What it shows:**

- **Satellite Selector Tabs** — Choose among five tracked spacecraft:
  - `ISS (ZARYA)` #25544 — 51.6° inclination, LEO
  - `NOAA 18` #28654 — Sun-synchronous, 98.8°
  - `NOAA 19` #33591 — Sun-synchronous, 98.9°
  - `METEOR-M2 3` #57166 — Sun-synchronous, 98.6°
  - `HUBBLE (HST)` #20580 — 28.5° inclination, LEO

- **TLE Feed Status Badge** — Indicates whether live CelesTrak data (`LIVE CELESTRAK`) or the bundled offline snapshot (`BUNDLED SNAPSHOT` / `TLE SYNC`) is active. The app requests fresh TLEs with a 4-second timeout; if any fail it silently falls back to bundled elements so the simulator always boots.

- **Ground Station Selector** — Four presets plus a custom coordinate mode:
  - Copenhagen 55.68°N, 12.57°E
  - Svalbard 78.23°N, 15.39°E
  - Kourou 5.16°N, 52.65°W
  - New Taipei 24.97°N, 121.54°E
  - Custom — Click anywhere on the map to place a custom observer

- **Elevation Mask Slider (0°–30°)** — Defines the minimum satellite elevation above the local horizon required to open the RF link. Defaults to 10°. All validation decisions reference this value.

**What the map renders:**

- **Offline land geometry** — Natural Earth 110m public-domain polygons rendered as SVG. No map tiles, no external API calls.
- **Lat/lon graticule grid** — 36° longitude and 30° latitude reference lines.
- **Past and future ground tracks** — The satellite's geodetic subpoint from −45 to +45 minutes around the current mission time, broken at the antimeridian so the track never draws a horizontal line across the map.
- **Satellite position marker** — Green cross with pulsing visibility ring.
- **Sensor footprint circle** — Dashed cyan ring representing the satellite's horizon footprint based on its instantaneous altitude.
- **Station acquisition ring** — Dashed amber ring showing the region where a satellite must be above the elevation mask for this station.

**Live look-angle telemetry bar:**

| Metric | Meaning |
|--------|---------|
| Azimuth (°) | Satellite bearing from the observer, clockwise from north |
| Elevation (°) | Satellite altitude above the local horizon |
| Slant Range (km) | Direct line-of-sight distance to the satellite |
| Altitude (km) | Satellite height above the WGS-84 ellipsoid |
| Link Status | `WINDOW_OPEN` (emerald) or `NO_LINK` (rose) |
| Next AOS / LOS Countdown | Time remaining until the next crossing of the elevation mask |

The subpoint readout at the bottom shows the satellite's instantaneous latitude/longitude, speed in km/s, and whether it is in sunlight or earth shadow.

---

### 3. Spacecraft Bus Telemetry

![Telemetry Panel](https://raw.githubusercontent.com/sergiobrancato/CyberOrbit/main/public/screenshots/telemetry-panel.png)

This panel is the deterministic spacecraft state machine. Telemetry is simulated in the browser at each time-warp tick; it is not received from a spacecraft.

**Bus Mode** — `NOMINAL`, `SAFE`, or `PAYLOAD_ACTIVE`. The mode governs which payload profiles are allowed. The simulator autonomously switches to `SAFE` when the battery drops to 4%, resetting the payload to `STANDBY`.

**Payload Mode** — One of `STANDBY`, `IMAGING_LOW_RATE`, `IMAGING_HIGH_RES`, `DOWNLINK_X_BAND`. Each profile contributes a fixed watt load to the power budget and drives the reaction wheel toward its associated target RPM.

**Battery (%)** — 0–100% with color-coded fill. The battery integrates the difference between solar watts (sunlit: ~980 W) and bus + payload + heater load over a 1200 Wh capacity. The battery drains continuously during eclipse.

**Reaction Wheel (RPM)** — 1200–4800 RPM range. The wheel blends exponentially toward a mode-dependent target RPM. `SAFE` mode forces 1200; `IMAGING_HIGH_RES` targets 4200.

**Bus Temperature (°C)** — −10 to +45 °C. The thermal model blends the bus temperature toward a target that depends on payload power, sunlight, and the heater toggle.

**Last Accepted Nonce** — The highest nonce of any command accepted by the onboard validator. Every accepted command must carry a strictly greater nonce, enforcing anti-replay protection.

A `SUNLIT` / `ECLIPSE` badge at the top-right reflects the current illumination state derived from the satellite's ECI position and a cylindrical Earth-shadow approximation.

---

### 4. Command Console & Fault Injection

![Command Console](https://raw.githubusercontent.com/sergiobrancato/CyberOrbit/main/public/screenshots/command-console.png)

This is the interactive command signing and validation surface.

**Structured Command Builder** — A dropdown selects one of five commands:

| Command | Params | Effect |
|---------|--------|--------|
| `SET_PAYLOAD_MODE` | `mode` | Changes payload mode; switches bus mode to `PAYLOAD_ACTIVE` or back to `NOMINAL` for `STANDBY` |
| `SET_BUS_MODE` | `mode` | Sets `NOMINAL` or `SAFE`; `SAFE` resets payload to `STANDBY` |
| `REACTION_WHEEL_DESAT` | `target_rpm` | Moves the reaction wheel toward the target RPM |
| `THERMAL_HEATER_TOGGLE` | `enabled` | Enables or disables the thermal heater |
| `PING_TELEMETRY` | `echo` | No state change; validates the uplink path |

**Nonce (auto-increment)** — Starts at `lastNonce + 1` and increments on every accepted command. The user can manually edit it to exercise the replay validator.

**Timestamp UTC** — Read-only; derived from the simulated mission clock. The four-stage validator rejects commands whose timestamp is more than ±30 seconds from the current mission time.

**Canonical JSON preview** — The exact UTF-8 string whose bytes are signed and hashed. Keys are lexicographically sorted recursively so the signature is deterministic regardless of input ordering.

**Ed25519 detached signature** — The 64-byte tweetnacl signature over the canonical payload. Displayed as 128 hex characters.

**Bypass RF Gate (Lab Mode)** — A toggle that overrides stage-1 link gating. Clearly badged as a lab override. Stage 2 (signature), Stage 3 (nonce), and Stage 4 (timestamp) are always enforced even when the gate is bypassed.

**Sign & Transmit Uplink** — The primary action. Evaluates the signed frame through the four-stage pipeline and either accepts it (advancing nonce and state) or rejects it (appending a `CMD_REJECT` entry to the ledger).

**One-Click Fault Injection Suite** — Four buttons that isolate each failure path:

| Button | What it does | Expected rejection |
|--------|--------------|--------------------|
| Spoof Signature | Signs a frame, then mutates a byte of the `cmd_id` before transmission | `ERR_INVALID_SIG` |
| Replay Last Nonce | Re-transmits a frame using the current `lastNonce` | `ERR_REPLAY_NONCE` |
| Expired Timestamp | Signs a frame with `timestamp_utc` shifted −120 s | `ERR_STALE_TS` |
| Out-of-Window TX | Transmits a valid frame with link `NO_LINK` and RF bypass OFF | `ERR_NO_LOS` |

**Validation result banner** — Shows `OK` with `4 / 4 STAGES PASSED` on success, or the specific rejection reason and stage number on failure.

---

### 5. Hash-Chained Audit Ledger

![Audit Ledger](https://raw.githubusercontent.com/sergiobrancato/CyberOrbit/main/public/screenshots/audit-ledger.png)

Every command attempt — accepted or rejected — is appended to this ledger. Each entry is a SHA-256 digest of the entry body including a reference to the previous entry's hash.

**Columns:**

| Column | Description |
|--------|-------------|
| Index | Zero-based block sequence number |
| UTC Timestamp | Mission clock time at evaluation |
| Event | `CMD_EXEC` (emerald) or `CMD_REJECT` (rose) |
| Reason Code | `OK`, `ERR_NO_LOS`, `ERR_INVALID_SIG`, `ERR_REPLAY_NONCE`, `ERR_STALE_TS` |
| Command | Command type and NORAD ID |
| Nonce | Nonce carried by the command frame |
| Payload SHA-256 | Digest of the canonical payload string |
| Prev Hash | `GENESIS` for index 0, otherwise the `entry_hash` of index − 1 |
| Entry Hash | SHA-256 of the unsigned entry body; click any hash to copy its full 64-character hex |

**Filter pills** — `ALL`, `CMD_EXEC`, `CMD_REJECT` to narrow the visible rows.

**Action buttons:**

- **Verify Ledger Chain** — Recomputes `prev_entry_hash` linkage and `entry_hash` across every block from index 0 to n−1. Displays `CHAIN VALID • n BLOCKS VERIFIED` or `CHAIN BROKEN • INDEX k` with a red highlight on the broken row.
- **Simulate Tamper** — Mutates the `command` field of the latest entry in memory and forces a re-render. Clicking **Verify Ledger Chain** afterwards demonstrates that the hash linkage breaks at the tampered index.
- **Reset Mission State** — Clears all `localStorage`, regenerates the operator Ed25519 keypair, resets the nonce to 0, and restores the initial `NOMINAL` spacecraft state. The ledger head reverts to `GENESIS`.

---

## 🛡️ Architecture & Simulation Scope

### What the browser demonstrates

The Ed25519 command builder, RF/line-of-sight gating, ordered state validation, fault injection, and SHA-256 ledger are **interactive demonstrations of ground-segment concepts**. They make command construction and failure behavior observable and reproducible, but they do not provide operational assurance:

- Browser-held Ed25519 private keys are available to browser JavaScript and do not provide the custody, access controls, non-exportability, audit controls, or operational key management of an HSM.
- Computed line of sight is derived from orbital geometry and simulation state. It is not measured RF link state, confirmation from a modem or ground antenna, or proof that a command was transmitted or received.
- Browser validation runs on client-supplied state, client time, and client code. A user can modify that state and execution environment.
- The localStorage ledger is useful for demonstrating hash-chain tamper detection. It is neither immutable nor an authoritative mission audit record; local storage can be edited or deleted.

Accordingly, command signing in CyberOrbit never authorizes a real transmission, and replay, timestamp, signature, and link checks in the UI must not be treated as a mission security control.

### What a production ground segment requires

An operational architecture separates these responsibilities across trusted components:

- **Protected signing:** Private keys remain isolated in HSMs or a tightly controlled signing service, with authenticated operators, authorization policy, key rotation, audit trails, and applicable approval workflows.
- **Authoritative ground processing:** Isolated ground/front-end processors enforce RF and link gating and command validation using trusted link reports, protected command state, monotonic counters, replay protection, and trusted time—not assertions from a browser.
- **Space-link security:** CCSDS Telecommand (TC) authentication and applicable mission security protocols, such as the relevant CCSDS Space Data Link Security mechanisms, are implemented with correct frame processing, sequence handling, and key management.
- **Independent onboard verification:** Flight software authenticates and verifies commands and independently checks authorization, sequence/replay state, freshness where applicable, mode constraints, and safety interlocks before execution.

A web console may visualize this workflow or submit an authenticated request to a trusted service, but it must never be the sole validator or signer for hazardous operations.

### Why a deterministic client-side deployment?

Static export keeps the simulator easy to inspect, reproduce, and deploy. The repository and lockfile define the build, GitHub Actions emits ordinary static assets, and GitHub Pages serves those assets without a custom server or mutable backend state. Given the same bundled data, simulation state, and time inputs, the client calculations are repeatable. Bundled orbital and map data also preserve the core walkthrough when external services or network access are unavailable.

This model is a deliberate tradeoff:

- **Benefits:** no backend to operate, no API keys to distribute, a small deployment footprint, and a portable offline-capable demonstration.
- **Limitations:** users control the runtime and local state; browser keys are demonstration credentials; live CelesTrak retrieval depends on network availability; and static hosting cannot provide authoritative time, protected key custody, measured RF state, persistent multi-user telemetry, or trusted command sequencing.

### Extending toward HIL or a real telemetry service

Keep orbit/link models, telemetry presentation, signing, validation, and ledger access behind explicit module boundaries. For hardware-in-the-loop (HIL) or operational integration:

1. Replace the browser key source with an authenticated signing service backed by an HSM; send only the intended canonical command request and never export HSM private keys to the client.
2. Replace simulated telemetry with authenticated, authorized streams from a backend telemetry service or HIL adapter. GitHub Pages can still host the display, while a separately operated service owns ingestion and transport.
3. Move RF/link and command validation to authoritative isolated ground services and front-end processors. Treat browser pre-checks only as user feedback and reconcile results with the authoritative decision.
4. Replace localStorage with protected, append-only audit storage where mission assurance requires it, and source time, sequence numbers, spacecraft state, and link status from trusted systems.
5. Connect hardware through controlled adapters with interlocks and independently tested failure behavior rather than allowing the static UI to address flight or RF hardware directly.

In every extension, **do not treat the browser as a security boundary**.

---

## 🔧 Local Development

### Prerequisites

- Node.js 20 or a compatible newer LTS release
- npm (the CI workflow uses the lockfile with `npm ci`)

### Install and run

```bash
npm install
npm run dev
```

Open the local URL printed by Next.js, normally [http://localhost:3000](http://localhost:3000).

### Type-check and build

```bash
npm run typecheck
npm run build
```

The static export is written to **`out/`**. Serve that directory with any static HTTP server to test the production build; no Node.js server is required after export.

---

## 📡 Data Sources

- **Orbital elements:** [CelesTrak](https://celestrak.org/) supplies live TLE data when reachable. Bundled TLE snapshots provide the offline fallback and can become stale as their epochs age.
- **Land geometry:** [Natural Earth](https://www.naturalearthdata.com/) 110m land geometry is bundled with the application. Natural Earth data is in the [public domain](https://www.naturalearthdata.com/about/terms-of-use/), enabling offline rendering without third-party map tiles.

---

## 🚀 GitHub Pages Deployment

The workflow at `.github/workflows/deploy.yml` runs on pushes to `main` and on manual `workflow_dispatch` invocations. It uses Node.js 20, installs from the npm lockfile, builds the static export, uploads `./out`, and deploys with GitHub's Pages actions.

In the repository's **Settings → Pages**, select **GitHub Actions** as the source. The workflow supplies the required `pages: write` and `id-token: write` permissions, publishes through the `github-pages` environment, and serializes deployments with the `pages` concurrency group.
