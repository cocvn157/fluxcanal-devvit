import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Copy,
  Droplets,
  HelpCircle,
  Lightbulb,
  RotateCcw,
  Send,
  Shuffle,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildSpoilerFreeShareCard,
  computeRatingTier,
  generateDailyPuzzle,
  getOptimalHint,
  getPrevUtcDateKey,
  getUtcDateKey,
  simulateCanalFlow,
  type CanalPuzzle,
  type RatingTier,
} from '../shared/canalEngine';
import type { DailyStatsSummary, LeaderboardEntry } from '../server/app';
import { CanalGrid } from './components/CanalGrid';
import { playLockGateSound } from './utils/sound';

type GameMode = 'daily' | 'archive' | 'practice';

interface StoredClear {
  movesUsed: number;
  elapsedSec: number;
  hintsUsed: number;
  tier: RatingTier;
  streak: number;
  shareCard: string;
}

const STORAGE_PREFIX = 'fluxcanal:local:v1:';

function readLocalClear(key: string): StoredClear | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}clear:${key}`);
    return raw ? (JSON.parse(raw) as StoredClear) : null;
  } catch {
    return null;
  }
}

function writeLocalClear(key: string, val: StoredClear) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}clear:${key}`, JSON.stringify(val));
  } catch {
    // ignore storage errors
  }
}

export const App: React.FC = () => {
  const todayKey = useMemo(() => getUtcDateKey(), []);
  const archiveDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => getPrevUtcDateKey(todayKey, i)),
    [todayKey]
  );

  const [mode, setMode] = useState<GameMode>('daily');
  const [activeKey, setActiveKey] = useState<string>(todayKey);
  const [practiceCounter, setPracticeCounter] = useState<number>(1);
  const [puzzle, setPuzzle] = useState<CanalPuzzle>(() => generateDailyPuzzle(todayKey));
  const [states, setStates] = useState<(0 | 1)[]>(() => puzzle.initialStates);
  const [history, setHistory] = useState<(0 | 1)[][]>([]);
  const [movesUsed, setMovesUsed] = useState<number>(0);
  const [hintsUsed, setHintsUsed] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [focusedCellIdx, setFocusedCellIdx] = useState<number | null>(
    () => puzzle.interactiveIndices[0] ?? null
  );
  const [hintCellIdx, setHintCellIdx] = useState<number | null>(null);
  const [showRules, setShowRules] = useState<boolean>(false);
  const [showVictoryModal, setShowVictoryModal] = useState<boolean>(false);

  // Server / Devvit state
  const [isDevvitConnected, setIsDevvitConnected] = useState<boolean>(false);
  const [username, setUsername] = useState<string>('redditor');
  const [streak, setStreak] = useState<number>(0);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [stats, setStats] = useState<DailyStatsSummary | null>(null);
  const [shareCard, setShareCard] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [redditPosted, setRedditPosted] = useState<boolean>(false);
  const [postingReddit, setPostingReddit] = useState<boolean>(false);
  const [submittedForKey, setSubmittedForKey] = useState<string | null>(null);

  const loadPuzzle = useCallback((seedKey: string) => {
    const nextPuzzle = generateDailyPuzzle(seedKey);
    setPuzzle(nextPuzzle);
    setStates([...nextPuzzle.initialStates]);
    setHistory([]);
    setMovesUsed(0);
    setHintsUsed(0);
    setElapsedSec(0);
    setHintCellIdx(null);
    setFocusedCellIdx(nextPuzzle.interactiveIndices[0] ?? null);
    setShowVictoryModal(false);
    setCopied(false);
    setRedditPosted(false);
    setSubmittedForKey(null);
    setShareCard('');
  }, []);

  // Hydrate from Devvit backend when mounted inside Reddit, fallback cleanly on GitHub Pages
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const res = await fetch(`/api/init?date=${encodeURIComponent(todayKey)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          mode?: string;
          username?: string;
          streak?: number;
          leaderboard?: LeaderboardEntry[];
          stats?: DailyStatsSummary;
          todayResult?: StoredClear | null;
        };
        if (cancelled || data.mode !== 'devvit') return;
        setIsDevvitConnected(true);
        if (data.username) setUsername(data.username);
        if (typeof data.streak === 'number') setStreak(data.streak);
        if (data.leaderboard) setLeaderboard(data.leaderboard);
        if (data.stats) setStats(data.stats);
        if (data.todayResult) {
          setSubmittedForKey(todayKey);
        }
      } catch {
        // Standalone static mode (GitHub Pages / Vite dev)
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [todayKey]);

  const sim = useMemo(() => simulateCanalFlow(puzzle, states), [puzzle, states]);

  // Timer ticks while puzzle is unsolved
  useEffect(() => {
    if (sim.isSolved) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sim.isSolved, activeKey]);

  // Handle solve trigger
  useEffect(() => {
    if (!sim.isSolved || submittedForKey === activeKey) return;

    setSubmittedForKey(activeKey);
    playLockGateSound('solve', soundOn);

    const isDailyOrArchive = mode === 'daily' || mode === 'archive';
    const localStreak = (() => {
      try {
        const cur = parseInt(localStorage.getItem(`${STORAGE_PREFIX}streak`) || '0', 10) || 0;
        if (mode === 'daily') {
          const last = localStorage.getItem(`${STORAGE_PREFIX}last_daily`);
          if (last === activeKey) return cur;
          const prevDay = getPrevUtcDateKey(activeKey, 1);
          const next = last === prevDay ? cur + 1 : 1;
          localStorage.setItem(`${STORAGE_PREFIX}streak`, String(next));
          localStorage.setItem(`${STORAGE_PREFIX}last_daily`, activeKey);
          return next;
        }
        return cur;
      } catch {
        return streak;
      }
    })();

    const effectiveMoves = Math.max(1, movesUsed);
    const effectiveElapsed = Math.max(1, elapsedSec);
    const localCard = buildSpoilerFreeShareCard({
      puzzle,
      states,
      movesUsed: effectiveMoves,
      elapsedSec: effectiveElapsed,
      hintsUsed,
      streak: isDevvitConnected ? streak : localStreak,
    });

    if (!isDevvitConnected) {
      setStreak(localStreak);
      setShareCard(localCard);
      const tier = computeRatingTier(effectiveMoves, puzzle.optimalPar, hintsUsed);
      writeLocalClear(activeKey, {
        movesUsed: effectiveMoves,
        elapsedSec: effectiveElapsed,
        hintsUsed,
        tier,
        streak: localStreak,
        shareCard: localCard,
      });
      setShowVictoryModal(true);
      return;
    }

    if (isDailyOrArchive) {
      fetch('/api/submit-clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: activeKey,
          states,
          movesUsed: effectiveMoves,
          elapsedSec: effectiveElapsed,
          hintsUsed,
        }),
      })
        .then((r) => r.json())
        .then(
          (res: {
            ok?: boolean;
            streak?: number;
            shareCard?: string;
            leaderboard?: LeaderboardEntry[];
            stats?: DailyStatsSummary;
          }) => {
            if (res.ok) {
              if (typeof res.streak === 'number') setStreak(res.streak);
              if (res.shareCard) setShareCard(res.shareCard);
              if (res.leaderboard) setLeaderboard(res.leaderboard);
              if (res.stats) setStats(res.stats);
            } else {
              setShareCard(localCard);
            }
            setShowVictoryModal(true);
          }
        )
        .catch(() => {
          setShareCard(localCard);
          setShowVictoryModal(true);
        });
    } else {
      setShareCard(localCard);
      setShowVictoryModal(true);
    }
  }, [
    sim.isSolved,
    submittedForKey,
    activeKey,
    mode,
    movesUsed,
    elapsedSec,
    hintsUsed,
    puzzle,
    states,
    isDevvitConnected,
    streak,
    soundOn,
  ]);

  const handleToggleCell = useCallback(
    (cellIndex: number) => {
      if (sim.isSolved) return;
      const cell = puzzle.cells[cellIndex];
      if (cell.kind !== 'DIVERTER' && cell.kind !== 'SLUICE') return;

      const iIdx = cell.interactiveIdx;
      const nextStates = [...states] as (0 | 1)[];
      nextStates[iIdx] = nextStates[iIdx] === 1 ? 0 : 1;

      setHistory((prev) => [...prev, states]);
      setStates(nextStates);
      setMovesUsed((prev) => prev + 1);
      setHintCellIdx(null);

      const nextSim = simulateCanalFlow(puzzle, nextStates);
      if (nextSim.overflowed && !sim.overflowed) {
        playLockGateSound('overflow', soundOn);
      } else {
        playLockGateSound(cell.kind === 'DIVERTER' ? 'diverter' : 'sluice', soundOn);
      }
    },
    [puzzle, states, sim.isSolved, sim.overflowed, soundOn]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0 || sim.isSolved) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setStates(prev);
    setHintCellIdx(null);
  }, [history, sim.isSolved]);

  const handleReset = useCallback(() => {
    setHistory([]);
    setStates([...puzzle.initialStates]);
    setMovesUsed(0);
    setHintCellIdx(null);
    setShowVictoryModal(false);
    setSubmittedForKey(null);
  }, [puzzle]);

  const handleHint = useCallback(() => {
    if (sim.isSolved) return;
    const hint = getOptimalHint(puzzle, states);
    if (!hint) return;
    setHintsUsed((prev) => prev + 1);
    setHintCellIdx(hint.cellIndex);
    setFocusedCellIdx(hint.cellIndex);
    playLockGateSound('hint', soundOn);
  }, [puzzle, states, sim.isSolved, soundOn]);

  // Keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (showRules || showVictoryModal) {
        if (e.key === 'Escape') {
          setShowRules(false);
          setShowVictoryModal(false);
        }
        return;
      }

      if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReset();
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        handleHint();
        return;
      }

      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        e.preventDefault();
        const cur = focusedCellIdx ?? puzzle.interactiveIndices[0];
        if (cur === undefined) return;
        const curR = Math.floor(cur / puzzle.gridSize);
        const curC = cur % puzzle.gridSize;
        const [dr, dc] =
          e.key === 'ArrowUp'
            ? [-1, 0]
            : e.key === 'ArrowDown'
              ? [1, 0]
              : e.key === 'ArrowLeft'
                ? [0, -1]
                : [0, 1];

        let bestIdx = cur;
        let bestDist = Infinity;
        for (const cand of puzzle.interactiveIndices) {
          if (cand === cur) continue;
          const r = Math.floor(cand / puzzle.gridSize);
          const c = cand % puzzle.gridSize;
          const vR = r - curR;
          const vC = c - curC;
          if (dr !== 0 && Math.sign(vR) !== dr) continue;
          if (dc !== 0 && Math.sign(vC) !== dc) continue;
          const dist = Math.abs(vR) + Math.abs(vC) + (dr !== 0 ? Math.abs(vC) * 0.25 : Math.abs(vR) * 0.25);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = cand;
          }
        }
        setFocusedCellIdx(bestIdx);
        return;
      }

      if ((e.key === ' ' || e.key === 'Enter') && focusedCellIdx !== null) {
        if (document.activeElement?.tagName === 'BUTTON') return;
        e.preventDefault();
        handleToggleCell(focusedCellIdx);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showRules,
    showVictoryModal,
    focusedCellIdx,
    puzzle,
    handleToggleCell,
    handleUndo,
    handleReset,
    handleHint,
  ]);

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareCard);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePostReddit = async () => {
    if (!isDevvitConnected || postingReddit || redditPosted) return;
    setPostingReddit(true);
    try {
      const res = await fetch('/api/share-comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shareCard }),
      });
      if (res.ok) setRedditPosted(true);
    } finally {
      setPostingReddit(false);
    }
  };

  const currentTier = computeRatingTier(Math.max(1, movesUsed), puzzle.optimalPar, hintsUsed);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Droplets size={18} strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="brand-title">FluxCanal Daily</h1>
            <p className="brand-meta">
              {mode === 'practice' ? 'Practice schematic' : `Puzzle #${puzzle.puzzleNumber} · ${puzzle.dateKey} UTC`}
              {isDevvitConnected ? ` · u/${username}` : ''}
            </p>
          </div>
        </div>

        <div className="btn-group">
          <nav className="mode-tabs" aria-label="Puzzle modes">
            <button
              type="button"
              className={`mode-tab ${mode === 'daily' ? 'active' : ''}`}
              onClick={() => {
                setMode('daily');
                setActiveKey(todayKey);
                loadPuzzle(todayKey);
              }}
            >
              Daily
            </button>
            <button
              type="button"
              className={`mode-tab ${mode === 'archive' ? 'active' : ''}`}
              onClick={() => {
                setMode('archive');
                const prev = archiveDates[1];
                setActiveKey(prev);
                loadPuzzle(prev);
              }}
            >
              <Calendar size={15} strokeWidth={1.5} />
              7-Day Archive
            </button>
            <button
              type="button"
              className={`mode-tab ${mode === 'practice' ? 'active' : ''}`}
              onClick={() => {
                setMode('practice');
                const seed = `practice-${practiceCounter}`;
                setActiveKey(seed);
                loadPuzzle(seed);
              }}
            >
              <Shuffle size={15} strokeWidth={1.5} />
              Practice
            </button>
          </nav>

          <button
            type="button"
            className="icon-btn"
            aria-label={soundOn ? 'Mute sound' : 'Enable sound'}
            onClick={() => setSoundOn((s) => !s)}
          >
            {soundOn ? <Volume2 size={16} strokeWidth={1.5} /> : <VolumeX size={16} strokeWidth={1.5} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="How to play"
            onClick={() => setShowRules(true)}
          >
            <HelpCircle size={16} strokeWidth={1.5} />
          </button>
        </div>
      </header>

      <main className="workspace-grid">
        <section className="schematic-card" aria-label="Canal routing schematic">
          <div className="telemetry-strip">
            <div className="stat-cell">
              <span className="stat-label">Moves / Par</span>
              <span className="stat-value mono">
                {movesUsed} / {puzzle.optimalPar}
              </span>
            </div>
            <div className="stat-cell">
              <span className="stat-label">Basins balanced</span>
              <span className={`stat-value mono ${sim.isSolved ? 'accent' : ''}`}>
                {sim.satisfiedCount} / {sim.totalOutfalls}
              </span>
            </div>
            <div className="stat-cell">
              <span className="stat-label">Spillway status</span>
              <span className={`stat-value ${sim.overflowed ? 'warn' : 'accent'}`}>
                {sim.overflowed ? 'Overflow' : 'Contained'}
              </span>
            </div>
            <div className="stat-cell">
              <span className="stat-label">Elapsed · Streak</span>
              <span className="stat-value mono">
                {elapsedSec}s · {streak}d
              </span>
            </div>
          </div>

          {sim.overflowed && (
            <div className="alert-banner danger" role="status">
              <AlertTriangle size={16} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Water is draining into a blocked spillway. Redirect a diverter valve or close an upstream sluice lock.
              </span>
            </div>
          )}

          {sim.isSolved && (
            <div className="alert-banner success" role="status">
              <Check size={16} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                All basin outfalls balanced at exact flow quota with zero spillway overflow.
              </span>
            </div>
          )}

          <div className="board-frame">
            <CanalGrid
              puzzle={puzzle}
              states={states}
              sim={sim}
              focusedCellIdx={focusedCellIdx}
              hintCellIdx={hintCellIdx}
              onToggleCell={handleToggleCell}
              onFocusCell={setFocusedCellIdx}
            />
          </div>

          <div className="action-bar">
            <div className="btn-group">
              <button
                type="button"
                className="btn"
                onClick={handleUndo}
                disabled={history.length === 0 || sim.isSolved}
              >
                <Undo2 size={15} strokeWidth={1.5} />
                Undo
                <span className="keycap">Z</span>
              </button>
              <button type="button" className="btn" onClick={handleReset}>
                <RotateCcw size={15} strokeWidth={1.5} />
                Reset
                <span className="keycap">R</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={handleHint}
                disabled={sim.isSolved}
              >
                <Lightbulb size={15} strokeWidth={1.5} />
                Hint
                <span className="keycap">H</span>
              </button>
            </div>

            <div className="btn-group">
              {mode === 'practice' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const nextNum = practiceCounter + 1;
                    setPracticeCounter(nextNum);
                    const seed = `practice-${nextNum}`;
                    setActiveKey(seed);
                    loadPuzzle(seed);
                  }}
                >
                  <Shuffle size={15} strokeWidth={1.5} />
                  New Seed
                </button>
              )}
              {sim.isSolved && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowVictoryModal(true)}
                >
                  <Copy size={15} strokeWidth={1.5} />
                  View Summary
                </button>
              )}
            </div>
          </div>
        </section>

        <aside className="sidebar-stack">
          <div className="panel-card">
            <h2 className="panel-title">
              <span>Basin Outfall Quotas</span>
              <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Supply {puzzle.totalSupply}L/s
              </span>
            </h2>
            <div className="basin-list">
              {sim.outfalls.map((o) => {
                const pct = Math.min(100, Math.round((o.actualFlow / Math.max(1, o.targetFlow)) * 100));
                return (
                  <div
                    key={o.idx}
                    className={`basin-row ${o.status === 'exact' ? 'exact' : o.status === 'over' ? 'over' : ''}`}
                  >
                    <div className="basin-head">
                      <span>{o.label}</span>
                      <span className="mono">
                        {o.actualFlow} / {o.targetFlow} L/s
                      </span>
                    </div>
                    <div className="basin-meter-track">
                      <div
                        className={`basin-meter-fill ${o.status === 'over' ? 'over' : ''}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="panel-card">
            <h2 className="panel-title">Schematic Controls</h2>
            <div className="legend-list">
              <div className="legend-item">
                <span className="legend-swatch" style={{ background: '#0F172A', border: '1.5px solid #0F766E' }} />
                <span>Headgate (+L/s)</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch" style={{ background: '#FFFBEB', border: '1.5px solid #D97706' }} />
                <span>Diverter (toggle)</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch" style={{ background: '#FEF3C7', border: '1.5px solid #B45309' }} />
                <span>Sluice (open/shut)</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch" style={{ background: '#FFFFFF', border: '1.5px solid #64748B' }} />
                <span>Weir (50/50 split)</span>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
              Click any brass Diverter Valve or Sluice Lock, or navigate with Arrow keys and toggle with Space.
            </p>
          </div>

          {mode === 'archive' && (
            <div className="panel-card">
              <h2 className="panel-title">7-Day UTC Archive</h2>
              <div className="archive-list">
                {archiveDates.map((d) => {
                  const local = readLocalClear(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`archive-row ${activeKey === d ? 'active' : ''}`}
                      onClick={() => {
                        setActiveKey(d);
                        loadPuzzle(d);
                      }}
                    >
                      <span className="mono">{d}</span>
                      <span style={{ fontSize: 12, color: local ? 'var(--accent-teal)' : 'var(--text-muted)' }}>
                        {local ? `${local.tier} (${local.movesUsed}m)` : d === todayKey ? 'Today' : 'Open'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="panel-card">
            <h2 className="panel-title">
              <span>Daily Leaderboard</span>
              <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {stats ? `${stats.totalClears} clears` : 'Local'}
              </span>
            </h2>
            {leaderboard.length > 0 ? (
              <table className="lb-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Engineer</th>
                    <th className="num">Moves</th>
                    <th className="num">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.slice(0, 6).map((row, idx) => (
                    <tr key={row.username}>
                      <td className="mono">{idx + 1}</td>
                      <td>u/{row.username}</td>
                      <td className="num mono">{row.movesUsed}</td>
                      <td className="num mono">{row.elapsedSec}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
                {isDevvitConnected
                  ? 'No verified clears logged yet today. Be the first to balance the grid.'
                  : 'Play inside a Reddit Devvit post to record daily leaderboard ranks and user streak flair.'}
              </p>
            )}
          </div>
        </aside>
      </main>

      {showRules && (
        <div className="modal-backdrop" onClick={() => setShowRules(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="How to play FluxCanal Daily">
            <div className="panel-title">
              <span>How FluxCanal Works</span>
              <button type="button" className="icon-btn" onClick={() => setShowRules(false)} aria-label="Close rules">
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
              Balance all Basin Outfalls at their exact target flow in L/s while keeping Blocked Spillways dry.
            </p>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <li><strong>Headgates</strong> supply constant pressurized inflow (+L/s).</li>
              <li><strong>Diverter Valves</strong> route 100% of incoming flow either straight or 90 degrees.</li>
              <li><strong>Sluice Locks</strong> toggle between Shut (0 L/s held) and Open (100% pass-through).</li>
              <li><strong>Weirs</strong> divide incoming flow 50/50 into two branches; <strong>Confluences</strong> sum merging streams.</li>
              <li>Every daily UTC puzzle is verified by BFS to be solvable within optimal par moves.</li>
            </ul>
          </div>
        </div>
      )}

      {showVictoryModal && (
        <div className="modal-backdrop" onClick={() => setShowVictoryModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Puzzle balanced summary">
            <div className="panel-title">
              <span>Reservoirs Balanced · {currentTier}</span>
              <button type="button" className="icon-btn" onClick={() => setShowVictoryModal(false)} aria-label="Close summary">
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>
            <div className="telemetry-strip" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              <div className="stat-cell">
                <span className="stat-label">Moves</span>
                <span className="stat-value mono">{movesUsed}/{puzzle.optimalPar}</span>
              </div>
              <div className="stat-cell">
                <span className="stat-label">Time</span>
                <span className="stat-value mono">{elapsedSec}s</span>
              </div>
              <div className="stat-cell">
                <span className="stat-label">Streak</span>
                <span className="stat-value mono">{streak}d</span>
              </div>
            </div>
            <pre className="share-preview">{shareCard}</pre>
            <div className="btn-group" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={handleCopyShare}>
                {copied ? <Check size={15} strokeWidth={1.5} /> : <Copy size={15} strokeWidth={1.5} />}
                {copied ? 'Copied' : 'Copy Daily Result'}
              </button>
              {isDevvitConnected && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={postingReddit || redditPosted}
                  onClick={handlePostReddit}
                >
                  <Send size={15} strokeWidth={1.5} />
                  {redditPosted ? 'Posted to Reddit' : postingReddit ? 'Posting...' : 'Post to Reddit'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
