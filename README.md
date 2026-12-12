<div align="center">

# UltimateXO — Tactical Arena for Ultimate Tic-Tac-Toe

**A Chess.com-inspired competitive platform for Ultimate Tic-Tac-Toe featuring a Bitboard Alpha-Beta Engine, 8 Elo-Tiered Bots, Live Evaluation Bar, 10-Tier Move Classification, Game Review, Engine-Driven Virtual Coach, Deep Multi-Move Puzzles, Puzzle Rush, and Real-Time 1v1 Puzzle Battle.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-81b64c?style=for-the-badge&logo=vercel&logoColor=white)](https://ultimatexo-two.vercel.app)
[![Next.js 15](https://img.shields.io/badge/Next.js-15-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-Realtime-010101?style=for-the-badge&logo=socket.io&logoColor=white)](https://socket.io/)
[![Node 24 SQLite](https://img.shields.io/badge/Node%2024-SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://nodejs.org/)

</div>

---

## Visual Showcase

### Home Dashboard & Daily Tactical Puzzle
Quick access to Play Online, Elo Bots, Puzzle Rush, Puzzle Battle, Analysis Board, Elo overview strip, recent games with 1-click Game Review, and a daily 3–5 move tactical puzzle.

![UltimateXO Home Dashboard](docs/screenshots/home-dashboard.png)

### Game Review, Move Classification & Virtual Coach
Post-game Web Worker analysis grading every ply (`Book`, `Brilliant !!`, `Great !`, `Best ★`, `Excellent ✓`, `Good`, `Inaccuracy ?!`, `Mistake ?`, `Miss ✕`, `Blunder ??`), CAPS accuracy %, Performance Elo, clickable **Advantage Graph**, **Retry Mistake** challenge, and **Virtual Coach** commentary with animated **Show Follow-Up** lines.

![UltimateXO Game Review and Virtual Coach](docs/screenshots/game-review.png)

### Play vs 8 Elo-Calibrated Bots & Coach Mode
Challenge 8 distinct bot personalities from **Martin-XO (400 Elo)** to **StockXO (2500 Elo)** in **Challenge (Rated)** or **Coach Mode** (live Eval Bar, hover routing preview, Hints, Takebacks, and contextual bot chat quips).

![Play vs Bots with Live Eval Bar](docs/screenshots/play-bots.png)

### Deep Multi-Move Tactical Puzzles & Horizon Traps
205 depth-6 verified tactical puzzles (`700–2600` Elo) including **185 multi-move combinations (2–5 player moves / 3–9 plies)** and **90 Horizon Traps**, complete with mode filters (`Rated Adaptive`, `2 Moves`, `3 Moves`, `4+ Moves`, `Horizon Traps`), live move trail, evaluation swing, `<` / `>` **Replay Solution**, and smart tactical error feedback.

![4-Move Master Puzzle with PuzzleComboBar and Step Replay](docs/screenshots/puzzles-4move.png)

### Score-Driven Escalating Puzzle Rush
Solve under pressure across **3 Minutes**, **5 Minutes**, and **Survival** modes with 3 strikes. Difficulty scales strictly with your current score across 6 tiers (`Warm-Up` → `Club` → `Tactical` → `Expert` → `Master` → `Grandmaster`).

![Puzzle Rush Active HUD](docs/screenshots/puzzle-rush.png)

### Real-Time 1v1 Puzzle Battle
Race head-to-head on synchronized escalating 40-puzzle decks over Socket.IO with live opponent score, strike indicators, friend challenge codes (`BATTLE-XXXX`), and automatic Elo-matched Rival Bot fallback (also works seamlessly in serverless deployments).

![Real-Time 1v1 Puzzle Battle](docs/screenshots/puzzle-battle.png)

---

## Core Features

### 1. Ultimate Tic-Tac-Toe Rules & Coordinate System
- **Standard Competitive Rules**: Playing in macro board `b`, local cell `c` forces your opponent into macro board `c`. If board `c` is already won or drawn (full), the opponent receives a **Free Move** to play in any empty cell of any undecided board. Win 3 local boards in a row to win the match.
- **Chess-Style Algebraic Notation**: Macro boards `A1–C3` × local cells `a1–c3` (e.g., `B2·b2` is center cell of the center board).
- **UTTT-FEN Serialization**: Compact text representation of any position for sharing, puzzles, and importing into the Analysis Sandbox (`/analysis?fen=...`).

### 2. Bitboard AI Engine & Live Position Evaluation
- **9-Bit Bitboards & Precomputed Lookup Tables** (`src/engine/rules.ts`): O(1) `WIN_TABLE[512]` win detection and deterministic Zobrist hashing.
- **Iterative-Deepening Search** (`src/engine/search.ts`): Negamax + Alpha-Beta Pruning + Principal Variation Search (PVS) + 65k-entry Transposition Table + Killer/History heuristics + **Multi-PV (Top 3 engine lines)**.
- **Zero-Sum Symmetric Evaluator** (`src/engine/eval.ts`): Evaluates macro 2-in-a-row threats & forks, geometry-weighted local board ownership (`B2 > Corners > Edges`) scaled by live macro lines, local forks, and Free-Move tempo. Converts centipawn-equivalent scores to win probability for the vertical **Eval Bar**:
  $$\text{Win\%}(X) = \frac{100}{1 + e^{-0.0042 \cdot \text{cp}}}$$
- **Off-Thread Web Worker** (`src/workers/engine.worker.ts`): Keeps UI rendering at 60fps during live evaluation, bot moves, Multi-PV exploration, and full-game review.

### 3. 8 Elo-Tiered Bot Personalities (`src/engine/bots.ts`)

| Bot | Elo | Tier | Search Depth | Characteristics |
| --- | :---: | --- | :---: | --- |
| **Martin-XO** | `400` | Beginner | 1 | High eval noise; frequently misses routing & free-move traps |
| **Chloe** | `700` | Novice | 2 | Spots direct local 3-in-a-rows; occasional routing blunders |
| **Emir** | `1000` | Casual | 3 | Opening book enabled; blocks immediate local threats |
| **Sven** | `1300` | Club | 4 | Solid center-board control and disciplined routing |
| **Nadia** | `1600` | Tactical | 5 | Sharp macro-line hunter spotting tactical forks |
| **Viktor** | `1900` | Master | 6 | Zero random blunders; punishes free-move gifts ruthlessly |
| **Elena** | `2200` | Grandmaster | 7 | Deep multi-board calculation and strategic sacrifices |
| **StockXO** | `2500` | Engine | 10 (520ms) | Full-strength iterative deepening, zero noise, optimal book |

### 4. 10-Tier Move Classification & Virtual Coach (`src/engine/review.ts`, `src/engine/coach.ts`)

| Classification | Symbol | Criteria (Win% Loss $\Delta W$) |
| --- | :---: | --- |
| **Brilliant** | `!!` | $\Delta W \le 1.8\%$, gap to 2nd best $\ge 14\%$, involves tactical sacrifice / free-move gambit |
| **Great** | `!` | $\Delta W \le 1.5\%$, unique critical move ($\ge 14\%$ better than 2nd best) |
| **Best** | `★` | Top engine choice ($\Delta W \le 0.5\%$) or immediate macro win |
| **Excellent** | `✓` | $\Delta W \in (0.5\%, 3.0\%]$ |
| **Good** | `•` | $\Delta W \in (3.0\%, 6.0\%]$ |
| **Book** | `BK` | Established opening theory (plies 1–4) |
| **Inaccuracy** | `?!` | $\Delta W \in (6.0\%, 12.0\%]$ |
| **Mistake** | `?` | $\Delta W \in (12.0\%, 22.0\%]$ |
| **Miss** | `✕` | Failed to punish a major opponent error from the previous ply |
| **Blunder** | `??` | $\Delta W > 22\%$ or allowed forced mate / dropped forced win |

- **Virtual Coach**: 100% local, zero-API-key **14-motif tactical detector** (`MACRO_WIN_FOUND`, `MACRO_WIN_MISSED`, `FORCED_MATE_SEQUENCE`, `FREE_MOVE_GIFT`, `SMART_FREE_MOVE_SACRIFICE`, `LOCAL_BOARD_CAPTURE`, `MACRO_FORK_CREATED`, `LOCAL_FORK_CREATED`, `SAFE_ROUTING`, `DANGEROUS_ROUTING`, `ONLY_DEFENSE`, `MISSED_PUNISHMENT`, `CENTER_DOMINANCE`, `OPENING_THEORY`).

### 5. Deep Multi-Move Puzzles, Score-Driven Rush & Battle
- **205 Engine-Verified Puzzles** (`data/puzzles.seed.json`):
  - `20` Warm-up (1 move, `700–920` Elo)
  - `65` Tactical Combos (2 player moves / 3 plies, `1000–1450` Elo)
  - `70` Deep Combinations (3 player moves / 5 plies, `1450–1980` Elo)
  - `35` Master Combinations (4 player moves / 7 plies, `1950–2380` Elo)
  - `15` Grandmaster Combinations (5 player moves / 9 plies, `2250–2600` Elo)
  - Includes **90 Horizon Traps** where greedy shallow moves fail against deep refutations.
- **Score-Driven Puzzle Rush Escalation**:
  - `Score 0–2`: **Warm-Up** (`700–980` Elo, 1–2 moves)
  - `Score 3–6`: **Club** (`960–1380` Elo, 2 moves)
  - `Score 7–11`: **Tactical** (`1350–1750` Elo, 2–3 moves)
  - `Score 12–17`: **Expert** (`1700–2100` Elo, 3 moves)
  - `Score 18–24`: **Master** (`2050–2400` Elo, 3–4 moves + Horizon Traps)
  - `Score 25+`: **Grandmaster** (`2300–2650` Elo, 4–5 moves + Horizon Traps)

### 6. Dynamic Elo System, Accounts & Customization
- Separate ratings and progression history for **Rapid**, **Blitz**, **Bullet**, **Bots**, and **Puzzles** (`K = 40` provisional `<20` games, `K = 24` `<2000` Elo, `K = 16` `>=2000` Elo).
- Instant Guest sessions with 1-click **Sign Up / Claim Username** upgrade preserving all games, ratings, and Puzzle Rush high scores.
- **4 Board Themes** (`Charcoal Classic`, `Tournament Green`, `Obsidian Blue`, `Warm Walnut`) + synthesized Web Audio board sound effects.

---

## System Architecture

```mermaid
flowchart TD
    subgraph Client["Browser Client (Next.js 15 App Router + React 19)"]
        UI["Chess.com-Style Dark UI\n(UltimateBoard, EvalBar, CoachPanel, EvalGraph, PuzzleComboBar)"]
        Worker["Web Worker (engine.worker.ts)\nLive Eval, Bot Moves, Multi-PV, Game Review"]
        Audio["Web Audio Synthesizer\n(Move, Capture, Win, Strike, Tick)"]
        SocketClient["Socket.IO Client\n(Live PvP, 1v1 Puzzle Battle + Serverless Fallback)"]
    end

    subgraph Shared["Shared Pure TypeScript Core (src/engine/)"]
        Rules["Bitboard Rules & UTTT-FEN"]
        Search["Alpha-Beta + PVS + Zobrist TT + Multi-PV"]
        Review["10-Tier Move Classifier & CAPS Accuracy"]
        Coach["14-Motif Virtual Coach"]
        Bots["8 Elo Bot Profiles"]
    end

    subgraph Server["Node.js Server (server.ts) / Vercel Serverless APIs"]
        NextAPI["Next.js App Router & REST APIs\n(/api/auth, /api/games, /api/reviews, /api/puzzles, /api/leaderboard, /api/profile)"]
        Realtime["Socket.IO Matchmaker & Rooms\n(Live Online Games + 1v1 Puzzle Battle)"]
        SQLite[("Node 24 Built-in SQLite (node:sqlite)\ndata/ultimatexo.db (or /tmp on Vercel)")]
    end

    UI <--> Worker
    UI --> Audio
    UI <--> SocketClient
    Worker --> Shared
    NextAPI --> Shared
    NextAPI <--> SQLite
    SocketClient <--> Realtime
    Realtime <--> SQLite
    Realtime --> Shared
```

---

## Project Structure

```text
ultimatexo/
├── data/
│   └── puzzles.seed.json         # 205 depth-6 verified puzzles (185 multi-move, 90 horizon traps)
├── docs/screenshots/             # Showcase screenshots for README
├── scripts/
│   └── generate-puzzles.ts       # Deep multi-move tactical puzzle composer & verifier
├── server.ts                     # Custom Node.js + Next.js + Socket.IO server (port 3000)
└── src/
    ├── engine/                   # Pure TypeScript engine (shared by Browser Worker & Server)
    │   ├── rules.ts              # 9-bit bitboards, O(1) WIN_TABLE, Zobrist hashing
    │   ├── notation.ts           # Algebraic coordinates (B2·b2) & UTTT-FEN
    │   ├── eval.ts               # Symmetric heuristic evaluator & Win% sigmoid
    │   ├── search.ts             # Iterative-deepening Negamax + Alpha-Beta + PVS + Multi-PV
    │   ├── book.ts               # 4-ply opening book
    │   ├── bots.ts               # 8 Elo-tiered bots & contextual quips
    │   ├── review.ts             # 10-tier move classifier & CAPS accuracy
    │   ├── coach.ts              # 14-motif deterministic Virtual Coach
    │   └── __tests__/            # Vitest engine test suites
    ├── workers/
    │   └── engine.worker.ts      # Off-thread browser Web Worker
    ├── server/
    │   ├── db.ts                 # Built-in node:sqlite schema, migrations & auto-seed
    │   ├── elo.ts                # Dynamic K-factor Elo & rating history
    │   ├── auth.ts               # scrypt password auth, guest sessions & upgrade
    │   ├── realtime/             # Socket.IO handlers (liveGames.ts, puzzleBattle.ts)
    │   └── __tests__/            # Elo, auth, SQLite & puzzle integrity tests
    ├── components/               # UltimateBoard, EvalBar, CoachPanel, EvalGraph, PuzzleComboBar, etc.
    └── app/                      # Next.js 15 App Router pages & REST API routes
```

---

## Getting Started

### Prerequisites
- **Node.js 22.13+ or Node.js 24+** (uses built-in `node:sqlite`, zero native C++ `node-gyp` dependencies)
- **npm 10+**

### Installation & Local Development

```bash
git clone https://github.com/Datvite/ultimatexo.git
cd ultimatexo
npm install
npm run dev
```

Open **http://localhost:3000** in your browser. The SQLite database (`data/ultimatexo.db`) initializes and seeds all 205 verified puzzles automatically on startup.

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start custom Next.js + Socket.IO development server on port `3000` |
| `npm run build` | Run Next.js 15 production build |
| `npm start` | Start custom production server (`tsx server.ts --prod`) with full Socket.IO PvP |
| `npm test` | Run all Vitest unit & puzzle integrity tests |
| `npm run typecheck` | Run strict TypeScript typechecking (`tsc --noEmit`) |
| `npm run seed:puzzles` | Regenerate & verify the deep multi-move tactical puzzle bank |

### Deployment Notes (Vercel vs Full Node Server)
- **Vercel (`vercel --prod`)**: Works out-of-the-box for all pages, Web Worker AI Engine, 8 Bots, Game Review, Virtual Coach, Analysis Sandbox, Rated Puzzles, Score-Driven Puzzle Rush, and 1v1 Rival Bot Puzzle Battle. Uses `/tmp/ultimatexo.db` (ephemeral across serverless cold starts).
- **Full Persistent PvP & Database**: Run `npm run build && npm start` on any Node.js 24 host (VPS / Railway / Render / Fly.io) to enable persistent local SQLite storage and live human-vs-human Socket.IO matchmaking & Friend Challenge rooms (`GAME-XXXX`, `BATTLE-XXXX`).
