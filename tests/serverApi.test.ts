import { describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import {
  generateDailyPuzzle,
  getPrevUtcDateKey,
  getUtcDateKey,
  solveCanalBfs,
} from '../src/shared/canalEngine.js';
import { createApp, isValidDateKey, sanitizeStates, type ContextLike, type RedditLike, type RedisLike } from '../src/server/app.js';

function createMockServer(username = 'hydro_tester', postId = 't3_abc123') {
  const kv = new Map<string, string>();
  const comments: { id: string; text: string }[] = [];
  const flairs: { subredditName: string; username: string; text: string }[] = [];
  const createdPosts: { subredditName: string; title: string; entry: string }[] = [];

  const redis: RedisLike = {
    async get(key: string) {
      return kv.get(key) ?? null;
    },
    async set(key: string, value: string) {
      kv.set(key, value);
    },
  };

  const reddit: RedditLike = {
    async getCurrentUser() {
      return { username };
    },
    async setUserFlair(opts) {
      flairs.push(opts);
    },
    async submitComment(opts) {
      comments.push(opts);
    },
    async submitCustomPost(opts) {
      createdPosts.push(opts);
      return { id: 't3_newpost', url: `https://reddit.com/r/${opts.subredditName}/comments/newpost` };
    },
  };

  const context: ContextLike = {
    subredditName: 'fluxcanal_test',
    postId,
  };

  const app = createApp({ redis, reddit, context });
  return { app, kv, comments, flairs, createdPosts };
}

async function withServer(
  app: ReturnType<typeof createApp>,
  fn: (baseUrl: string) => Promise<void>
) {
  const server = app.listen(0);
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Server validators & Express Devvit API routes', () => {
  it('validates dateKey strings and interactive state arrays', () => {
    expect(isValidDateKey('2026-12-03')).toBe(true);
    expect(isValidDateKey('2026-12-3')).toBe(false);
    expect(isValidDateKey(123)).toBe(false);

    expect(sanitizeStates([0, 1, 0], 3)).toEqual([0, 1, 0]);
    expect(sanitizeStates([0, 2, 0], 3)).toBeNull();
    expect(sanitizeStates([0, 1], 3)).toBeNull();
    expect(sanitizeStates('bad', 3)).toBeNull();
  });

  it('initializes daily puzzle state via GET /api/init', async () => {
    const { app } = createMockServer();
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/init?date=2026-12-03`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        mode: string;
        username: string;
        dateKey: string;
        puzzle: { optimalPar: number };
        streak: number;
      };
      expect(body.mode).toBe('devvit');
      expect(body.username).toBe('hydro_tester');
      expect(body.dateKey).toBe('2026-12-03');
      expect(body.puzzle.optimalPar).toBeGreaterThanOrEqual(4);
      expect(body.streak).toBe(0);
    });
  });

  it('rejects unsolved submissions on POST /api/submit-clear', async () => {
    const { app } = createMockServer();
    const puzzle = generateDailyPuzzle('2026-12-03');
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/submit-clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: '2026-12-03',
          states: puzzle.initialStates,
          movesUsed: 1,
          elapsedSec: 12,
          hintsUsed: 0,
        }),
      });
      expect(res.status).toBe(400);
      const err = (await res.json()) as { error: string };
      expect(err.error).toContain('does not balance');
    });
  });

  it('accepts solved submission, increments streak, updates leaderboard & flair, and serves stats', async () => {
    const { app, kv, flairs } = createMockServer();
    const todayKey = getUtcDateKey();
    const prevKey = getPrevUtcDateKey(todayKey, 1);
    kv.set('fluxcanal:streak:hydro_tester', '2');
    kv.set('fluxcanal:last_solved:hydro_tester', prevKey);

    const puzzle = generateDailyPuzzle(todayKey);
    const bfs = solveCanalBfs(puzzle);

    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/submit-clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: todayKey,
          states: bfs.solutionStates,
          movesUsed: puzzle.optimalPar,
          elapsedSec: 28,
          hintsUsed: 0,
        }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        ok: boolean;
        streak: number;
        tier: string;
        shareCard: string;
        leaderboard: { username: string; movesUsed: number }[];
        stats: { totalClears: number; goldClears: number };
      };
      expect(body.ok).toBe(true);
      expect(body.streak).toBe(3);
      expect(body.tier).toBe('Gold');
      expect(body.shareCard).toContain('FluxCanal #');
      expect(body.leaderboard[0].username).toBe('hydro_tester');
      expect(body.stats.totalClears).toBe(1);
      expect(body.stats.goldClears).toBe(1);
      expect(flairs[0]?.text).toBe('3d FluxCanal Streak');

      const statsRes = await fetch(`${base}/api/daily-stats?date=${todayKey}`);
      expect(statsRes.status).toBe(200);
      const statsBody = (await statsRes.json()) as { stats: { totalClears: number } };
      expect(statsBody.stats.totalClears).toBe(1);
    });
  });

  it('posts share-comment and triggers internal Devvit endpoints', async () => {
    const { app, comments, createdPosts } = createMockServer();
    await withServer(app, async (base) => {
      const shareRes = await fetch(`${base}/api/share-comment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shareCard: 'FluxCanal #33 — Gold' }),
      });
      expect(shareRes.status).toBe(200);
      expect(comments).toHaveLength(1);

      const installRes = await fetch(`${base}/internal/on-app-install`, { method: 'POST' });
      expect(installRes.status).toBe(200);
      const menuRes = await fetch(`${base}/internal/menu/post-create`, { method: 'POST' });
      expect(menuRes.status).toBe(200);
      expect(createdPosts).toHaveLength(2);
    });
  });

  it('resets stale streak when last solved date is older than yesterday', async () => {
    const { app, kv } = createMockServer('stale_user');
    const todayKey = getUtcDateKey();
    const threeDaysAgo = getPrevUtcDateKey(todayKey, 3);
    kv.set('fluxcanal:streak:stale_user', '9');
    kv.set('fluxcanal:last_solved:stale_user', threeDaysAgo);

    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/init?date=${todayKey}`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { streak: number };
      expect(body.streak).toBe(0);
    });
  });
});
