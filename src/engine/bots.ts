import { pickBookMove } from './book';
import { evaluateState } from './eval';
import { cloneState, getLegalMoves, makeMove } from './rules';
import { searchBestMove } from './search';
import { BotProfile, GameState, Move } from './types';

export const BOT_PROFILES: BotProfile[] = [
  {
    id: 'martin-xo',
    name: 'Martin-XO',
    elo: 400,
    tier: 'Beginner',
    tagline: 'Friendly beginner learning the ropes',
    description: 'Plays fast and loves corners, often overlooking free-move traps and macro threats.',
    accentColor: '#95af8a',
    depth: 1,
    timeMs: 60,
    noiseSigma: 360,
    blunderChance: 0.28,
    useBook: false,
    quips: {
      opening: [
        'Hi! Ready for some Ultimate Tic-Tac-Toe? Have fun!',
        'Wait—which mini-board do I go in again? Let’s try this one!',
      ],
      localWin: [
        'Whoa, I actually took a whole board! My kids will be proud!',
        'Nice! One mini-board down!',
      ],
      playerBlunder: [
        'Ooh, did you mean to give me a free move? Thanks!',
        'Wait, I think I see a trick here!',
      ],
      freeMoveReceived: [
        'Ooh, I get to play anywhere I want? Awesome!',
        'Free move! Now where should I put my mark...',
      ],
      botWin: ['Wait, did I just win?! Good game, rematch anytime!'],
      botLoss: ['Haha, you completely outplayed me! Well played!'],
    },
  },
  {
    id: 'chloe',
    name: 'Chloe',
    elo: 700,
    tier: 'Novice',
    tagline: 'Enthusiastic local-board collector',
    description: 'Spots immediate local 3-in-a-rows, though she rarely plans two boards ahead.',
    accentColor: '#81b64c',
    depth: 2,
    timeMs: 85,
    noiseSigma: 220,
    blunderChance: 0.16,
    useBook: false,
    quips: {
      opening: ['Let’s keep it sharp from move one!', 'Center board looks crowded already!'],
      localWin: ['Got that board locked down!', 'Small victories build big lines!'],
      playerBlunder: ['Hold on, that looks like a free ticket for me!'],
      freeMoveReceived: ['Anywhere on the board? Let me find the juiciest square!'],
      botWin: ['Yes! All those mini-boards finally lined up!'],
      botLoss: ['Whoa, nice macro setup! I didn’t see that coming.'],
    },
  },
  {
    id: 'emir',
    name: 'Emir',
    elo: 1000,
    tier: 'Casual',
    tagline: 'Tactical club regular with sharp instincts',
    description: 'Blocks direct macro threats and punishes obvious free-move blunders.',
    accentColor: '#5c8bb0',
    depth: 3,
    timeMs: 110,
    noiseSigma: 135,
    blunderChance: 0.08,
    useBook: true,
    quips: {
      opening: ['Classic opening theory. Let’s see your routing!', 'Good luck—watch where you send me.'],
      localWin: ['A solid capture. Now the macro row opens up.'],
      playerBlunder: ['You left that board wide open!'],
      freeMoveReceived: ['Free moves are dangerous in this game. Watch closely.'],
      botWin: ['Good game! Routing discipline won the day.'],
      botLoss: ['Well played! You kept me trapped in dead boards.'],
    },
  },
  {
    id: 'sven',
    name: 'Sven',
    elo: 1300,
    tier: 'Club',
    tagline: 'Positional player who controls the center',
    description: 'Fights fiercely for B2 and avoids gifting free moves unless forced.',
    accentColor: '#f5b642',
    depth: 4,
    timeMs: 145,
    noiseSigma: 75,
    blunderChance: 0.035,
    useBook: true,
    quips: {
      opening: ['Control the center, control the grid.', 'Let’s test your endgame routing.'],
      localWin: ['That square shifts the whole macro balance.'],
      playerBlunder: ['Careful—that slip lets me seize the initiative.'],
      freeMoveReceived: ['Thank you for the free tempo.'],
      botWin: ['Steady positional pressure pays off. GG!'],
      botLoss: ['Impressive tactics! You broke through my center defense.'],
    },
  },
  {
    id: 'nadia',
    name: 'Nadia',
    elo: 1600,
    tier: 'Tactical',
    tagline: 'Aggressive macro-line hunter',
    description: 'Calculates double threats across local boards and sets subtle routing traps.',
    accentColor: '#e68a2e',
    depth: 5,
    timeMs: 190,
    noiseSigma: 38,
    blunderChance: 0.012,
    useBook: true,
    quips: {
      opening: ['No mercy on the macro lines today.', 'Every cell you pick dictates my next attack.'],
      localWin: ['Claimed. Now check the diagonal!'],
      playerBlunder: ['Aha! You walked right into a routing trap!'],
      freeMoveReceived: ['Granting me a free move here might be fatal.'],
      botWin: ['Checkmate across three boards! Want a Game Review?'],
      botLoss: ['Bravo! That sacrifice completely turned the tables.'],
    },
  },
  {
    id: 'viktor',
    name: 'Viktor',
    elo: 1900,
    tier: 'Master',
    tagline: 'Cold-blooded master of forced sequences',
    description: 'Never blunders freely and ruthlessly punishes any inaccurate routing.',
    accentColor: '#1baca6',
    depth: 6,
    timeMs: 250,
    noiseSigma: 16,
    blunderChance: 0,
    useBook: true,
    quips: {
      opening: ['Precision is everything at 1900.', 'Show me your cleanest calculation.'],
      localWin: ['One step closer to the macro victory.'],
      playerBlunder: ['That inaccuracy costs you control of the board.'],
      freeMoveReceived: ['An unnecessary free move. Let me capitalize.'],
      botWin: ['Clean and clinical. Review the mistakes to level up.'],
      botLoss: ['Master-class play! You earned every point of that win.'],
    },
  },
  {
    id: 'elena',
    name: 'Elena',
    elo: 2200,
    tier: 'Grandmaster',
    tagline: 'Strategic genius of local sacrifices',
    description: 'Willingly concedes minor local boards or free moves to force unstoppable macro forks.',
    accentColor: '#a855f7',
    depth: 7,
    timeMs: 360,
    noiseSigma: 5,
    blunderChance: 0,
    useBook: true,
    quips: {
      opening: ['Grandmaster precision. Let’s play a true strategic battle.'],
      localWin: ['Every board captured serves the larger geometry.'],
      playerBlunder: ['You overlooked the deep macro counterplay.'],
      freeMoveReceived: ['I see why you thought that was safe—watch the refutation.'],
      botWin: ['A textbook demonstration of macro-board geometry.'],
      botLoss: ['Astonishing calculation. Even at 2200 I couldn’t hold that line.'],
    },
  },
  {
    id: 'stockxo',
    name: 'StockXO',
    elo: 2500,
    tier: 'Engine',
    tagline: 'Maximum-strength neural-free search engine',
    description: 'Deep iterative-deepening Alpha-Beta engine at full power. Zero noise, zero mercy.',
    accentColor: '#e56b55',
    depth: 10,
    timeMs: 520,
    noiseSigma: 0,
    blunderChance: 0,
    useBook: true,
    quips: {
      opening: ['Engine initialized. Searching optimal lines.', 'Opening book engaged.'],
      localWin: ['Evaluation advantage consolidated.'],
      playerBlunder: ['Critical error detected. Forced conversion initiated.'],
      freeMoveReceived: ['Unrestricted move granted. Calculating optimal target.'],
      botWin: ['Game concluded. Run Game Review to inspect the optimal lines.'],
      botLoss: ['Sub-optimal branch discovered. Impressive human victory.'],
    },
  },
];

export function getBotById(id: string): BotProfile {
  return BOT_PROFILES.find((b) => b.id === id) ?? BOT_PROFILES[0];
}

function gaussianNoise(sigma: number): number {
  if (sigma <= 0) return 0;
  const u1 = Math.max(1e-7, Math.random());
  const u2 = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return z * sigma;
}

export function pickBotQuip(
  bot: BotProfile,
  category: keyof BotProfile['quips']
): string | null {
  const list = bot.quips[category];
  if (!list || list.length === 0) return null;
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Selects a move calibrated to the bot's Elo tier, noise, and blunder probability.
 */
export function pickBotMove(state: GameState, bot: BotProfile): { move: Move; scoreCp: number } {
  const legal = getLegalMoves(state);
  if (legal.length === 0) {
    throw new Error('Cannot pick bot move in terminal state');
  }
  if (legal.length === 1) {
    return { move: legal[0], scoreCp: evaluateState(state) };
  }

  // Opening book
  if (bot.useBook && state.moveCount <= 2) {
    const bookMove = pickBookMove(state, bot.elo >= 2200);
    if (bookMove) {
      return { move: bookMove, scoreCp: evaluateState(state) };
    }
  }

  // Full-strength or high-rated zero/low-noise bot
  if (bot.noiseSigma === 0 && bot.blunderChance === 0) {
    const res = searchBestMove(state, {
      maxDepth: bot.depth,
      maxTimeMs: bot.timeMs,
      multiPV: 1,
    });
    return { move: res.bestMove ?? legal[0], scoreCp: res.scoreCp };
  }

  // Simulated blunder for lower Elo bots (unless only 1 move)
  if (bot.blunderChance > 0 && Math.random() < bot.blunderChance) {
    // Score all legal moves at 1-ply and pick a weak/mediocre one
    const scored = legal.map((m) => {
      const sim = cloneState(state);
      makeMove(sim, m);
      return { move: m, val: evaluateState(sim) * state.turn };
    });
    scored.sort((a, b) => a.val - b.val); // ascending = worst first
    const poolEnd = Math.max(1, Math.ceil(scored.length * 0.55));
    const pick = scored[Math.floor(Math.random() * poolEnd)];
    return { move: pick.move, scoreCp: pick.val * state.turn };
  }

  // Multi-PV search + Gaussian noise scaled to bot Elo
  const pvCount = Math.min(legal.length, bot.elo <= 1000 ? 6 : 4);
  const res = searchBestMove(state, {
    maxDepth: bot.depth,
    maxTimeMs: bot.timeMs,
    multiPV: pvCount,
  });

  if (res.lines.length === 0) {
    return { move: legal[0], scoreCp: evaluateState(state) };
  }

  // Don't add noise that misses an immediate mate-in-1 for bots >= 1000
  if (bot.elo >= 1000 && res.lines[0].mateIn !== null && Math.abs(res.lines[0].mateIn) <= 1) {
    return { move: res.lines[0].move, scoreCp: res.lines[0].scoreCp };
  }

  let chosen = res.lines[0];
  let bestNoisy = -Infinity;

  for (const line of res.lines) {
    const sideScore = line.scoreCp * state.turn;
    const noisy = sideScore + gaussianNoise(bot.noiseSigma);
    if (noisy > bestNoisy) {
      bestNoisy = noisy;
      chosen = line;
    }
  }

  return { move: chosen.move, scoreCp: chosen.scoreCp };
}
