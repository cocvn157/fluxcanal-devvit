import express from 'express';
import {
  buildSpoilerFreeShareCard,
  computeRatingTier,
  generateDailyPuzzle,
  getPrevUtcDateKey,
  getUtcDateKey,
  simulateCanalFlow,
  type RatingTier,
} from '../shared/canalEngine.js';

export interface LeaderboardEntry {
  username: string;
  movesUsed: number;
  elapsedSec: number;
  hintsUsed: number;
  streak: number;
  tier: RatingTier;
}

export interface DailyStatsSummary {
  dateKey: string;
  optimalPar: number;
  totalClears: number;
  goldClears: number;
  silverClears: number;
  bronzeClears: number;
  totalMovesSum: number;
  avgMoves: number;
}

export interface RedisLike {
  get(key: string): Promise<string | undefined | null>;
  set(key: string, value: string): Promise<unknown>;
}

export interface RedditLike {
  getCurrentUser(): Promise<{ username?: string } | null | undefined>;
  setUserFlair(opts: { subredditName: string; username: string; text: string }): Promise<unknown>;
  submitComment(opts: { id: `t1_${string}` | `t3_${string}`; text: string }): Promise<unknown>;
  submitCustomPost(opts: {
    subredditName: string;
    title: string;
    entry: string;
  }): Promise<{ id: string; url?: string }>;
}

export interface ContextLike {
  subredditName?: string;
  postId?: string;
}

export interface ServerDeps {
  redis: RedisLike;
  reddit: RedditLike;
  context: ContextLike;
}

export function isValidDateKey(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw);
}

export function sanitizeStates(raw: unknown, expectedLength: number): (0 | 1)[] | null {
  if (!Array.isArray(raw) || raw.length !== expectedLength) return null;
  const out: (0 | 1)[] = [];
  for (const item of raw) {
    if (item !== 0 && item !== 1) return null;
    out.push(item);
  }
  return out;
}

function emptyStats(dateKey: string, optimalPar: number): DailyStatsSummary {
  return {
    dateKey,
    optimalPar,
    totalClears: 0,
    goldClears: 0,
    silverClears: 0,
    bronzeClears: 0,
    totalMovesSum: 0,
    avgMoves: 0,
  };
}

export function createApp(deps: ServerDeps) {
  const { redis, reddit, context } = deps;
  const app = express();
  app.use(express.json());

  app.get('/api/init', async (req, res) => {
    try {
      const requestedDate = req.query.date;
      const todayKey = getUtcDateKey();
      const dateKey = isValidDateKey(requestedDate) ? requestedDate : todayKey;
      const puzzle = generateDailyPuzzle(dateKey);
      const user = await reddit.getCurrentUser().catch(() => null);
      const username = user?.username || 'redditor';

      const streakKey = `fluxcanal:streak:${username}`;
      const lastSolvedKey = `fluxcanal:last_solved:${username}`;
      const solvedKey = `fluxcanal:solved:${dateKey}:${username}`;
      const lbKey = `fluxcanal:leaderboard:${dateKey}`;
      const statsKey = `fluxcanal:stats:${dateKey}`;

      const [streakRaw, lastSolved, solvedRaw, lbRaw, statsRaw] = await Promise.all([
        redis.get(streakKey),
        redis.get(lastSolvedKey),
        redis.get(solvedKey),
        redis.get(lbKey),
        redis.get(statsKey),
      ]);

      const prevDay = getPrevUtcDateKey(todayKey, 1);
      let streak = parseInt(streakRaw || '0', 10) || 0;
      if (lastSolved && lastSolved !== todayKey && lastSolved !== prevDay) {
        streak = 0;
      }

      const leaderboard: LeaderboardEntry[] = lbRaw ? JSON.parse(lbRaw) : [];
      const stats: DailyStatsSummary = statsRaw
        ? JSON.parse(statsRaw)
        : emptyStats(dateKey, puzzle.optimalPar);

      res.json({
        mode: 'devvit',
        username,
        dateKey,
        todayKey,
        puzzle,
        streak,
        todayResult: solvedRaw ? JSON.parse(solvedRaw) : null,
        leaderboard: leaderboard.slice(0, 10),
        stats,
      });
    } catch (err) {
      console.error('GET /api/init error:', err);
      res.status(500).json({ error: 'Failed to initialize FluxCanal Daily state' });
    }
  });

  app.get('/api/daily-stats', async (req, res) => {
    try {
      const requestedDate = req.query.date;
      const dateKey = isValidDateKey(requestedDate) ? requestedDate : getUtcDateKey();
      const puzzle = generateDailyPuzzle(dateKey);

      const lbKey = `fluxcanal:leaderboard:${dateKey}`;
      const statsKey = `fluxcanal:stats:${dateKey}`;

      const [lbRaw, statsRaw] = await Promise.all([redis.get(lbKey), redis.get(statsKey)]);
      const leaderboard: LeaderboardEntry[] = lbRaw ? JSON.parse(lbRaw) : [];
      const stats: DailyStatsSummary = statsRaw
        ? JSON.parse(statsRaw)
        : emptyStats(dateKey, puzzle.optimalPar);

      res.json({
        dateKey,
        puzzleNumber: puzzle.puzzleNumber,
        optimalPar: puzzle.optimalPar,
        stats,
        leaderboard: leaderboard.slice(0, 10),
      });
    } catch (err) {
      console.error('GET /api/daily-stats error:', err);
      res.status(500).json({ error: 'Failed to fetch daily stats' });
    }
  });

  app.post('/api/submit-clear', async (req, res) => {
    try {
      const {
        dateKey: requestedDate,
        states: rawStates,
        movesUsed: rawMovesUsed,
        elapsedSec,
        hintsUsed,
      } = req.body as {
        dateKey?: string;
        states?: unknown;
        movesUsed?: number;
        elapsedSec?: number;
        hintsUsed?: number;
      };

      const todayKey = getUtcDateKey();
      const dateKey = isValidDateKey(requestedDate) ? requestedDate : todayKey;
      const puzzle = generateDailyPuzzle(dateKey);
      const states = sanitizeStates(rawStates, puzzle.interactiveIndices.length);

      if (!states) {
        res.status(400).json({ error: 'Invalid lock-gate states payload' });
        return;
      }

      const sim = simulateCanalFlow(puzzle, states);
      if (!sim.isSolved) {
        res.status(400).json({
          error: 'Submitted canal configuration does not balance all basins without overflow',
          satisfiedCount: sim.satisfiedCount,
          totalOutfalls: sim.totalOutfalls,
          overflowed: sim.overflowed,
        });
        return;
      }

      const user = await reddit.getCurrentUser().catch(() => null);
      const username = user?.username || 'redditor';

      const streakKey = `fluxcanal:streak:${username}`;
      const lastSolvedKey = `fluxcanal:last_solved:${username}`;
      const solvedKey = `fluxcanal:solved:${dateKey}:${username}`;
      const lbKey = `fluxcanal:leaderboard:${dateKey}`;
      const statsKey = `fluxcanal:stats:${dateKey}`;

      const [alreadySolved, lastSolved, streakRaw, lbRaw, statsRaw] = await Promise.all([
        redis.get(solvedKey),
        redis.get(lastSolvedKey),
        redis.get(streakKey),
        redis.get(lbKey),
        redis.get(statsKey),
      ]);

      let streak = parseInt(streakRaw || '0', 10) || 0;
      if (!alreadySolved && dateKey === todayKey) {
        const prevDay = getPrevUtcDateKey(dateKey, 1);
        streak = lastSolved === prevDay ? streak + 1 : 1;
        await Promise.all([
          redis.set(streakKey, String(streak)),
          redis.set(lastSolvedKey, dateKey),
        ]);
      }

      let diffCount = 0;
      for (let i = 0; i < states.length; i++) {
        if (states[i] !== puzzle.initialStates[i]) diffCount++;
      }
      const movesUsed = Math.max(diffCount, Math.floor(Number(rawMovesUsed) || diffCount));
      const safeElapsed = Math.max(1, Math.floor(Number(elapsedSec) || 1));
      const safeHints = Math.max(0, Math.floor(Number(hintsUsed) || 0));
      const tier = computeRatingTier(movesUsed, puzzle.optimalPar, safeHints);

      const resultRecord = {
        movesUsed,
        elapsedSec: safeElapsed,
        hintsUsed: safeHints,
        streak,
        tier,
        solvedAt: new Date().toISOString(),
      };

      const stats: DailyStatsSummary = statsRaw
        ? JSON.parse(statsRaw)
        : emptyStats(dateKey, puzzle.optimalPar);

      if (!alreadySolved) {
        await redis.set(solvedKey, JSON.stringify(resultRecord));
        stats.totalClears += 1;
        stats.totalMovesSum += movesUsed;
        stats.avgMoves = Number((stats.totalMovesSum / stats.totalClears).toFixed(2));
        if (tier === 'Gold') stats.goldClears += 1;
        else if (tier === 'Silver') stats.silverClears += 1;
        else stats.bronzeClears += 1;
        await redis.set(statsKey, JSON.stringify(stats));
      }

      const leaderboard: LeaderboardEntry[] = lbRaw ? JSON.parse(lbRaw) : [];
      const existingIdx = leaderboard.findIndex((e) => e.username === username);
      const entry: LeaderboardEntry = {
        username,
        movesUsed,
        elapsedSec: safeElapsed,
        hintsUsed: safeHints,
        streak,
        tier,
      };

      if (existingIdx >= 0) {
        const prev = leaderboard[existingIdx];
        const better =
          entry.movesUsed < prev.movesUsed ||
          (entry.movesUsed === prev.movesUsed && entry.hintsUsed < prev.hintsUsed) ||
          (entry.movesUsed === prev.movesUsed &&
            entry.hintsUsed === prev.hintsUsed &&
            entry.elapsedSec < prev.elapsedSec);
        if (better) {
          leaderboard[existingIdx] = entry;
        }
      } else {
        leaderboard.push(entry);
      }

      leaderboard.sort(
        (a, b) =>
          a.movesUsed - b.movesUsed ||
          a.hintsUsed - b.hintsUsed ||
          a.elapsedSec - b.elapsedSec
      );
      await redis.set(lbKey, JSON.stringify(leaderboard.slice(0, 50)));

      if (context.subredditName && username !== 'redditor') {
        await reddit
          .setUserFlair({
            subredditName: context.subredditName,
            username,
            text: `${streak}d FluxCanal Streak`,
          })
          .catch(() => {});
      }

      const shareCard = buildSpoilerFreeShareCard({
        puzzle,
        states,
        movesUsed,
        elapsedSec: safeElapsed,
        hintsUsed: safeHints,
        streak,
      });

      res.json({
        ok: true,
        streak,
        tier,
        shareCard,
        leaderboard: leaderboard.slice(0, 10),
        stats,
      });
    } catch (err) {
      console.error('POST /api/submit-clear error:', err);
      res.status(500).json({ error: 'Failed to submit FluxCanal clear' });
    }
  });

  app.post('/api/share-comment', async (req, res) => {
    try {
      const { shareCard } = req.body as { shareCard?: string };
      if (!shareCard || !context.postId) {
        res.status(400).json({ error: 'Missing shareCard or postId' });
        return;
      }
      if (!context.postId.startsWith('t1_') && !context.postId.startsWith('t3_')) {
        res.status(400).json({ error: 'Invalid postId prefix' });
        return;
      }
      await reddit.submitComment({
        id: context.postId as `t1_${string}` | `t3_${string}`,
        text: shareCard,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('POST /api/share-comment error:', err);
      res.status(500).json({ error: 'Failed to post Reddit comment' });
    }
  });

  async function createFluxCanalPost() {
    const dateKey = getUtcDateKey();
    const daily = generateDailyPuzzle(dateKey);
    return reddit.submitCustomPost({
      subredditName: context.subredditName || '',
      title: `FluxCanal #${daily.puzzleNumber} — Daily 7×7 Canal Flow-Balance Puzzle (${dateKey})`,
      entry: 'default',
    });
  }

  app.post('/internal/on-app-install', async (_req, res) => {
    try {
      const post = await createFluxCanalPost();
      res.json({ status: 'ok', postId: post.id, url: post.url });
    } catch (err) {
      console.error('POST /internal/on-app-install error:', err);
      res.status(500).json({ error: 'Failed to create FluxCanal post on install' });
    }
  });

  app.post('/internal/menu/post-create', async (_req, res) => {
    try {
      const post = await createFluxCanalPost();
      const shortId = post.id.replace(/^t3_/, '');
      res.json({
        navigateTo:
          post.url || `https://reddit.com/r/${context.subredditName}/comments/${shortId}`,
      });
    } catch (err) {
      console.error('POST /internal/menu/post-create error:', err);
      res.status(400).json({ status: 'error', message: 'Failed to create post' });
    }
  });

  return app;
}
