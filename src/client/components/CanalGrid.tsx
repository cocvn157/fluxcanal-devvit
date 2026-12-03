import React from 'react';
import {
  ALL_DIRS,
  DIR_INDEX,
  isCellInteractive,
  type CanalCell,
  type CanalPuzzle,
  type Dir,
  type SimulationResult,
} from '../../shared/canalEngine';

interface CanalGridProps {
  puzzle: CanalPuzzle;
  states: readonly (0 | 1)[];
  sim: SimulationResult;
  focusedCellIdx: number | null;
  hintCellIdx: number | null;
  onToggleCell: (cellIndex: number) => void;
  onFocusCell: (cellIndex: number) => void;
}

const CELL_PX = 80;
const HALF = CELL_PX / 2;

function edgePoint(dir: Dir): [number, number] {
  switch (dir) {
    case 'N':
      return [HALF, 0];
    case 'E':
      return [CELL_PX, HALF];
    case 'S':
      return [HALF, CELL_PX];
    case 'W':
      return [0, HALF];
  }
}

function getAllCellPorts(cell: CanalCell): Dir[] {
  switch (cell.kind) {
    case 'HEADGATE':
      return [cell.outDir];
    case 'PIPE':
      return [...cell.inDirs, cell.outDir];
    case 'DIVERTER':
      return [cell.inDir, cell.straightDir, cell.turnDir];
    case 'SLUICE':
      return [cell.inDir, cell.outDir];
    case 'WEIR':
      return [cell.inDir, cell.outDirs[0], cell.outDirs[1]];
    case 'OUTFALL':
    case 'SPILLWAY':
      return [...cell.inDirs];
    case 'VOID':
      return [];
  }
}

function isPortActive(
  cell: CanalCell,
  dir: Dir,
  idx: number,
  puzzle: CanalPuzzle,
  sim: SimulationResult
): boolean {
  // Outgoing flow from this cell along dir
  if (sim.outFlows[idx][DIR_INDEX[dir]] > 0) return true;

  // Incoming flow from neighbor into this cell along dir
  const r = cell.row;
  const c = cell.col;
  const n = puzzle.gridSize;
  if (dir === 'N' && r > 0) {
    return sim.outFlows[(r - 1) * n + c][DIR_INDEX.S] > 0;
  }
  if (dir === 'W' && c > 0) {
    return sim.outFlows[r * n + (c - 1)][DIR_INDEX.E] > 0;
  }
  return false;
}

export const CanalGrid: React.FC<CanalGridProps> = ({
  puzzle,
  states,
  sim,
  focusedCellIdx,
  hintCellIdx,
  onToggleCell,
  onFocusCell,
}) => {
  const n = puzzle.gridSize;
  const viewSize = n * CELL_PX;

  return (
    <svg
      className="canal-svg"
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      role="grid"
      aria-label="FluxCanal 7 by 7 hydraulic schematic"
    >
      {/* Blueprint grid background */}
      <rect x={0} y={0} width={viewSize} height={viewSize} fill="#F8FAFC" rx={8} />
      {Array.from({ length: n + 1 }, (_, i) => (
        <React.Fragment key={`grid-${i}`}>
          <line
            x1={i * CELL_PX}
            y1={0}
            x2={i * CELL_PX}
            y2={viewSize}
            stroke="#E2E8F0"
            strokeWidth={1}
          />
          <line
            x1={0}
            y1={i * CELL_PX}
            x2={viewSize}
            y2={i * CELL_PX}
            stroke="#E2E8F0"
            strokeWidth={1}
          />
        </React.Fragment>
      ))}

      {puzzle.cells.map((cell, idx) => {
        const x = cell.col * CELL_PX;
        const y = cell.row * CELL_PX;
        const flow = sim.cellFlow[idx];
        const ports = getAllCellPorts(cell);
        const interactive = isCellInteractive(cell);
        const isFocused = focusedCellIdx === idx;
        const isHint = hintCellIdx === idx;

        if (cell.kind === 'VOID') {
          return (
            <g key={idx} transform={`translate(${x}, ${y})`}>
              <rect
                x={8}
                y={8}
                width={CELL_PX - 16}
                height={CELL_PX - 16}
                rx={6}
                fill="#EEF1F4"
                stroke="#E2E8F0"
                strokeWidth={1}
              />
            </g>
          );
        }

        // Draw concrete channels and water lines for every connected port
        const portLines = ports.map((dir) => {
          const [ex, ey] = edgePoint(dir);
          const active = isPortActive(cell, dir, idx, puzzle, sim);
          return (
            <g key={`port-${dir}`}>
              {/* Concrete canal bed */}
              <line
                x1={HALF}
                y1={HALF}
                x2={ex}
                y2={ey}
                stroke="#CBD5E1"
                strokeWidth={22}
                strokeLinecap="butt"
              />
              <line
                x1={HALF}
                y1={HALF}
                x2={ex}
                y2={ey}
                stroke="#E2E8F0"
                strokeWidth={16}
                strokeLinecap="butt"
              />
              {active && (
                <>
                  <line
                    x1={HALF}
                    y1={HALF}
                    x2={ex}
                    y2={ey}
                    stroke="#0F766E"
                    strokeWidth={10}
                    strokeLinecap="round"
                  />
                  <line
                    x1={HALF}
                    y1={HALF}
                    x2={ex}
                    y2={ey}
                    stroke="#5EEAD4"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    className="water-flow-dash"
                  />
                </>
              )}
            </g>
          );
        });

        // Specific component body
        let body: React.ReactNode = null;

        if (cell.kind === 'HEADGATE') {
          body = (
            <g>
              <rect
                x={12}
                y={12}
                width={CELL_PX - 24}
                height={CELL_PX - 24}
                rx={8}
                fill="#0F172A"
                stroke="#0F766E"
                strokeWidth={2}
              />
              <text
                x={HALF}
                y={33}
                textAnchor="middle"
                fill="#94A3B8"
                fontSize={10}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={500}
              >
                {cell.label}
              </text>
              <text
                x={HALF}
                y={51}
                textAnchor="middle"
                fill="#5EEAD4"
                fontSize={15}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                +{cell.inflow}L
              </text>
            </g>
          );
        } else if (cell.kind === 'PIPE') {
          const isConfluence = cell.inDirs.length > 1;
          body = (
            <g>
              <circle
                cx={HALF}
                cy={HALF}
                r={isConfluence ? 14 : 9}
                fill={flow > 0 ? '#0F766E' : '#CBD5E1'}
                stroke="#FFFFFF"
                strokeWidth={2}
              />
              {flow > 0 && (
                <text
                  x={HALF}
                  y={HALF + 4}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize={10}
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight={600}
                >
                  {flow}
                </text>
              )}
            </g>
          );
        } else if (cell.kind === 'WEIR') {
          body = (
            <g>
              <rect
                x={16}
                y={16}
                width={CELL_PX - 32}
                height={CELL_PX - 32}
                rx={6}
                fill="#FFFFFF"
                stroke={flow > 0 ? '#0F766E' : '#64748B'}
                strokeWidth={2}
              />
              <line x1={22} y1={39} x2={58} y2={39} stroke="#CBD5E1" strokeWidth={1.5} />
              <text
                x={HALF}
                y={33}
                textAnchor="middle"
                fill="#475569"
                fontSize={9}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                50/50
              </text>
              <text
                x={HALF}
                y={54}
                textAnchor="middle"
                fill={flow > 0 ? '#0F766E' : '#64748B'}
                fontSize={11}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                {flow > 0 ? `${flow / 2}×2` : 'WEIR'}
              </text>
            </g>
          );
        } else if (cell.kind === 'DIVERTER') {
          const st = states[cell.interactiveIdx] ?? 0;
          const activeOut = st === 0 ? cell.straightDir : cell.turnDir;
          const [ax, ay] = edgePoint(activeOut);
          const angle = Math.atan2(ay - HALF, ax - HALF) * (180 / Math.PI);
          body = (
            <g>
              <rect
                x={13}
                y={13}
                width={CELL_PX - 26}
                height={CELL_PX - 26}
                rx={10}
                fill="#FFFBEB"
                stroke="#D97706"
                strokeWidth={2.5}
              />
              <g transform={`translate(${HALF}, ${HALF}) rotate(${angle})`}>
                <line
                  x1={-8}
                  y1={0}
                  x2={18}
                  y2={0}
                  stroke="#B45309"
                  strokeWidth={4}
                  strokeLinecap="round"
                />
                <polygon points="18,-6 27,0 18,6" fill="#B45309" />
              </g>
              <rect
                x={24}
                y={58}
                width={32}
                height={15}
                rx={4}
                fill="#0F172A"
              />
              <text
                x={HALF}
                y={69}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize={10}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                {flow > 0 ? `${flow}L` : 'DIV'}
              </text>
            </g>
          );
        } else if (cell.kind === 'SLUICE') {
          const isOpen = (states[cell.interactiveIdx] ?? 0) === 1;
          const horizontalGate = cell.inDir === 'N' || cell.inDir === 'S';
          body = (
            <g>
              <rect
                x={14}
                y={14}
                width={CELL_PX - 28}
                height={CELL_PX - 28}
                rx={8}
                fill={isOpen ? '#F0FDFA' : '#FEF3C7'}
                stroke={isOpen ? '#0F766E' : '#B45309'}
                strokeWidth={2.5}
              />
              {isOpen ? (
                <rect
                  x={26}
                  y={26}
                  width={28}
                  height={28}
                  rx={4}
                  fill="none"
                  stroke="#0F766E"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                />
              ) : horizontalGate ? (
                <line
                  x1={18}
                  y1={HALF}
                  x2={CELL_PX - 18}
                  y2={HALF}
                  stroke="#B45309"
                  strokeWidth={6}
                  strokeLinecap="round"
                />
              ) : (
                <line
                  x1={HALF}
                  y1={18}
                  x2={HALF}
                  y2={CELL_PX - 18}
                  stroke="#B45309"
                  strokeWidth={6}
                  strokeLinecap="round"
                />
              )}
              <rect
                x={21}
                y={58}
                width={38}
                height={15}
                rx={4}
                fill={isOpen ? '#0F766E' : '#92400E'}
              />
              <text
                x={HALF}
                y={69}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize={10}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                {isOpen ? (flow > 0 ? `${flow}L` : 'OPEN') : 'SHUT'}
              </text>
            </g>
          );
        } else if (cell.kind === 'OUTFALL') {
          const exact = flow === cell.targetFlow;
          const over = flow > cell.targetFlow;
          const stroke = exact ? '#0F766E' : over ? '#B45309' : '#475569';
          const fill = exact ? '#CCFBF1' : over ? '#FEF3C7' : '#FFFFFF';
          body = (
            <g>
              <rect
                x={8}
                y={10}
                width={CELL_PX - 16}
                height={CELL_PX - 20}
                rx={8}
                fill={fill}
                stroke={stroke}
                strokeWidth={2.5}
              />
              <text
                x={HALF}
                y={27}
                textAnchor="middle"
                fill="#0F172A"
                fontSize={10}
                fontFamily="IBM Plex Sans, sans-serif"
                fontWeight={600}
              >
                {cell.label}
              </text>
              <text
                x={HALF}
                y={47}
                textAnchor="middle"
                fill={exact ? '#0F766E' : over ? '#B45309' : '#0F172A'}
                fontSize={14}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                {flow}/{cell.targetFlow}L
              </text>
              <rect
                x={16}
                y={55}
                width={CELL_PX - 32}
                height={5}
                rx={2.5}
                fill="#CBD5E1"
              />
              <rect
                x={16}
                y={55}
                width={Math.min(
                  CELL_PX - 32,
                  Math.round(((CELL_PX - 32) * flow) / Math.max(1, cell.targetFlow))
                )}
                height={5}
                rx={2.5}
                fill={exact ? '#0F766E' : over ? '#D97706' : '#0284C7'}
              />
            </g>
          );
        } else if (cell.kind === 'SPILLWAY') {
          const tripped = flow > 0;
          body = (
            <g>
              <rect
                x={10}
                y={12}
                width={CELL_PX - 20}
                height={CELL_PX - 24}
                rx={8}
                fill={tripped ? '#FEE2E2' : '#E2E8F0'}
                stroke={tripped ? '#DC2626' : '#64748B'}
                strokeWidth={2.2}
                strokeDasharray={tripped ? undefined : '5 3'}
              />
              <text
                x={HALF}
                y={35}
                textAnchor="middle"
                fill={tripped ? '#991B1B' : '#334155'}
                fontSize={10}
                fontFamily="IBM Plex Sans, sans-serif"
                fontWeight={600}
              >
                Spillway
              </text>
              <text
                x={HALF}
                y={52}
                textAnchor="middle"
                fill={tripped ? '#DC2626' : '#64748B'}
                fontSize={12}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                {tripped ? `+${flow}L!` : '0L max'}
              </text>
            </g>
          );
        }

        const ariaLabel = interactive
          ? `${cell.kind === 'DIVERTER' ? 'Diverter valve' : 'Sluice lock'} at row ${cell.row + 1} column ${cell.col + 1}`
          : `${cell.kind} at row ${cell.row + 1} column ${cell.col + 1}`;

        return (
          <g
            key={idx}
            transform={`translate(${x}, ${y})`}
            onClick={() => {
              if (interactive) {
                onFocusCell(idx);
                onToggleCell(idx);
              }
            }}
            style={{ cursor: interactive ? 'pointer' : 'default' }}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={ariaLabel}
            onKeyDown={(e) => {
              if (interactive && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onFocusCell(idx);
                onToggleCell(idx);
              }
            }}
          >
            {/* Invisible hit target */}
            <rect x={0} y={0} width={CELL_PX} height={CELL_PX} fill="transparent" />
            {portLines}
            {body}
            {isHint && (
              <rect
                x={5}
                y={5}
                width={CELL_PX - 10}
                height={CELL_PX - 10}
                rx={12}
                fill="none"
                stroke="#0F766E"
                strokeWidth={3}
                strokeDasharray="6 4"
              />
            )}
            {isFocused && (
              <rect
                x={4}
                y={4}
                width={CELL_PX - 8}
                height={CELL_PX - 8}
                rx={12}
                fill="none"
                stroke="#0F172A"
                strokeWidth={2}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
};

export { ALL_DIRS };
