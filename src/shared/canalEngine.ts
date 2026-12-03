export const GRID_SIZE = 7;
export const CELL_COUNT = GRID_SIZE * GRID_SIZE;

export type Dir = 'N' | 'E' | 'S' | 'W';
export type RatingTier = 'Gold' | 'Silver' | 'Bronze';

export interface VoidCell {
  kind: 'VOID';
  row: number;
  col: number;
}

export interface HeadgateCell {
  kind: 'HEADGATE';
  row: number;
  col: number;
  outDir: 'S' | 'E';
  inflow: number;
  label: string;
}

export interface PipeCell {
  kind: 'PIPE';
  row: number;
  col: number;
  inDirs: Dir[];
  outDir: Dir;
}

export interface DiverterCell {
  kind: 'DIVERTER';
  row: number;
  col: number;
  inDir: Dir;
  straightDir: Dir;
  turnDir: Dir;
  interactiveIdx: number;
}

export interface SluiceCell {
  kind: 'SLUICE';
  row: number;
  col: number;
  inDir: Dir;
  outDir: Dir;
  interactiveIdx: number;
}

export interface WeirCell {
  kind: 'WEIR';
  row: number;
  col: number;
  inDir: Dir;
  outDirs: [Dir, Dir];
}

export interface OutfallCell {
  kind: 'OUTFALL';
  row: number;
  col: number;
  inDirs: Dir[];
  targetFlow: number;
  label: string;
}

export interface SpillwayCell {
  kind: 'SPILLWAY';
  row: number;
  col: number;
  inDirs: Dir[];
  label: string;
}

export type CanalCell =
  | VoidCell
  | HeadgateCell
  | PipeCell
  | DiverterCell
  | SluiceCell
  | WeirCell
  | OutfallCell
  | SpillwayCell;

export interface CanalPuzzle {
  dateKey: string;
  puzzleNumber: number;
  gridSize: number;
  cells: CanalCell[];
  interactiveIndices: number[];
  initialStates: (0 | 1)[];
  optimalPar: number;
  totalSupply: number;
  totalTarget: number;
}

export interface OutfallStatus {
  idx: number;
  row: number;
  col: number;
  label: string;
  targetFlow: number;
  actualFlow: number;
  status: 'exact' | 'under' | 'over';
}

export interface SpillwayStatus {
  idx: number;
  row: number;
  col: number;
  label: string;
  actualFlow: number;
  overflowed: boolean;
}

export interface SimulationResult {
  cellFlow: number[];
  outFlows: [number, number, number, number][]; // indexed by DirIndex N=0, E=1, S=2, W=3
  outfalls: OutfallStatus[];
  spillways: SpillwayStatus[];
  satisfiedCount: number;
  totalOutfalls: number;
  overflowed: boolean;
  cycleDetected: boolean;
  isSolved: boolean;
}

export interface BfsSolution {
  reachable: boolean;
  optimalPar: number;
  solutionStates: (0 | 1)[];
  firstMoveInteractiveIdx: number | null;
}

export interface HintRecommendation {
  interactiveIdx: number;
  cellIndex: number;
  row: number;
  col: number;
  nextState: 0 | 1;
  remainingMoves: number;
}

const DIR_INDEX: Record<Dir, number> = { N: 0, E: 1, S: 2, W: 3 };
const ALL_DIRS: Dir[] = ['N', 'E', 'S', 'W'];

export function dirDelta(dir: Dir): [number, number] {
  switch (dir) {
    case 'N':
      return [-1, 0];
    case 'E':
      return [0, 1];
    case 'S':
      return [1, 0];
    case 'W':
      return [0, -1];
  }
}

export function oppositeDir(dir: Dir): Dir {
  switch (dir) {
    case 'N':
      return 'S';
    case 'E':
      return 'W';
    case 'S':
      return 'N';
    case 'W':
      return 'E';
  }
}

export function hashStringFnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getUtcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPrevUtcDateKey(dateKey: string, daysBack: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - daysBack);
  return getUtcDateKey(dt);
}

export function getPuzzleNumber(dateKey: string): number {
  const epoch = Date.UTC(2026, 10, 1); // 2026-11-01
  const [y, m, d] = dateKey.split('-').map(Number);
  const cur = Date.UTC(y, m - 1, d);
  return Math.max(1, Math.floor((cur - epoch) / 86400000) + 1);
}

function cellAcceptsFrom(cell: CanalCell, fromDir: Dir): boolean {
  switch (cell.kind) {
    case 'PIPE':
      return cell.inDirs.includes(fromDir);
    case 'DIVERTER':
    case 'SLUICE':
    case 'WEIR':
      return cell.inDir === fromDir;
    case 'OUTFALL':
    case 'SPILLWAY':
      return cell.inDirs.includes(fromDir);
    case 'HEADGATE':
    case 'VOID':
      return false;
  }
}

function getActiveOutlets(
  cell: CanalCell,
  states: readonly (0 | 1)[],
  incomingFlow: number
): { dir: Dir; flow: number }[] {
  if (incomingFlow <= 0 && cell.kind !== 'HEADGATE') return [];

  switch (cell.kind) {
    case 'HEADGATE':
      return [{ dir: cell.outDir, flow: cell.inflow }];
    case 'PIPE':
      return [{ dir: cell.outDir, flow: incomingFlow }];
    case 'DIVERTER': {
      const st = states[cell.interactiveIdx] ?? 0;
      return [{ dir: st === 0 ? cell.straightDir : cell.turnDir, flow: incomingFlow }];
    }
    case 'SLUICE': {
      const st = states[cell.interactiveIdx] ?? 0;
      if (st === 0) return [];
      return [{ dir: cell.outDir, flow: incomingFlow }];
    }
    case 'WEIR': {
      const half = incomingFlow / 2;
      return [
        { dir: cell.outDirs[0], flow: half },
        { dir: cell.outDirs[1], flow: half },
      ];
    }
    case 'OUTFALL':
    case 'SPILLWAY':
    case 'VOID':
      return [];
  }
}

/**
 * Cycle-safe steady-state hydraulic flow propagator.
 * Uses Kahn's topological sort over the active directed graph and detects
 * any feedback cycle cleanly without infinite recursion or unbounded floats.
 */
export function simulateCanalFlow(
  puzzle: Pick<CanalPuzzle, 'gridSize' | 'cells'>,
  states: readonly (0 | 1)[]
): SimulationResult {
  const n = puzzle.gridSize;
  const total = n * n;
  const cellFlow = new Array<number>(total).fill(0);
  const outFlows: [number, number, number, number][] = Array.from({ length: total }, () => [
    0, 0, 0, 0,
  ]);

  // Build static directed adjacency over canal connections for topological order
  const adj: number[][] = Array.from({ length: total }, () => []);
  const inDegree = new Int32Array(total);

  for (let i = 0; i < total; i++) {
    const cell = puzzle.cells[i];
    if (cell.kind === 'VOID' || cell.kind === 'OUTFALL' || cell.kind === 'SPILLWAY') {
      continue;
    }
    const candidateDirs: Dir[] =
      cell.kind === 'HEADGATE'
        ? [cell.outDir]
        : cell.kind === 'PIPE'
          ? [cell.outDir]
          : cell.kind === 'SLUICE'
            ? [cell.outDir]
            : cell.kind === 'DIVERTER'
              ? [cell.straightDir, cell.turnDir]
              : [cell.outDirs[0], cell.outDirs[1]];

    for (const dir of candidateDirs) {
      const [dr, dc] = dirDelta(dir);
      const nr = cell.row + dr;
      const nc = cell.col + dc;
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      const nbIdx = nr * n + nc;
      const nbCell = puzzle.cells[nbIdx];
      if (cellAcceptsFrom(nbCell, oppositeDir(dir))) {
        adj[i].push(nbIdx);
        inDegree[nbIdx]++;
      }
    }
  }

  // Seed headgates
  for (let i = 0; i < total; i++) {
    const cell = puzzle.cells[i];
    if (cell.kind === 'HEADGATE') {
      cellFlow[i] = cell.inflow;
    }
  }

  const queue: number[] = [];
  for (let i = 0; i < total; i++) {
    if (inDegree[i] === 0) queue.push(i);
  }

  let processed = 0;
  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    processed++;
    const cell = puzzle.cells[idx];
    const flowIn = cellFlow[idx];
    const outlets = getActiveOutlets(cell, states, flowIn);

    for (const out of outlets) {
      if (out.flow <= 0) continue;
      outFlows[idx][DIR_INDEX[out.dir]] += out.flow;
      const [dr, dc] = dirDelta(out.dir);
      const nr = cell.row + dr;
      const nc = cell.col + dc;
      if (nr >= 0 && nr < n && nc >= 0 && nc < n) {
        const nbIdx = nr * n + nc;
        const nbCell = puzzle.cells[nbIdx];
        if (cellAcceptsFrom(nbCell, oppositeDir(out.dir))) {
          cellFlow[nbIdx] += out.flow;
        }
      }
    }

    for (const nbIdx of adj[idx]) {
      inDegree[nbIdx]--;
      if (inDegree[nbIdx] === 0) {
        queue.push(nbIdx);
      }
    }
  }

  const cycleDetected = processed < total;

  const outfalls: OutfallStatus[] = [];
  const spillways: SpillwayStatus[] = [];
  let satisfiedCount = 0;
  let overflowed = false;

  for (let i = 0; i < total; i++) {
    const cell = puzzle.cells[i];
    if (cell.kind === 'OUTFALL') {
      const actual = cellFlow[i];
      const status: 'exact' | 'under' | 'over' =
        actual === cell.targetFlow ? 'exact' : actual < cell.targetFlow ? 'under' : 'over';
      if (status === 'exact') satisfiedCount++;
      outfalls.push({
        idx: i,
        row: cell.row,
        col: cell.col,
        label: cell.label,
        targetFlow: cell.targetFlow,
        actualFlow: actual,
        status,
      });
    } else if (cell.kind === 'SPILLWAY') {
      const actual = cellFlow[i];
      const isOver = actual > 0;
      if (isOver) overflowed = true;
      spillways.push({
        idx: i,
        row: cell.row,
        col: cell.col,
        label: cell.label,
        actualFlow: actual,
        overflowed: isOver,
      });
    }
  }

  const isSolved =
    outfalls.length > 0 &&
    satisfiedCount === outfalls.length &&
    !overflowed &&
    !cycleDetected;

  return {
    cellFlow,
    outFlows,
    outfalls,
    spillways,
    satisfiedCount,
    totalOutfalls: outfalls.length,
    overflowed,
    cycleDetected,
    isSolved,
  };
}

function packStates(states: readonly (0 | 1)[]): number {
  let mask = 0;
  for (let i = 0; i < states.length; i++) {
    if (states[i] === 1) mask |= 1 << i;
  }
  return mask;
}

function unpackStates(mask: number, len: number): (0 | 1)[] {
  const out = new Array<0 | 1>(len);
  for (let i = 0; i < len; i++) {
    out[i] = ((mask >>> i) & 1) === 1 ? 1 : 0;
  }
  return out;
}

/**
 * Exact BFS shortest-path solver over the interactive valve/sluice bitmask space.
 */
export function solveCanalBfs(
  puzzle: Pick<CanalPuzzle, 'gridSize' | 'cells' | 'interactiveIndices' | 'initialStates'>,
  startStates?: readonly (0 | 1)[]
): BfsSolution {
  const k = puzzle.interactiveIndices.length;
  const start = startStates ?? puzzle.initialStates;
  if (k === 0) {
    const sim = simulateCanalFlow(puzzle, []);
    return {
      reachable: sim.isSolved,
      optimalPar: 0,
      solutionStates: [],
      firstMoveInteractiveIdx: null,
    };
  }
  if (k > 14) {
    throw new Error(`Interactive count ${k} exceeds BFS safety cap (14)`);
  }

  const startMask = packStates(start);
  const startSim = simulateCanalFlow(puzzle, start);
  if (startSim.isSolved) {
    return {
      reachable: true,
      optimalPar: 0,
      solutionStates: [...start],
      firstMoveInteractiveIdx: null,
    };
  }

  const totalStates = 1 << k;
  const dist = new Int16Array(totalStates).fill(-1);
  const parent = new Int32Array(totalStates).fill(-1);
  const movedBit = new Int8Array(totalStates).fill(-1);

  const queue = new Int32Array(totalStates);
  let head = 0;
  let tail = 0;

  dist[startMask] = 0;
  queue[tail++] = startMask;

  while (head < tail) {
    const mask = queue[head++];
    const d = dist[mask];

    for (let bit = 0; bit < k; bit++) {
      const nextMask = mask ^ (1 << bit);
      if (dist[nextMask] !== -1) continue;

      dist[nextMask] = d + 1;
      parent[nextMask] = mask;
      movedBit[nextMask] = bit;

      const candidateStates = unpackStates(nextMask, k);
      const sim = simulateCanalFlow(puzzle, candidateStates);
      if (sim.isSolved) {
        // Walk back to find first move
        let cur = nextMask;
        let firstBit = bit;
        while (parent[cur] !== -1 && parent[cur] !== startMask) {
          cur = parent[cur];
          firstBit = movedBit[cur];
        }
        return {
          reachable: true,
          optimalPar: d + 1,
          solutionStates: candidateStates,
          firstMoveInteractiveIdx: firstBit,
        };
      }

      queue[tail++] = nextMask;
    }
  }

  return {
    reachable: false,
    optimalPar: -1,
    solutionStates: [...start],
    firstMoveInteractiveIdx: null,
  };
}

export function getOptimalHint(
  puzzle: CanalPuzzle,
  currentStates: readonly (0 | 1)[]
): HintRecommendation | null {
  const res = solveCanalBfs(puzzle, currentStates);
  if (!res.reachable || res.firstMoveInteractiveIdx === null || res.optimalPar === 0) {
    return null;
  }
  const interactiveIdx = res.firstMoveInteractiveIdx;
  const cellIndex = puzzle.interactiveIndices[interactiveIdx];
  const row = Math.floor(cellIndex / puzzle.gridSize);
  const col = cellIndex % puzzle.gridSize;
  const nextState: 0 | 1 = currentStates[interactiveIdx] === 1 ? 0 : 1;
  return {
    interactiveIdx,
    cellIndex,
    row,
    col,
    nextState,
    remainingMoves: res.optimalPar,
  };
}

const HEADGATE_SETS: number[][] = [
  [12, 8, 6],
  [12, 10, 6],
  [14, 8, 6],
  [16, 10, 8],
  [12, 8, 8],
  [10, 8, 6],
];

function buildCandidatePuzzle(dateKey: string, attempt: number): CanalPuzzle | null {
  const rng = mulberry32(hashStringFnv1a(`fluxcanal:${dateKey}:v2:${attempt}`));
  const n = GRID_SIZE;
  const cells: CanalCell[] = Array.from({ length: CELL_COUNT }, (_, idx) => ({
    kind: 'VOID',
    row: Math.floor(idx / n),
    col: idx % n,
  }));

  // Track which cells receive flow from N and/or W, and whether an upstream Weir already split the stream
  const incomingN = new Uint8Array(CELL_COUNT);
  const incomingW = new Uint8Array(CELL_COUNT);
  const weirDepth = new Uint8Array(CELL_COUNT);

  const flowSet = HEADGATE_SETS[Math.floor(rng() * HEADGATE_SETS.length)];

  // Choose 3 headgates: 2 on top edge, 1 on left edge (or 1 top, 2 left)
  const twoTop = rng() < 0.65;
  const topCols = twoTop ? [1, 3 + Math.floor(rng() * 2)] : [1 + Math.floor(rng() * 3)];
  const leftRows = twoTop ? [1 + Math.floor(rng() * 3)] : [1, 3 + Math.floor(rng() * 2)];

  let hgIdx = 0;
  let totalSupply = 0;
  for (const c of topCols) {
    const inflow = flowSet[hgIdx % flowSet.length];
    hgIdx++;
    totalSupply += inflow;
    cells[c] = {
      kind: 'HEADGATE',
      row: 0,
      col: c,
      outDir: 'S',
      inflow,
      label: `HG-${hgIdx}`,
    };
    incomingN[1 * n + c] = 1;
  }
  for (const r of leftRows) {
    const inflow = flowSet[hgIdx % flowSet.length];
    hgIdx++;
    totalSupply += inflow;
    cells[r * n] = {
      kind: 'HEADGATE',
      row: r,
      col: 0,
      outDir: 'E',
      inflow,
      label: `HG-${hgIdx}`,
    };
    incomingW[r * n + 1] = 1;
  }

  let interactiveCount = 0;
  let diverterCount = 0;
  let sluiceCount = 0;
  let weirCount = 0;
  let confluenceCount = 0;
  const interactiveIndices: number[] = [];

  const outfallIndices: number[] = [];
  const spillwayIndices: number[] = [];

  // Process interior + boundary in strict monotonic diagonal order d = r + c
  for (let d = 2; d <= (n - 1) * 2; d++) {
    for (let r = 1; r < n; r++) {
      const c = d - r;
      if (c < 1 || c >= n) continue;
      const idx = r * n + c;
      const hasN = incomingN[idx] === 1;
      const hasW = incomingW[idx] === 1;
      if (!hasN && !hasW) continue;

      const inDirs: Dir[] = [];
      if (hasN) inDirs.push('N');
      if (hasW) inDirs.push('W');

      const onBottom = r === n - 1;
      const onRight = c === n - 1;

      if (onBottom || onRight) {
        // Sink boundary: decide if this routes further along edge or terminates as Outfall/Spillway
        const canRouteAlongEdge =
          (onBottom && !onRight && c < n - 1 && outfallIndices.length + spillwayIndices.length < 4 && rng() < 0.28) ||
          (onRight && !onBottom && r < n - 1 && outfallIndices.length + spillwayIndices.length < 4 && rng() < 0.28);

        if (canRouteAlongEdge) {
          const outDir: Dir = onBottom ? 'E' : 'S';
          cells[idx] = { kind: 'PIPE', row: r, col: c, inDirs, outDir };
          if (inDirs.length === 2) confluenceCount++;
          const [dr, dc] = dirDelta(outDir);
          const nbIdx = (r + dr) * n + (c + dc);
          if (outDir === 'S') incomingN[nbIdx] = 1;
          else incomingW[nbIdx] = 1;
          weirDepth[nbIdx] = Math.max(weirDepth[nbIdx], weirDepth[idx]);
          continue;
        }

        // Terminal sink: Outfall or Spillway
        const needMoreOutfalls = outfallIndices.length < 3;
        const needSpillway = spillwayIndices.length === 0;
        let makeSpillway = false;
        if (needSpillway && outfallIndices.length >= 2 && (onBottom || onRight)) {
          makeSpillway = rng() < 0.45;
        } else if (!needMoreOutfalls && spillwayIndices.length < 2) {
          makeSpillway = true;
        } else if (needMoreOutfalls && spillwayIndices.length < 2 && outfallIndices.length >= 1) {
          makeSpillway = rng() < 0.26;
        }

        if (makeSpillway) {
          spillwayIndices.push(idx);
          cells[idx] = {
            kind: 'SPILLWAY',
            row: r,
            col: c,
            inDirs,
            label: `Spill ${spillwayIndices.length}`,
          };
        } else {
          outfallIndices.push(idx);
          const letter = String.fromCharCode(64 + outfallIndices.length);
          cells[idx] = {
            kind: 'OUTFALL',
            row: r,
            col: c,
            inDirs,
            targetFlow: 0,
            label: `Basin ${letter}`,
          };
        }
        continue;
      }

      // Interior cell (1..n-2, 1..n-2)
      if (inDirs.length === 2) {
        // Confluence merging N + W
        confluenceCount++;
        const outDir: Dir = r >= n - 2 ? 'E' : c >= n - 2 ? 'S' : rng() < 0.5 ? 'S' : 'E';
        cells[idx] = { kind: 'PIPE', row: r, col: c, inDirs, outDir };
        const [dr, dc] = dirDelta(outDir);
        const nbIdx = (r + dr) * n + (c + dc);
        if (outDir === 'S') incomingN[nbIdx] = 1;
        else incomingW[nbIdx] = 1;
        weirDepth[nbIdx] = Math.max(weirDepth[nbIdx], weirDepth[idx]);
        continue;
      }

      // Single-input interior cell
      const inDir = inDirs[0];
      const straightDir: Dir = inDir === 'N' ? 'S' : 'E';
      const turnDir: Dir = inDir === 'N' ? 'E' : 'S';

      const canSplit =
        r < n - 1 &&
        c < n - 1 &&
        interactiveCount < 10;

      const roll = rng();

      if (canSplit && weirCount < 2 && weirDepth[idx] === 0 && roll < 0.24) {
        // Place a 50/50 Weir Splitter
        weirCount++;
        cells[idx] = { kind: 'WEIR', row: r, col: c, inDir, outDirs: ['S', 'E'] };
        const sIdx = (r + 1) * n + c;
        const eIdx = r * n + (c + 1);
        incomingN[sIdx] = 1;
        incomingW[eIdx] = 1;
        weirDepth[sIdx] = 1;
        weirDepth[eIdx] = 1;
      } else if (canSplit && interactiveCount < 10 && diverterCount < 7 && roll < 0.66) {
        // Place an interactive 2-Way Diverter Valve
        const iIdx = interactiveCount++;
        diverterCount++;
        interactiveIndices.push(idx);
        cells[idx] = {
          kind: 'DIVERTER',
          row: r,
          col: c,
          inDir,
          straightDir,
          turnDir,
          interactiveIdx: iIdx,
        };
        const sIdx = (r + 1) * n + c;
        const eIdx = r * n + (c + 1);
        incomingN[sIdx] = 1;
        incomingW[eIdx] = 1;
        weirDepth[sIdx] = Math.max(weirDepth[sIdx], weirDepth[idx]);
        weirDepth[eIdx] = Math.max(weirDepth[eIdx], weirDepth[idx]);
      } else if (interactiveCount < 10 && sluiceCount < 4 && roll < 0.85) {
        // Place an interactive Sluice Lock
        const iIdx = interactiveCount++;
        sluiceCount++;
        interactiveIndices.push(idx);
        const outDir = rng() < 0.72 ? straightDir : turnDir;
        cells[idx] = {
          kind: 'SLUICE',
          row: r,
          col: c,
          inDir,
          outDir,
          interactiveIdx: iIdx,
        };
        const [dr, dc] = dirDelta(outDir);
        const nbIdx = (r + dr) * n + (c + dc);
        if (outDir === 'S') incomingN[nbIdx] = 1;
        else incomingW[nbIdx] = 1;
        weirDepth[nbIdx] = Math.max(weirDepth[nbIdx], weirDepth[idx]);
      } else {
        // Place a fixed Pipe (straight or corner bend)
        const outDir = rng() < 0.7 ? straightDir : turnDir;
        cells[idx] = { kind: 'PIPE', row: r, col: c, inDirs: [inDir], outDir };
        const [dr, dc] = dirDelta(outDir);
        const nbIdx = (r + dr) * n + (c + dc);
        if (outDir === 'S') incomingN[nbIdx] = 1;
        else incomingW[nbIdx] = 1;
        weirDepth[nbIdx] = Math.max(weirDepth[nbIdx], weirDepth[idx]);
      }
    }
  }

  // Quality filter on topology
  if (
    interactiveCount < 6 ||
    interactiveCount > 10 ||
    diverterCount < 3 ||
    sluiceCount < 1 ||
    weirCount < 1 ||
    confluenceCount < 1 ||
    outfallIndices.length < 2 ||
    outfallIndices.length > 3 ||
    spillwayIndices.length < 1 ||
    spillwayIndices.length > 2
  ) {
    return null;
  }

  // Sample a target solution configuration where no spillway overflows and all outfalls receive >= 2 L/s
  let chosenTargetStates: (0 | 1)[] | null = null;
  for (let sample = 0; sample < 24; sample++) {
    const candidate: (0 | 1)[] = Array.from({ length: interactiveCount }, () =>
      rng() < 0.52 ? 1 : 0
    );
    const sim = simulateCanalFlow({ gridSize: n, cells }, candidate);
    if (sim.overflowed || sim.cycleDetected) continue;
    const allPositive = sim.outfalls.every((o) => o.actualFlow >= 2 && Number.isInteger(o.actualFlow));
    if (!allPositive) continue;

    // Assign targets from this valid steady state
    for (const o of sim.outfalls) {
      const cell = cells[o.idx];
      if (cell.kind === 'OUTFALL') {
        cell.targetFlow = o.actualFlow;
      }
    }
    chosenTargetStates = candidate;
    break;
  }

  if (!chosenTargetStates) return null;

  // Scramble initialStates and verify exact BFS optimalPar in [4, 10]
  const totalTarget = outfallIndices.reduce((sum, idx) => {
    const cell = cells[idx];
    return sum + (cell.kind === 'OUTFALL' ? cell.targetFlow : 0);
  }, 0);

  for (let scramble = 0; scramble < 20; scramble++) {
    const flips = 4 + Math.floor(rng() * Math.min(5, interactiveCount - 3));
    const indices = Array.from({ length: interactiveCount }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const initialStates = [...chosenTargetStates] as (0 | 1)[];
    for (let f = 0; f < flips; f++) {
      const bit = indices[f];
      initialStates[bit] = initialStates[bit] === 1 ? 0 : 1;
    }

    const basePuzzle: CanalPuzzle = {
      dateKey,
      puzzleNumber: getPuzzleNumber(dateKey),
      gridSize: n,
      cells,
      interactiveIndices,
      initialStates,
      optimalPar: 0,
      totalSupply,
      totalTarget,
    };

    const bfs = solveCanalBfs(basePuzzle, initialStates);
    if (bfs.reachable && bfs.optimalPar >= 4 && bfs.optimalPar <= 10) {
      basePuzzle.optimalPar = bfs.optimalPar;
      return basePuzzle;
    }
  }

  return null;
}

export function generateDailyPuzzle(dateKey: string = getUtcDateKey()): CanalPuzzle {
  for (let attempt = 0; attempt < 260; attempt++) {
    const puzzle = buildCandidatePuzzle(dateKey, attempt);
    if (puzzle) return puzzle;
  }
  // Deterministic fallback seed verified to exist across the attempt budget
  for (let attempt = 0; attempt < 260; attempt++) {
    const puzzle = buildCandidatePuzzle('2026-12-03', attempt);
    if (puzzle) {
      return {
        ...puzzle,
        dateKey,
        puzzleNumber: getPuzzleNumber(dateKey),
      };
    }
  }
  throw new Error(`Failed to generate FluxCanal puzzle for ${dateKey}`);
}

export function computeRatingTier(
  movesUsed: number,
  optimalPar: number,
  hintsUsed: number
): RatingTier {
  if (movesUsed <= optimalPar && hintsUsed === 0) return 'Gold';
  if (movesUsed <= optimalPar + 2 && hintsUsed <= 1) return 'Silver';
  return 'Bronze';
}

export function buildSpoilerFreeShareCard(params: {
  puzzle: CanalPuzzle;
  states: readonly (0 | 1)[];
  movesUsed: number;
  elapsedSec: number;
  hintsUsed: number;
  streak: number;
}): string {
  const { puzzle, states, movesUsed, elapsedSec, hintsUsed, streak } = params;
  const tier = computeRatingTier(movesUsed, puzzle.optimalPar, hintsUsed);
  const sim = simulateCanalFlow(puzzle, states);

  const basinLine = sim.outfalls
    .map((o) => `${o.label.replace('Basin ', '')}:${o.actualFlow}/${o.targetFlow}L`)
    .join(' | ');

  // Build compact 7x7 spoiler-free status glyph grid (no valve positions leaked)
  const rows: string[] = [];
  for (let r = 0; r < puzzle.gridSize; r++) {
    let line = '';
    for (let c = 0; c < puzzle.gridSize; c++) {
      const idx = r * puzzle.gridSize + c;
      const cell = puzzle.cells[idx];
      if (cell.kind === 'VOID') line += '⬜';
      else if (cell.kind === 'HEADGATE') line += '🟦';
      else if (cell.kind === 'OUTFALL') line += '🟩';
      else if (cell.kind === 'SPILLWAY') line += sim.cellFlow[idx] > 0 ? '🟥' : '⬛';
      else if (sim.cellFlow[idx] > 0) line += '🟦';
      else line += '⬜';
    }
    rows.push(line);
  }

  return [
    `FluxCanal #${puzzle.puzzleNumber} (${puzzle.dateKey}) — ${tier}`,
    `Moves: ${movesUsed}/${puzzle.optimalPar} | Time: ${elapsedSec}s | Hints: ${hintsUsed} | Streak: ${streak}d`,
    `Basins: ${basinLine}`,
    ...rows,
  ].join('\n');
}

export function getDirSymbol(dir: Dir): string {
  switch (dir) {
    case 'N':
      return '↑';
    case 'E':
      return '→';
    case 'S':
      return '↓';
    case 'W':
      return '←';
  }
}

export function isCellInteractive(cell: CanalCell): cell is DiverterCell | SluiceCell {
  return cell.kind === 'DIVERTER' || cell.kind === 'SLUICE';
}

export { ALL_DIRS, DIR_INDEX };
