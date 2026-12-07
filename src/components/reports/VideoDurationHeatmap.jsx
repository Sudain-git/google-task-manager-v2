import { useMemo, useState } from 'react';
import { parseDurationSec, formatDur } from './videoDurationUtils';

// Copy of DueHeatmap, adapted to show scheduled video time per day and to mark
// (above the column) Sun–Sat weeks whose total runtime exceeds a configurable limit.
// Tasks with no runtime in their notes count as 0 minutes.

const CELL_SIZE = 13;
const CELL_GAP = 3;
const CELL_STEP = CELL_SIZE + CELL_GAP;
const DAY_LABEL_WIDTH = 30;
const MONTH_LABEL_HEIGHT = 18;
const MARK_ROW_HEIGHT = 6; // space between month labels and cells for over-limit week marks
const GRID_TOP = MONTH_LABEL_HEIGHT + MARK_ROW_HEIGHT;
const EMPTY_COLOR = 'var(--border-color, #e2e8f0)';
const OVER_LIMIT_COLOR = '#7c3aed'; // purple: distinct from the warm cell palettes
const YEAR_PALETTES = [
  ['#fef3e2','#fde2c8','#fbc68e','#f5a623','#e89520','#d4820a','#c07000','#a85800','#8a4800','#6d3800'], // amber
  ['#fce4ec','#f8bbd0','#f48fb1','#f06292','#ec407a','#e91e63','#d81b60','#c2185b','#ad1457','#880e4f'], // rose
  ['#fff3e0','#ffe0b2','#ffcc80','#ffb74d','#ffa726','#ff9800','#f57c00','#ef6c00','#e65100','#bf4400'], // orange
  ['#fbe9e7','#ffccbc','#ffab91','#ff8a65','#ff7043','#f4511e','#e64a19','#d84315','#bf360c','#9a2c0a'], // deep orange
  ['#fff8e1','#ffecb3','#ffe082','#ffd54f','#ffca28','#ffc107','#f9a825','#f8961e','#f57f17','#c66400'], // gold
  ['#fce4ec','#f5cbcb','#efafaf','#ef9a9a','#e57373','#ef5350','#e53935','#d32f2f','#c62828','#b71c1c'], // red
];

const WEEKLY_LIMIT_HOURS = [2, 3, 4, 5, 6, 7, 8, 10, 12, 15];
const DEFAULT_WEEKLY_LIMIT_HOURS = 5;

const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAY_LABELS = [
  { day: 1, label: 'Mon' },
  { day: 3, label: 'Wed' },
  { day: 5, label: 'Fri' },
];

function localDateStr(d) {
  // Google Tasks due dates are midnight UTC strings; slice the date part directly.
  if (typeof d === 'string') return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Sunday (YYYY-MM-DD) of the Sun–Sat week containing dateStr. Spans year boundaries. */
function weekStartStr(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() - d.getDay());
  return localDateStr(d);
}

function formatMinutes(sec) {
  return sec > 0 ? formatDur(sec) : '0 min';
}

function VideoDurationHeatmap({ tasks, onDateClick, dateStart, dateEnd, controls, trailingControls }) {
  const todayStr = localDateStr(new Date());
  const [showAllYears, setShowAllYears] = useState(false);
  const [weeklyLimitHours, setWeeklyLimitHours] = useState(DEFAULT_WEEKLY_LIMIT_HOURS);
  const limitSec = weeklyLimitHours * 3600;

  const { secByDate, countsByDate, secByWeek, years } = useMemo(() => {
    if (!tasks || tasks.length === 0) return { secByDate: {}, countsByDate: {}, secByWeek: {}, years: [] };

    const secs = {};
    const counts = {};
    const weeks = {};
    let minYear = Infinity;
    let maxYear = -Infinity;
    for (const t of tasks) {
      if (!t.due) continue;
      const d = localDateStr(t.due);
      const sec = parseDurationSec(t.notes) || 0; // no runtime = 0 minutes
      secs[d] = (secs[d] || 0) + sec;
      counts[d] = (counts[d] || 0) + 1;
      const wk = weekStartStr(d);
      weeks[wk] = (weeks[wk] || 0) + sec;
      const y = parseInt(d.slice(0, 4), 10);
      if (y < minYear) minYear = y;
      if (y > maxYear) maxYear = y;
    }

    const currentYear = new Date().getFullYear();
    if (minYear === Infinity) {
      minYear = currentYear;
      maxYear = currentYear;
    }

    const yrs = [];
    // Current year first, then remaining years ascending
    if (currentYear >= minYear && currentYear <= maxYear) yrs.push(currentYear);
    for (let y = minYear; y <= maxYear; y++) {
      if (y !== currentYear) yrs.push(y);
    }

    return { secByDate: secs, countsByDate: counts, secByWeek: weeks, years: yrs };
  }, [tasks]);

  const STEPS = 10;

  /** Stats over all dates, or over the selected date range when one is set. */
  const stats = useMemo(() => {
    const end = dateEnd || dateStart;
    const inRange = (d) => !dateStart || (d >= dateStart && d <= end);

    const dates = Object.keys(secByDate).filter(inRange).sort();
    if (dates.length === 0) return null;
    const totalSec = dates.reduce((s, d) => s + secByDate[d], 0);

    // Weeks touched by the dates in view; week totals are always full Sun–Sat totals.
    const weekKeys = [...new Set(dates.map(weekStartStr))].sort();
    const firstWeek = new Date(weekKeys[0] + 'T00:00:00');
    const lastWeek = new Date(weekKeys[weekKeys.length - 1] + 'T00:00:00');
    const weekSpan = Math.round((lastWeek - firstWeek) / (7 * 86400000)) + 1;

    let heaviest = weekKeys[0];
    for (const wk of weekKeys) {
      if (secByWeek[wk] > secByWeek[heaviest]) heaviest = wk;
    }
    const overLimit = weekKeys.filter(wk => secByWeek[wk] > limitSec).length;

    return {
      totalSec,
      avgPerWeekSec: totalSec / weekSpan,
      heaviestWeek: { date: heaviest, sec: secByWeek[heaviest] },
      overLimit,
      weekCount: weekKeys.length,
    };
  }, [secByDate, secByWeek, dateStart, dateEnd, limitSec]);

  function isInRange(dateStr) {
    if (!dateStart) return false;
    if (!dateEnd) return dateStr === dateStart;
    return dateStr >= dateStart && dateStr <= dateEnd;
  }

  function buildYearGrid(year) {
    const jan1 = new Date(year, 0, 1);
    const startDow = jan1.getDay();

    // Always show through Dec 31 for all years (due dates can be in the future)
    const lastDay = new Date(year, 11, 31);
    const lastDayStr = `${year}-12-31`;

    const cells = [];
    let col = 0;
    let maxSec = 0;
    const cur = new Date(jan1);

    while (cur <= lastDay) {
      const dateStr = localDateStr(cur);
      if (dateStr > lastDayStr) break;
      const dow = cur.getDay();
      const weekCol = Math.floor((Math.round((cur - jan1) / 86400000) + startDow) / 7);
      col = Math.max(col, weekCol);
      const sec = secByDate[dateStr] || 0;
      const count = countsByDate[dateStr] || 0;
      if (sec > maxSec) maxSec = sec;
      cells.push({ x: weekCol, y: dow, date: dateStr, sec, count });
      cur.setDate(cur.getDate() + 1);
    }

    maxSec = Math.max(maxSec, 3600); // scale floor: 1 hour
    const step = maxSec / STEPS;
    for (const cell of cells) {
      cell.level = cell.sec === 0 ? 0 : Math.min(STEPS, Math.ceil(cell.sec / step));
    }

    const totalCols = col + 1;

    // One entry per week column with its full Sun–Sat total (the first/last
    // columns of a year are partial, but the total spans the year boundary).
    const weekCols = [];
    for (const cell of cells) {
      if (!weekCols[cell.x]) {
        weekCols[cell.x] = { x: cell.x, weekStart: weekStartStr(cell.date) };
      }
    }
    for (const wc of weekCols) {
      wc.sec = secByWeek[wc.weekStart] || 0;
      wc.overLimit = wc.sec > limitSec;
    }

    const monthLabels = [];
    for (let m = 0; m < 12; m++) {
      const firstOfMonth = new Date(year, m, 1);
      const dayOfYear = Math.round((firstOfMonth - jan1) / 86400000);
      const weekCol = Math.floor((dayOfYear + startDow) / 7);
      monthLabels.push({ month: m, x: weekCol });
    }

    return { cells, totalCols, monthLabels, maxSec, weekCols };
  }

  const limitControl = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <label htmlFor="weekly-limit" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 0 }}>Weekly limit</label>
      <select
        id="weekly-limit"
        value={weeklyLimitHours}
        onChange={e => setWeeklyLimitHours(Number(e.target.value))}
        style={{ margin: 0 }}
      >
        {WEEKLY_LIMIT_HOURS.map(h => (
          <option key={h} value={h}>{h} hours / week</option>
        ))}
      </select>
    </div>
  );

  // 4-column grid: Report | Weekly limit | (empty) | Filter
  const allControls = (
    <>
      {controls}
      {limitControl}
      <div />
      {trailingControls}
    </>
  );

  if (!tasks || tasks.length === 0) {
    return (
      <div>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: 'var(--spacing-sm, 8px)',
          marginBottom: 'var(--spacing-md, 16px)',
        }}>
          {allControls}
        </div>
        <div className="card">
          <p>Select a list to see report.</p>
        </div>
      </div>
    );
  }

  const metrics = stats ? [
    { label: `Weeks over ${weeklyLimitHours}h`, value: `${stats.overLimit} of ${stats.weekCount}` },
    { label: 'Total Video Time', value: formatMinutes(stats.totalSec) },
    { label: 'Avg Video Time/Week', value: formatMinutes(Math.round(stats.avgPerWeekSec)) },
    { label: 'Heaviest Week', value: `${formatDate(stats.heaviestWeek.date)} (${formatMinutes(stats.heaviestWeek.sec)})` },
  ] : [];

  const visibleYears = showAllYears ? years : years.slice(0, 2);
  const hiddenCount = years.length - visibleYears.length;

  return (
    <div>
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, 1fr)',
        gap: 'var(--spacing-sm, 8px)',
        marginBottom: 'var(--spacing-md, 16px)',
      }}>
        {allControls}
        {metrics.map(m => (
          <div key={m.label} className="card" style={{
            textAlign: 'center',
            padding: 'var(--spacing-sm, 8px) var(--spacing-md, 16px)',
          }}>
            <div style={{ fontSize: '1.5rem', fontWeight: 600 }}>{m.value}</div>
            <div style={{ fontSize: '0.8rem', opacity: 0.7 }}>{m.label}</div>
          </div>
        ))}
      </div>

      {visibleYears.map((year) => {
        const { cells, totalCols, monthLabels, maxSec, weekCols } = buildYearGrid(year);
        const svgWidth = DAY_LABEL_WIDTH + totalCols * CELL_STEP;
        const svgHeight = GRID_TOP + 7 * CELL_STEP + 8;
        const palette = YEAR_PALETTES[years.indexOf(year) % YEAR_PALETTES.length];
        const yearColors = [EMPTY_COLOR, ...palette];

        return (
          <div key={year} className="card" style={{ marginBottom: 'var(--spacing-md, 16px)' }}>
            <div style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: 'var(--spacing-sm, 8px)' }}>{year}</div>
            <div>
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                style={{ width: '100%', maxWidth: svgWidth, height: 'auto', display: 'block' }}
              >
                {/* Month labels */}
                {monthLabels.map(({ month, x }, i) => {
                  const nextX = i < monthLabels.length - 1 ? monthLabels[i + 1].x : totalCols;
                  if (nextX - x < 2) return null;
                  return (
                    <text
                      key={`month-${month}`}
                      x={DAY_LABEL_WIDTH + x * CELL_STEP}
                      y={12}
                      fontSize="11"
                      fill="var(--text-secondary, #4a5568)"
                    >
                      {MONTH_NAMES[month]}
                    </text>
                  );
                })}

                {/* Day-of-week labels */}
                {DAY_LABELS.map(({ day, label }) => (
                  <text
                    key={`day-${day}`}
                    x={DAY_LABEL_WIDTH - 6}
                    y={GRID_TOP + day * CELL_STEP + CELL_SIZE - 2}
                    textAnchor="end"
                    fontSize="10"
                    fill="var(--text-secondary, #4a5568)"
                  >
                    {label}
                  </text>
                ))}

                {/* Over-limit marks above week columns */}
                {weekCols.filter(wc => wc.overLimit).map(wc => (
                  <rect
                    key={`mark-${wc.x}`}
                    x={DAY_LABEL_WIDTH + wc.x * CELL_STEP}
                    y={MONTH_LABEL_HEIGHT}
                    width={CELL_SIZE}
                    height={3}
                    rx={1}
                    fill={OVER_LIMIT_COLOR}
                  >
                    <title>{`Week of ${formatDate(wc.weekStart)}: ${formatMinutes(wc.sec)} scheduled (limit ${weeklyLimitHours}h)`}</title>
                  </rect>
                ))}

                {/* Heatmap cells */}
                {cells.map(cell => {
                  const cx = DAY_LABEL_WIDTH + cell.x * CELL_STEP + CELL_SIZE / 2;
                  const cy = GRID_TOP + cell.y * CELL_STEP + CELL_SIZE / 2;
                  const s = CELL_SIZE / 2;
                  const p = s / 3;
                  return (
                    <g key={cell.date} style={{ cursor: 'pointer' }} onClick={() => onDateClick && onDateClick(cell.date)}>
                      <rect
                        x={DAY_LABEL_WIDTH + cell.x * CELL_STEP}
                        y={GRID_TOP + cell.y * CELL_STEP}
                        width={CELL_SIZE}
                        height={CELL_SIZE}
                        rx={2}
                        ry={2}
                        fill={yearColors[cell.level]}
                        stroke={isInRange(cell.date) ? 'var(--text-primary, #1a202c)' : undefined}
                        strokeWidth={isInRange(cell.date) ? 2 : undefined}
                      >
                        <title>{`${formatDate(cell.date)}: ${formatMinutes(cell.sec)} (${cell.count} task${cell.count !== 1 ? 's' : ''})`}</title>
                      </rect>
                      {cell.date === todayStr && (
                        <polygon
                          points={`${cx},${cy-s} ${cx+p},${cy-p} ${cx+s},${cy} ${cx+p},${cy+p} ${cx},${cy+s} ${cx-p},${cy+p} ${cx-s},${cy} ${cx-p},${cy-p}`}
                          fill="#fff"
                          stroke="#000"
                          strokeWidth={1}
                          pointerEvents="none"
                        />
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
            {(() => {
              const step = maxSec / STEPS;
              return (
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 6, fontSize: '10px', color: 'var(--text-secondary, #4a5568)' }}>
                  <span>0</span>
                  {yearColors.map((c, i) => (
                    <div
                      key={i}
                      style={{ width: CELL_SIZE, height: CELL_SIZE, borderRadius: 2, background: c }}
                      title={i === 0 ? '0 min' : `${formatMinutes(Math.round(step * (i - 1)) + 1)}–${formatMinutes(Math.round(step * i))}`}
                    />
                  ))}
                  <span>{formatMinutes(maxSec)}</span>
                  <span style={{ marginLeft: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ display: 'inline-block', width: CELL_SIZE, height: 3, borderRadius: 1, background: OVER_LIMIT_COLOR }} />
                    Week over {weeklyLimitHours}h
                  </span>
                </div>
              );
            })()}
          </div>
        );
      })}
      {!showAllYears && hiddenCount > 0 && (
        <button
          onClick={() => setShowAllYears(true)}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--accent-primary)',
            cursor: 'pointer',
            fontSize: '0.875rem',
            padding: 'var(--spacing-xs) 0',
          }}
        >
          Show {hiddenCount} more {hiddenCount === 1 ? 'year' : 'years'}
        </button>
      )}
    </div>
  );
}

export default VideoDurationHeatmap;
