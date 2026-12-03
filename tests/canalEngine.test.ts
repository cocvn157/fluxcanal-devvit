import { describe, expect, it } from 'vitest';
import {
  buildSpoilerFreeShareCard,
  CELL_COUNT,
  computeRatingTier,
  dirDelta,
  generateDailyPuzzle,
  getOptimalHint,
  getPrevUtcDateKey,
  getPuzzleNumber,
  getUtcDateKey,
  GRID_SIZE,
  hashStringFnv1a,
  mulberry32,
  oppositeDir,
  simulateCanalFlow,
  solveCanalBfs,
  type CanalCell,
} from '../src/shared/canalEngine.js';

function makeVoidGrid(): CanalCell[] {
  return Array.from({ length: CELL_COUNT }, (_, idx) => ({
    kind: 'VOID',
    row: Math.floor(idx / GRID_SIZE),
    col: idx % GRID_SIZE,
  }));
}

describe('canalEngine primitives & date helpers', () => {
  it('computes dirDelta and oppositeDir for all cardinal directions', () => {
    expect(dirDelta('N')).toEqual([-1, 0]);
    expect(dirDelta('E')).toEqual([0, 1]);
    expect(dirDelta('S')).toEqual([1, 0]);
    expect(dirDelta('W')).toEqual([0, -1]);
    expect(oppositeDir('N')).toBe('S');
    expect(oppositeDir('S')).toBe('N');
    expect(oppositeDir('E')).toBe('W');
    expect(oppositeDir('W')).toBe('E');
  });

  it('produces deterministic FNV-1a hashes and Mulberry32 sequences', () => {
    expect(hashStringFnv1a('fluxcanal:2026-12-03')).toBe(hashStringFnv1a('fluxcanal:2026-12-03'));
    expect(hashStringFnv1a('fluxcanal:2026-12-03')).not.toBe(hashStringFnv1a('fluxcanal:2026-12-04'));
    const r1 = mulberry32(42);
    const r2 = mulberry32(42);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
  });

  it('formats UTC date keys, previous dates, and monotonically increasing puzzle numbers', () => {
    expect(getUtcDateKey(new Date(Date.UTC(2026, 11, 3)))).toBe('2026-12-03');
    expect(getPrevUtcDateKey('2026-12-01', 1)).toBe('2026-11-30');
    expect(getPrevUtcDateKey('2026-01-01', 1)).toBe('2025-12-31');
    expect(getPuzzleNumber('2026-12-04')).toBe(getPuzzleNumber('2026-12-03') + 1);
  });
});

describe('simulateCanalFlow hydraulic physics', () => {
  it('routes flow through a Weir 50/50 splitter, Diverter, Sluice, Confluence, and Outfalls', () => {
    const cells = makeVoidGrid();
    // (0,1) Headgate +12 S -> (1,1) Weir -> S:(2,1) & E:(1,2)
    cells[1] = { kind: 'HEADGATE', row: 0, col: 1, outDir: 'S', inflow: 12, label: 'HG-1' };
    cells[1 * 7 + 1] = { kind: 'WEIR', row: 1, col: 1, inDir: 'N', outDirs: ['S', 'E'] };
    // (2,1) Sluice (idx 0) N->S -> (3,1) Outfall A (target 6)
    cells[2 * 7 + 1] = { kind: 'SLUICE', row: 2, col: 1, inDir: 'N', outDir: 'S', interactiveIdx: 0 };
    cells[3 * 7 + 1] = { kind: 'OUTFALL', row: 3, col: 1, inDirs: ['N'], targetFlow: 6, label: 'Basin A' };
    // (1,2) Diverter (idx 1) W -> straight E:(1,3) Spillway, turn S:(2,2) Outfall B (target 6)
    cells[1 * 7 + 2] = {
      kind: 'DIVERTER',
      row: 1,
      col: 2,
      inDir: 'W',
      straightDir: 'E',
      turnDir: 'S',
      interactiveIdx: 1,
    };
    cells[1 * 7 + 3] = { kind: 'SPILLWAY', row: 1, col: 3, inDirs: ['W'], label: 'Spill 1' };
    cells[2 * 7 + 2] = { kind: 'OUTFALL', row: 2, col: 2, inDirs: ['N'], targetFlow: 6, label: 'Basin B' };

    // State [0, 0]: Sluice closed, Diverter straight into Spillway
    const s0 = simulateCanalFlow({ gridSize: 7, cells }, [0, 0]);
    expect(s0.isSolved).toBe(false);
    expect(s0.overflowed).toBe(true);
    expect(s0.spillways[0].actualFlow).toBe(6);
    expect(s0.outfalls[0].actualFlow).toBe(0);
    expect(s0.outfalls[1].actualFlow).toBe(0);

    // State [1, 1]: Sluice open, Diverter turned into Basin B
    const s1 = simulateCanalFlow({ gridSize: 7, cells }, [1, 1]);
    expect(s1.isSolved).toBe(true);
    expect(s1.overflowed).toBe(false);
    expect(s1.satisfiedCount).toBe(2);
    expect(s1.outfalls[0].status).toBe('exact');
    expect(s1.outfalls[1].status).toBe('exact');
  });

  it('merges two streams accurately at a Confluence pipe', () => {
    const cells = makeVoidGrid();
    cells[1] = { kind: 'HEADGATE', row: 0, col: 1, outDir: 'S', inflow: 8, label: 'HG-1' };
    cells[7] = { kind: 'HEADGATE', row: 1, col: 0, outDir: 'E', inflow: 6, label: 'HG-2' };
    cells[1 * 7 + 1] = { kind: 'PIPE', row: 1, col: 1, inDirs: ['N', 'W'], outDir: 'S' };
    cells[2 * 7 + 1] = { kind: 'OUTFALL', row: 2, col: 1, inDirs: ['N'], targetFlow: 14, label: 'Basin A' };

    const sim = simulateCanalFlow({ gridSize: 7, cells }, []);
    expect(sim.isSolved).toBe(true);
    expect(sim.outfalls[0].actualFlow).toBe(14);
  });

  it('detects and safely terminates on synthetic directed cycles without hanging', () => {
    const cells = makeVoidGrid();
    cells[1] = { kind: 'HEADGATE', row: 0, col: 1, outDir: 'S', inflow: 10, label: 'HG-1' };
    cells[1 * 7 + 1] = { kind: 'PIPE', row: 1, col: 1, inDirs: ['N', 'S'], outDir: 'E' };
    cells[1 * 7 + 2] = { kind: 'PIPE', row: 1, col: 2, inDirs: ['W'], outDir: 'S' };
    cells[2 * 7 + 2] = { kind: 'PIPE', row: 2, col: 2, inDirs: ['N'], outDir: 'W' };
    cells[2 * 7 + 1] = { kind: 'PIPE', row: 2, col: 1, inDirs: ['E'], outDir: 'N' };

    const sim = simulateCanalFlow({ gridSize: 7, cells }, []);
    expect(sim.cycleDetected).toBe(true);
    expect(sim.isSolved).toBe(false);
  });
});

describe('BFS solver & optimal hint engine', () => {
  it('computes exact optimalPar and 1-step hints on a multi-gate puzzle', () => {
    const puzzle = generateDailyPuzzle('2026-12-03');
    const bfs = solveCanalBfs(puzzle);
    expect(bfs.reachable).toBe(true);
    expect(bfs.optimalPar).toBeGreaterThanOrEqual(4);
    expect(bfs.optimalPar).toBeLessThanOrEqual(10);

    let cur = [...puzzle.initialStates] as (0 | 1)[];
    for (let step = 0; step < bfs.optimalPar; step++) {
      const hint = getOptimalHint(puzzle, cur);
      expect(hint).not.toBeNull();
      expect(hint!.remainingMoves).toBe(bfs.optimalPar - step);
      cur[hint!.interactiveIdx] = hint!.nextState;
    }

    const finalSim = simulateCanalFlow(puzzle, cur);
    expect(finalSim.isSolved).toBe(true);
    expect(getOptimalHint(puzzle, cur)).toBeNull();
  });
});

describe('Daily deterministic puzzle generator across 30 UTC days + Practice seeds', () => {
  const sampleDates = Array.from({ length: 42 }, (_, i) => getPrevUtcDateKey('2026-12-20', i));

  it.each(sampleDates)('generates a valid, solvable, integer-flow puzzle for %s', (dateKey) => {
    const p1 = generateDailyPuzzle(dateKey);
    const p2 = generateDailyPuzzle(dateKey);
    expect(p1).toEqual(p2);
    expect(p1.gridSize).toBe(7);
    expect(p1.cells.length).toBe(49);
    expect(p1.optimalPar).toBeGreaterThanOrEqual(4);
    expect(p1.optimalPar).toBeLessThanOrEqual(10);
    expect(p1.interactiveIndices.length).toBeGreaterThanOrEqual(6);
    expect(p1.interactiveIndices.length).toBeLessThanOrEqual(10);

    const startSim = simulateCanalFlow(p1, p1.initialStates);
    expect(startSim.isSolved).toBe(false);

    const bfs = solveCanalBfs(p1);
    expect(bfs.reachable).toBe(true);
    expect(bfs.optimalPar).toBe(p1.optimalPar);

    const solvedSim = simulateCanalFlow(p1, bfs.solutionStates);
    expect(solvedSim.isSolved).toBe(true);
    expect(solvedSim.overflowed).toBe(false);
    expect(solvedSim.outfalls.length).toBeGreaterThanOrEqual(2);
    expect(solvedSim.outfalls.length).toBeLessThanOrEqual(3);
    expect(solvedSim.spillways.length).toBeGreaterThanOrEqual(1);
    for (const o of solvedSim.outfalls) {
      expect(Number.isInteger(o.actualFlow)).toBe(true);
      expect(o.actualFlow).toBeGreaterThanOrEqual(2);
    }
  });

  it('generates distinct puzzles for practice seeds', () => {
    const a = generateDailyPuzzle('practice-1');
    const b = generateDailyPuzzle('practice-2');
    expect(a.cells).not.toEqual(b.cells);
    expect(solveCanalBfs(a).reachable).toBe(true);
    expect(solveCanalBfs(b).reachable).toBe(true);
  });
});

describe('Rating tiers & spoiler-free Reddit share card', () => {
  it('computes Gold / Silver / Bronze tiers strictly', () => {
    expect(computeRatingTier(5, 5, 0)).toBe('Gold');
    expect(computeRatingTier(4, 5, 0)).toBe('Gold');
    expect(computeRatingTier(5, 5, 1)).toBe('Silver');
    expect(computeRatingTier(7, 5, 0)).toBe('Silver');
    expect(computeRatingTier(8, 5, 0)).toBe('Bronze');
    expect(computeRatingTier(5, 5, 2)).toBe('Bronze');
  });

  it('builds a spoiler-free 7x7 status grid share card', () => {
    const puzzle = generateDailyPuzzle('2026-12-03');
    const bfs = solveCanalBfs(puzzle);
    const card = buildSpoilerFreeShareCard({
      puzzle,
      states: bfs.solutionStates,
      movesUsed: puzzle.optimalPar,
      elapsedSec: 42,
      hintsUsed: 0,
      streak: 3,
    });
    expect(card).toContain(`FluxCanal #${puzzle.puzzleNumber} (2026-12-03) — Gold`);
    expect(card).toContain(`Moves: ${puzzle.optimalPar}/${puzzle.optimalPar}`);
    expect(card).toContain('Streak: 3d');
    expect(card.split('\n').length).toBe(10); // 3 header lines + 7 grid rows
  });

  it('handles unreachable BFS configurations cleanly and exposes direction helpers', async () => {
    const { getDirSymbol, isCellInteractive } = await import('../src/shared/canalEngine.js');
    expect(getDirSymbol('N')).toBe('↑');
    expect(getDirSymbol('E')).toBe('→');
    expect(getDirSymbol('S')).toBe('↓');
    expect(getDirSymbol('W')).toBe('←');

    const cells = makeVoidGrid();
    cells[1] = { kind: 'HEADGATE', row: 0, col: 1, outDir: 'S', inflow: 6, label: 'HG-1' };
    cells[1 * 7 + 1] = { kind: 'SLUICE', row: 1, col: 1, inDir: 'N', outDir: 'S', interactiveIdx: 0 };
    cells[2 * 7 + 1] = { kind: 'OUTFALL', row: 2, col: 1, inDirs: ['N'], targetFlow: 99, label: 'Basin A' };
    expect(isCellInteractive(cells[1 * 7 + 1])).toBe(true);
    expect(isCellInteractive(cells[1])).toBe(false);

    const bfs = solveCanalBfs({
      gridSize: 7,
      cells,
      interactiveIndices: [1 * 7 + 1],
      initialStates: [0],
    });
    expect(bfs.reachable).toBe(false);
    expect(bfs.optimalPar).toBe(-1);
    expect(bfs.firstMoveInteractiveIdx).toBeNull();
  });
});
