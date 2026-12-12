/// <reference lib="webworker" />

import { getBotById, pickBotMove } from '../engine/bots';
import { fenToState } from '../engine/notation';
import { analyzeGame, AnalyzeGameOptions } from '../engine/review';
import { searchBestMove } from '../engine/search';
import { EvalResult, GameReviewResult, Move } from '../engine/types';

export type WorkerRequest =
  | {
      type: 'EVALUATE';
      requestId: string;
      fen: string;
      maxDepth?: number;
      maxTimeMs?: number;
      multiPV?: number;
    }
  | {
      type: 'BOT_MOVE';
      requestId: string;
      fen: string;
      botId: string;
    }
  | {
      type: 'ANALYZE_GAME';
      requestId: string;
      moves: Move[];
      options?: AnalyzeGameOptions;
    };

export type WorkerResponse =
  | {
      type: 'EVAL_RESULT';
      requestId: string;
      result: EvalResult;
    }
  | {
      type: 'BOT_MOVE_RESULT';
      requestId: string;
      move: Move;
      scoreCp: number;
    }
  | {
      type: 'REVIEW_PROGRESS';
      requestId: string;
      currentPly: number;
      totalPlies: number;
    }
  | {
      type: 'REVIEW_RESULT';
      requestId: string;
      result: GameReviewResult;
    }
  | {
      type: 'ERROR';
      requestId: string;
      error: string;
    };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'EVALUATE') {
      const state = fenToState(msg.fen);
      const result = searchBestMove(state, {
        maxDepth: msg.maxDepth ?? 6,
        maxTimeMs: msg.maxTimeMs ?? 240,
        multiPV: msg.multiPV ?? 3,
      });
      const response: WorkerResponse = {
        type: 'EVAL_RESULT',
        requestId: msg.requestId,
        result,
      };
      self.postMessage(response);
      return;
    }

    if (msg.type === 'BOT_MOVE') {
      const state = fenToState(msg.fen);
      const bot = getBotById(msg.botId);
      const { move, scoreCp } = pickBotMove(state, bot);
      const response: WorkerResponse = {
        type: 'BOT_MOVE_RESULT',
        requestId: msg.requestId,
        move,
        scoreCp,
      };
      self.postMessage(response);
      return;
    }

    if (msg.type === 'ANALYZE_GAME') {
      const result = analyzeGame(msg.moves, msg.options ?? {}, (currentPly, totalPlies) => {
        const progress: WorkerResponse = {
          type: 'REVIEW_PROGRESS',
          requestId: msg.requestId,
          currentPly,
          totalPlies,
        };
        self.postMessage(progress);
      });
      const response: WorkerResponse = {
        type: 'REVIEW_RESULT',
        requestId: msg.requestId,
        result,
      };
      self.postMessage(response);
      return;
    }
  } catch (err) {
    const response: WorkerResponse = {
      type: 'ERROR',
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : 'Engine worker error',
    };
    self.postMessage(response);
  }
};
