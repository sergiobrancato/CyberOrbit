# CyberOrbit

**A three-step, browser-only satellite ground-station demo.**

[Live demo](https://sergiobrancato.github.io/CyberOrbit/) · [GitHub Pages deployment](#github-pages-deployment) · [Architecture & Simulation Scope](#architecture--simulation-scope)

CyberOrbit shows how a satellite pass becomes a cryptographically signed command and an auditable log entry. It is built for technical recruiters and engineering reviewers: the workflow is explicit, the security checks are visible, and every attack test produces a deterministic result without a backend or real spacecraft.

![CyberOrbit three-step workflow](public/screenshots/header-overview.png)

> **Demonstration only:** CyberOrbit is not an operational ground station or a security boundary. See [Architecture & Simulation Scope](#architecture--simulation-scope) before applying its patterns to a real mission.

---

## What Is in the App

The interface is organized into three numbered steps. Each step is a working module, not a static mockup.

| Step | Module | What it proves |
| --- | --- | --- |
| **1 — Track Satellite Pass** | Orbital map and link geometry | Real SGP4 propagation, ground-track rendering, pass countdown, and elevation-based link state |
| **2 — Sign & Uplink Command** | Spacecraft state strip and command console | Canonical JSON, Ed25519 signing, and a visible four-stage command firewall |
| **3 — Verify Tamper-Proof Log** | SHA-256 hash-chained audit ledger | Every command attempt is recorded; changing one record is detected at the exact index |

The app is intentionally limited to **ISS (ZARYA)** and **NOAA 19**, **four ground stations**, **three commands**, and a fixed **10° elevation mask**. Fewer choices make the mechanics easier to inspect.

---

## Quick Walkthrough

1. Click **Jump to Next Pass**. The mission clock skips to 10 seconds before the next communication window.
2. Wait for **WINDOW_OPEN**, choose a command, and click **Sign & Transmit Command**. Watch all four firewall rows turn green.
3. Scroll to Step 3, click **Verify Chain**, then **Simulate Tamper**, then **Verify Chain** again. The changed row and the chain break are highlighted in red.

If no pass is open, the three crypto tests are disabled, because the RF check always runs first. **Out-of-Window TX** is enabled only while the link is closed.

---

## Step 1 — Track Satellite Pass

![Orbital map and pass timer](public/screenshots/orbital-map.png)

This panel answers two questions: *where is the satellite?* and *when can the ground station talk to it?*

### Controls

- **Satellite tabs** — Toggle between **ISS (ZARYA)** (#25544) and **NOAA 19** (#33591).
- **Ground station selector** — Copenhagen, Svalbard, Kourou, or New Taipei. Each station has a fixed latitude, longitude, and altitude.
- **Minimum elevation** — Fixed at **10°**. The satellite must be at least 10 degrees above the local horizon for the ground station to communicate with it.
- **Refresh TLEs** — Requests current Two-Line Elements from CelesTrak. If the request fails, two valid bundled TLEs keep the demo offline-capable.

### Map and link state

The offline map uses bundled Natural Earth land polygons, so no map provider, network request, or API key is needed. It shows:

- The satellite's **ground track** from 45 minutes in the past to 45 minutes in the future, split at the antimeridian.
- The satellite's **sensor footprint** in cyan.
- The ground station's **acquisition range** in amber.
- The **ground station marker** and live satellite marker.

The telemetry strip below the map shows only four values:

| Metric | Meaning |
| --- | --- |
| **Elevation** | Satellite height above the local horizon in degrees |
| **Altitude** | Satellite height above Earth in kilometres |
| **Link Status** | `WINDOW_OPEN` when elevation is at least 10°, otherwise `NO_LINK` |
| **Pass Opens In / Pass Closes In** | Countdown to the next AOS or LOS crossing |

**AOS** means *Acquisition of Signal*: the satellite rises above the elevation mask. **LOS** means *Loss of Signal*: it falls below the mask. The mission clock controls the simulation; **Live (1x)** advances at real time, and **Pause** freezes propagation.

---

## Step 2 — Sign & Uplink Command

### Current spacecraft state

![Compact spacecraft state strip](public/screenshots/telemetry-panel.png)

The old simulated battery, reaction-wheel speed, temperature, and heater physics have been removed. The compact strip shows only the state that affects the command workflow:

- **System status** — `NOMINAL` or `SAFE_MODE`.
- **Payload** — `STANDBY`, `IMAGING`, or `DOWNLINK`.
- **Command counter** — The last accepted nonce, displayed as `#0`, `#1`, and so on.

The nonce is a number that must increase with every accepted command. Reusing an old nonce triggers the anti-replay check.

### Command console and four-stage firewall

![Signed command and firewall](public/screenshots/command-console.png)

Three commands are available, each with no parameter form to fill in:

| Command | Effect |
| --- | --- |
| `START_IMAGING` | Sets payload to `IMAGING`, system status to `NOMINAL` |
| `DOWNLINK_DATA` | Sets payload to `DOWNLINK`, system status to `NOMINAL` |
| `ENTER_SAFE_MODE` | Sets system status to `SAFE_MODE`, payload to `STANDBY` |

The console shows the auto-generated **nonce**, the mission-clock **timestamp**, the current **RF link** condition, the exact **canonical JSON payload**, and a truncated **`ed25519: …` signature pill** with click-to-copy.

The command firewall checks exactly four things in order:

1. **Satellite in Range (Elevation ≥ 10°)** — Fails with `ERR_NO_LOS` if no communication window is open.
2. **Ed25519 Signature Verified** — Fails with `ERR_INVALID_SIG` if the payload was changed after signing.
3. **Fresh Nonce (Anti-Replay)** — Fails with `ERR_REPLAY_NONCE` if the nonce is not greater than the last accepted value.
4. **Timestamp Freshness (±30s)** — Fails with `ERR_STALE_TS` if the command is more than 30 seconds away from the mission clock.

Every row shows `PASS` in emerald or `FAIL` in rose after a transmission. If an early check fails, later rows remain unreached, making the short-circuit order visible.

### Attack tests

The four one-click tests intentionally target one stage each:

| Button | Expected result | When it is available |
| --- | --- | --- |
| `Out-of-Window TX` | `ERR_NO_LOS` | Only while `NO_LINK` |
| `Spoof Signature` | `ERR_INVALID_SIG` | Only while `WINDOW_OPEN` |
| `Replay Old Nonce` | `ERR_REPLAY_NONCE` | Only while `WINDOW_OPEN` |
| `Expired Timestamp` | `ERR_STALE_TS` | Only while `WINDOW_OPEN` |

There is no RF bypass switch. The link check is always authentic, so cryptographic tests must wait for a real pass.

---

## Step 3 — Verify Tamper-Proof Log

![Broken hash chain after simulated tamper](public/screenshots/audit-ledger.png)

Every accepted or rejected command appends one ledger entry containing:

- **Index** — Zero-based block number.
- **UTC timestamp** — Mission time at evaluation.
- **Event** — `CMD_EXEC` for success or `CMD_REJECT` for failure.
- **Reason code** — `OK`, `ERR_NO_LOS`, `ERR_INVALID_SIG`, `ERR_REPLAY_NONCE`, or `ERR_STALE_TS`.
- **Command and nonce** — What was attempted.
- **Payload SHA-256** — Digest of the canonical JSON payload.
- **Prev Hash** — The previous entry's hash, or `GENESIS`.
- **Entry Hash** — SHA-256 digest of this entry's fields plus the previous hash.

Three actions demonstrate the chain:

- **Verify Chain** recomputes every link and digest. A valid log reads `CHAIN VALID • n BLOCKS VERIFIED`.
- **Simulate Tamper** mutates the latest entry's command field in memory. The next verification reports `CHAIN BROKEN • INDEX k` and highlights the broken row in red.
- **Reset Mission State** clears browser storage, regenerates the operator keypair, resets the nonce to `0`, and returns the spacecraft to `NOMINAL` with a `GENESIS` ledger.

Use the **ALL**, **CMD_EXEC**, and **CMD_REJECT** filters to narrow the table. Click any hash to copy its full 64-character value.

---

## Visual Design and Favicon

The UI uses a neutral dark-grey palette: `#09090b` page background, `#121214` panels, `#18181b` input wells, and zinc borders and text. Emerald, rose, and amber are reserved for state and outcomes. Cyan appears only on the satellite ground track and sensor footprint.

The custom 32×32 SVG favicon at [`src/app/icon.svg`](src/app/icon.svg) is a dark rounded tile with a zinc satellite, solar panels, an emerald orbital arc, and a cyan orbit line. Next.js automatically emits it as `out/icon.svg` and wires it into the page.

---

## Architecture and Simulation Scope

### What the browser demonstrates

The Ed25519 command builder, RF link gating, ordered validation, fault injection, and SHA-256 ledger are **interactive demonstrations of ground-segment concepts**. They make command construction and failure behavior observable and reproducible, but they do not provide operational assurance:

- Browser-held Ed25519 private keys are available to browser JavaScript and do not provide the custody, access controls, non-exportability, audit controls, or operational key management of an HSM.
- Computed line of sight is derived from orbital geometry and simulation state. It is not measured RF link state, confirmation from a modem or ground antenna, or proof that a command was transmitted or received.
- Browser validation runs on client-supplied state, client time, and client code. A user can modify that state and execution environment.
- The localStorage ledger is useful for demonstrating hash-chain tamper detection. It is neither immutable nor an authoritative mission audit record; local storage can be edited or deleted.

Accordingly, command signing in CyberOrbit never authorizes a real transmission, and replay, timestamp, signature, and link checks in the UI must not be treated as mission security controls.

### What a production ground segment requires

An operational architecture separates these responsibilities across trusted components:

- **Protected signing:** Private keys remain isolated in HSMs or a tightly controlled signing service, with authenticated operators, authorization policy, key rotation, audit trails, and applicable approval workflows.
- **Authoritative ground processing:** Isolated ground/front-end processors enforce RF and link gating and command validation using trusted link reports, protected command state, monotonic counters, replay protection, and trusted time—not assertions from a browser.
- **Space-link security:** CCSDS Telecommand (TC) authentication and applicable mission security protocols, such as the relevant CCSDS Space Data Link Security mechanisms, are implemented with correct frame processing, sequence handling, and key management.
- **Independent onboard verification:** Flight software authenticates and verifies commands and independently checks authorization, sequence/replay state, freshness where applicable, mode constraints, and safety interlocks before execution.

A web console may visualize this workflow or submit an authenticated request to a trusted service, but it must never be the sole validator or signer for hazardous operations.

### Why a deterministic client-side deployment?

Static export keeps the simulator easy to inspect, reproduce, and deploy. The repository and lockfile define the build, GitHub Actions emits ordinary static assets, and GitHub Pages serves those assets without a custom server or mutable backend state. Bundled orbital and map data preserve the core walkthrough when external services or network access are unavailable.

This model is a deliberate tradeoff:

- **Benefits:** no backend to operate, no API keys to distribute, a small deployment footprint, and a portable offline-capable demonstration.
- **Limitations:** users control the runtime and local state; browser keys are demonstration credentials; live CelesTrak retrieval depends on network availability; and static hosting cannot provide authoritative time, protected key custody, measured RF state, persistent multi-user telemetry, or trusted command sequencing.

### Extending toward HIL or a real telemetry service

1. Replace the browser key source with an authenticated signing service backed by an HSM; never export HSM private keys to the client.
2. Replace simulated telemetry with authenticated streams from a backend telemetry service or HIL adapter.
3. Move RF/link and command validation to authoritative isolated ground processors; treat browser checks as user feedback only.
4. Replace localStorage with protected, append-only audit storage, sourcing time and sequence numbers from trusted systems.
5. Connect hardware through controlled adapters with interlocks rather than allowing a static UI to address flight or RF hardware directly.

In every extension, **do not treat the browser as a security boundary**.

---

## Tech Stack

- **Next.js 15 App Router + React 19 + TypeScript**
- **Tailwind CSS** for the neutral zinc theme
- **satellite.js** for SGP4 propagation, geodetic subpoints, and look angles
- **tweetnacl** for browser-native Ed25519 generation, signing, and verification
- **Web Crypto SHA-256** for payload and ledger hashes
- **lucide-react** for icons
- **Natural Earth 110m** land geometry bundled for offline map rendering

No backend, database, API key, or external map tile service is used.

---

## Local Development

Requires Node.js 20 and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Verify and build the static export:

```bash
npx tsc --noEmit
npm run build
```

The deployable site is written to `out/`. It includes `out/index.html`, `out/world-land.json`, and the generated favicon at `out/icon.svg`.

---

## Data Sources

- **Orbital elements:** [CelesTrak](https://celestrak.org/) supplies current TLEs when reachable. Two bundled fallback TLEs preserve the demo offline; their accuracy degrades as their epochs age.
- **Land geometry:** [Natural Earth](https://www.naturalearthdata.com/) 110m land, in the public domain.

---

## GitHub Pages Deployment

The workflow at `.github/workflows/deploy.yml` runs on pushes to `main` and on manual dispatches. It uses Node 20, installs from the npm lockfile, builds the static export, and deploys `./out` through GitHub Pages.

For a project site, the workflow automatically sets `NEXT_PUBLIC_BASE_PATH` to the repository name so JavaScript chunks, `world-land.json`, and the favicon resolve correctly. For a root `<owner>.github.io` repository it leaves the base path empty. Select **GitHub Actions** under **Settings → Pages** once; later pushes deploy automatically.
