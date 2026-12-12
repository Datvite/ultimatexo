'use client';

import { getBotById, pickBotMove } from '@/engine/bots';
import { fenToState } from '@/engine/notation';
import { analyzeGame, AnalyzeGameOptions } from '@/engine/review';
import { searchBestMove } from '@/engine/search';
import { EvalResult, GameReviewResult, Move } from '@/engine/types';
import type { WorkerRequest, WorkerResponse } from '@/workers/engine.worker';

interface PendingTask {
  resolve: (value: never) => void;
  reject: (err: Error) => void;
  onProgress?: (current: number, total: number) => void;
}

class EngineClient {
  private worker: Worker | null = null;
  private pending = new Map<string, PendingTask>();
  private seq = 0;

  private ensureWorker(): Worker | null {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
      return null;
    }
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('../workers/engine.worker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
          const msg = event.data;
          const task = this.pending.get(msg.requestId);
          if (!task) return;

          if (msg.type === 'REVIEW_PROGRESS') {
            task.onProgress?.(msg.currentPly, msg.totalPlies);
            return;
          }

          this.pending.delete(msg.requestId);
          if (msg.type === 'ERROR') {
            task.reject(new Error(msg.error));
          } else if (msg.type === 'EVAL_RESULT') {
            task.resolve(msg.result as never);
          } else if (msg.type === 'BOT_MOVE_RESULT') {
            task.resolve({ move: msg.move, scoreCp: msg.scoreCp } as never);
          } else if (msg.type === 'REVIEW_RESULT') {
            task.resolve(msg.result as never);
          }
        };
        this.worker.onerror = () => {
          // Reject pending tasks and fall back cleanly
          for (const [, task] of this.pending) {
            task.reject(new Error('Worker failed'));
          }
          this.pending.clear();
          this.worker = null;
        };
      } catch {
        return null;
      }
    }
    return this.worker;
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.seq}_${Date.now()}`;
  }

  async evaluate(
    fen: string,
    opts?: { maxDepth?: number; maxTimeMs?: number; multiPV?: number }
  ): Promise<EvalResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      const state = fenToState(fen);
      return searchBestMove(state, opts);
    }

    const requestId = this.nextId('eval');
    return new Promise<EvalResult>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
      });
      const payload: WorkerRequest = {
        type: 'EVALUATE',
        requestId,
        fen,
        maxDepth: opts?.maxDepth,
        maxTimeMs: opts?.maxTimeMs,
        multiPV: opts?.multiPV,
      };
      worker.postMessage(payload);
    }).catch(() => {
      const state = fenToState(fen);
      return searchBestMove(state, opts);
    });
  }

  async pickBotMove(fen: string, botId: string): Promise<{ move: Move; scoreCp: number }> {
    const worker = this.ensureWorker();
    if (!worker) {
      const state = fenToState(fen);
      return pickBotMove(state, getBotById(botId));
    }

    const requestId = this.nextId('bot');
    return new Promise<{ move: Move; scoreCp: number }>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
      });
      const payload: WorkerRequest = {
        type: 'BOT_MOVE',
        requestId,
        fen,
        botId,
      };
      worker.postMessage(payload);
    }).catch(() => {
      const state = fenToState(fen);
      return pickBotMove(state, getBotById(botId));
    });
  }

  async analyzeGame(
    moves: Move[],
    options?: AnalyzeGameOptions,
    onProgress?: (current: number, total: number) => void
  ): Promise<GameReviewResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      return analyzeGame(moves, options, onProgress);
    }

    const requestId = this.nextId('review');
    return new Promise<GameReviewResult>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });
      const payload: WorkerRequest = {
        type: 'ANALYZE_GAME',
        requestId,
        moves,
        options,
      };
      worker.postMessage(payload);
    }).catch(() => analyzeGame(moves, options, onProgress));
  }
}

export const engineClient = new EngineClient();
