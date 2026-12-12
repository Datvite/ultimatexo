export type Player = 1 | -1; // 1 = X, -1 = O
export type PlayerSymbol = 'X' | 'O';
export type GameStatus = 'playing' | 'X_won' | 'O_won' | 'draw';

export interface Move {
  board: number; // 0..8 macro board index
  cell: number;  // 0..8 local cell index
}

export interface RecordedMove extends Move {
  ply: number;
  player: PlayerSymbol;
  notation: string;
  spentMs?: number;
}

export interface GameState {
  localX: number[]; // 9 bitmasks (9-bit each)
  localO: number[]; // 9 bitmasks (9-bit each)
  macroX: number;   // 9-bit bitmask of local boards won by X
  macroO: number;   // 9-bit bitmask of local boards won by O
  macroDraw: number; // 9-bit bitmask of drawn/full local boards
  turn: Player;     // 1 = X, -1 = O
  activeBoard: number; // 0..8 or -1 for Free Move
  status: GameStatus;
  moveCount: number;
  hashLo: number;
  hashHi: number;
}

export interface MultiPVLine {
  move: Move;
  notation: string;
  scoreCp: number;   // From X perspective (+ = X advantage)
  mateIn: number | null; // Positive = X mates, Negative = O mates
  winPctX: number;
  pv: Move[];
  depth: number;
}

export interface EvalResult {
  scoreCp: number;     // From X perspective
  mateIn: number | null;
  winPctX: number;     // 0..100
  bestMove: Move | null;
  pv: Move[];
  depth: number;
  nodes: number;
  lines: MultiPVLine[];
}

export type MoveClassification =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export type CoachMotif =
  | 'MACRO_WIN_FOUND'
  | 'MACRO_WIN_MISSED'
  | 'FORCED_MATE_SEQUENCE'
  | 'FREE_MOVE_GIFT'
  | 'SMART_FREE_MOVE_SACRIFICE'
  | 'LOCAL_BOARD_CAPTURE'
  | 'LOCAL_THREAT_IGNORED'
  | 'MACRO_FORK_CREATED'
  | 'LOCAL_FORK_CREATED'
  | 'CENTER_DOMINANCE'
  | 'SAFE_ROUTING'
  | 'DANGEROUS_ROUTING'
  | 'OPENING_THEORY'
  | 'ONLY_DEFENSE'
  | 'MISSED_PUNISHMENT';

export interface CoachInsight {
  headline: string;
  message: string;
  motifs: CoachMotif[];
  followUpPv: Move[];
  bestMoveText: string | null;
  playedMoveText: string;
}

export interface MoveAnalysis {
  ply: number;
  player: PlayerSymbol;
  move: Move;
  notation: string;
  fenBefore: string;
  fenAfter: string;
  classification: MoveClassification;
  evalBeforeCp: number;
  evalAfterCp: number;
  bestEvalCp: number;
  mateBefore: number | null;
  mateAfter: number | null;
  bestMate: number | null;
  winPctXBefore: number;
  winPctXAfter: number;
  bestWinPctX: number;
  winPctLoss: number; // From mover's perspective (>= 0)
  bestMove: Move | null;
  bestMoveNotation: string | null;
  secondBestGapPct: number;
  pv: Move[];
  topLines: MultiPVLine[];
  coach: CoachInsight;
  isKeyMoment: boolean;
}

export interface ClassificationSummary {
  book: number;
  brilliant: number;
  great: number;
  best: number;
  excellent: number;
  good: number;
  inaccuracy: number;
  mistake: number;
  miss: number;
  blunder: number;
}

export interface GameReviewResult {
  accuracyX: number;
  accuracyO: number;
  estimatedEloX: number;
  estimatedEloO: number;
  summaryX: ClassificationSummary;
  summaryO: ClassificationSummary;
  moves: MoveAnalysis[];
  keyMoments: number[]; // ply numbers (1-indexed)
  analyzedAt: number;
}

export interface BotProfile {
  id: string;
  name: string;
  elo: number;
  tier: 'Beginner' | 'Novice' | 'Casual' | 'Club' | 'Tactical' | 'Master' | 'Grandmaster' | 'Engine';
  tagline: string;
  description: string;
  accentColor: string;
  depth: number;
  timeMs: number;
  noiseSigma: number;
  blunderChance: number;
  useBook: boolean;
  quips: {
    opening: string[];
    localWin: string[];
    playerBlunder: string[];
    freeMoveReceived: string[];
    botWin: string[];
    botLoss: string[];
  };
}

export type BoardTheme = 'classic' | 'tournament' | 'obsidian' | 'walnut';
export type TimeControlCategory = 'bullet' | 'blitz' | 'rapid' | 'bot' | 'puzzle';
export type RushMode = 'rush3' | 'rush5' | 'survival';

export interface PuzzleRecord {
  id: string;
  fen: string;
  setupMove: Move | null;
  solutionMoves: Move[]; // [playerMove1, oppReply1, playerMove2, ...]
  playerMoveCount: number;
  rating: number;
  evalBeforeCp: number;
  evalAfterCp: number;
  evalGapCp: number;
  isHorizonTrap: boolean;
  themes: string[];
  coachHint: string;
  coachExplanation: string;
  stepExplanations: string[];
}
