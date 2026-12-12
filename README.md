# UltimateXO — Tactical Arena for Ultimate Tic-Tac-Toe

A Chess.com-inspired full-stack competitive platform for **Ultimate Tic-Tac-Toe**, built with **Next.js 15**, **React 19**, **TypeScript**, **Tailwind CSS**, **Socket.IO**, **Web Workers**, and **Node.js built-in SQLite (`node:sqlite`)**.

## Features

- **Bitboard AI Engine & Live Eval Bar**: Iterative-deepening Negamax + Alpha-Beta + PVS + Zobrist Transposition Table + Multi-PV (Top 3 lines) running off-thread in a Web Worker.
- **8 Elo-Tiered Bots (`400`–`2500` Elo)**: Martin-XO, Chloe, Emir, Sven, Nadia, Viktor, Elena, and StockXO with Challenge (Rated) and Coach Modes.
- **Move Classification & Game Review**: 10 move grades (`Book`, `Brilliant !!`, `Great !`, `Best ★`, `Excellent ✓`, `Good`, `Inaccuracy ?!`, `Mistake ?`, `Miss ✕`, `Blunder ??`), CAPS accuracy %, Performance Elo, clickable Advantage Graph, Retry Mistake mode, and Analysis Sandbox.
- **Engine-Driven Virtual Coach**: Local 14-motif tactical analyzer with coordinate-specific explanations and animated **Show Follow-Up** PV lines.
- **Deep Multi-Move Tactical Puzzles (`700`–`2600` Elo)**: 205 verified puzzles (185 multi-move combinations of 2–5 player moves + 90 Horizon Traps), Rated Adaptive & practice filters, **Score-Driven Escalating Puzzle Rush** (3m / 5m / Survival), and **1v1 Puzzle Battle**.
- **Player Elo & Profiles**: Separate ratings for Rapid, Blitz, Bullet, Bot, and Puzzles, rating history charts, Global Leaderboard, and instant Guest-to-Account registration.

## Local Development

```bash
npm install
npm run seed:puzzles
npm run dev
```

Open `http://localhost:3000`.

## Testing & Production Build

```bash
npm test
npm run typecheck
npm run build
npm start
```
