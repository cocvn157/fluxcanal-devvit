# FluxCanal Daily

Deterministic 7×7 hydro-engineering lock-gate & reservoir flow-balance daily puzzle built for **Reddit Devvit (`@devvit/web@0.15.6`)**.

- **Live Playable Demo:** https://cocvn157.github.io/fluxcanal-devvit/
- **Demo Video:** https://cdn.jsdelivr.net/gh/cocvn157/fluxcanal-devvit@media/fluxcanal-demo.mp4
- **Repository:** https://github.com/cocvn157/fluxcanal-devvit

---

## Core Mechanics

Water enters the `7×7` concrete canal schematic from weighted **Headgates** (`+12`, `+10`, `+8`, `+6` L/s) on the top and left boundaries and flows downstream through:

- **2-Way Diverter Valves (`DIVERTER`):** Toggle between **Straight** and **90° Turn** to steer 100% of incoming flow.
- **Sluice Locks (`SLUICE`):** Toggle between **Shut** (`0` L/s held upstream) and **Open** (`100%` pass-through).
- **Weir Splitters (`WEIR`):** Passive 50/50 hydraulic dividers splitting incoming flow equally across two outlets.
- **Confluences (`PIPE`):** Merging channels that sum two incoming tributaries into one downstream outlet.
- **Basin Outfalls (`OUTFALL`):** Target reservoirs that must match exact `L/s` quotas simultaneously.
- **Blocked Spillways (`SPILLWAY`):** Hazard drains that must remain dry (`0` L/s); any water entering triggers an overflow fault.

---

## Architecture

- **`src/shared/canalEngine.ts`** — Pure TypeScript deterministic UTC generator (`FNV-1a` + `Mulberry32`), cycle-safe topological steady-state flow propagator (`simulateCanalFlow`), exact bitmask BFS shortest-move solver (`solveCanalBfs`, guaranteeing `4..10` optimal par), 1-step optimal hint engine (`getOptimalHint`), Gold/Silver/Bronze rating calculator, and spoiler-free Reddit share grid generator (`buildSpoilerFreeShareCard`).
- **`src/server/app.ts` & `src/server/index.ts`** — `@devvit/web@0.15.6` Express server with Redis-backed daily streaks, per-date leaderboards, community solve stats, Reddit user flair updates, `POST /api/share-comment`, and `/internal/on-app-install` + `/internal/menu/post-create` custom post triggers.
- **`src/client/`** — React 19 + Vite 6 + bundled `@fontsource/ibm-plex-sans` & `@fontsource/ibm-plex-mono` (`tabular-nums`) + `lucide-react` icons + Web Audio lock-gate cues, supporting Daily, 7-Day Archive, and Practice modes plus full keyboard navigation (`Arrows` + `Space`/`Enter`, `Z` Undo, `R` Reset, `H` Hint).

---

## Development & Verification

```powershell
npm.cmd install
npx.cmd tsc --noEmit
npx.cmd vitest run
npm.cmd run build
```

## License

MIT — see [LICENSE](./LICENSE).
