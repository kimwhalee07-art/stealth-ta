'use client';

import React from 'react';
import { RotateCcw } from 'lucide-react';
import {
  DEFAULT_DIFFICULTY_THRESHOLDS,
  DIFFICULTY_BUCKETS,
  clampThresholdAt,
  getDifficultySegments,
  getThresholdBounds,
  isDefaultThresholds,
  normalizeThresholds,
} from '@/lib/difficulty';
import { DifficultyThresholds } from '@/lib/types';

interface DifficultyThresholdSliderProps {
  value: DifficultyThresholds;
  onChange: (next: DifficultyThresholds) => void;
  /** 리셋 버튼 노출 여부 (기본 true) */
  showReset?: boolean;
  /** input id 접두어 */
  idPrefix?: string;
  /** 헤더 오른쪽에 표시할 저장 상태 등 */
  statusSlot?: React.ReactNode;
}

const ROWS: Array<{ idx: 0 | 1 | 2; prev: string; next: string }> = [
  { idx: 0, prev: '최상', next: '상' },
  { idx: 1, prev: '상', next: '중' },
  { idx: 2, prev: '중', next: '하' },
];

const SEG_CLASS = ['mixer-seg-0', 'mixer-seg-1', 'mixer-seg-2', 'mixer-seg-3'];

/**
 * 반 정답률 4구간 임계값 믹서 — 얇은 수평 트랙 + #111111 직각 핸들 + 4구간 미리보기 바
 * 기본값 [30, 50, 70], 항상 t1 < t2 < t3 (최소 5% 간격) 유지
 */
export function DifficultyThresholdSlider({
  value,
  onChange,
  showReset = true,
  idPrefix = 'threshold',
  statusSlot,
}: DifficultyThresholdSliderProps) {
  const thresholds = normalizeThresholds(value);
  const segments = getDifficultySegments(thresholds);
  const isDefault = isDefaultThresholds(thresholds);

  return (
    <div className="mixer" id={`${idPrefix}-mixer`}>
      <div className="mixer-head">
        <span className="mixer-title">반 정답률 구간</span>
        <span className="mixer-readout tabular" aria-hidden="true">
          {thresholds.join(' / ')}%
        </span>
        {statusSlot}
        {showReset && (
          <button
            type="button"
            id={`${idPrefix}-reset-btn`}
            className="btn btn-ghost btn-sm mixer-reset"
            onClick={() => onChange([...DEFAULT_DIFFICULTY_THRESHOLDS] as DifficultyThresholds)}
            disabled={isDefault}
            aria-label="반 정답률 구간 기본값 30 / 50 / 70으로 되돌리기"
          >
            <RotateCcw size={12} /> 기본값
          </button>
        )}
      </div>

      <div
        className="mixer-meter"
        role="img"
        aria-label={`반 정답률 구간: 최상 0~${thresholds[0]}%, 상 ${thresholds[0] + 1}~${thresholds[1]}%, 중 ${thresholds[1] + 1}~${thresholds[2]}%, 하 ${thresholds[2] + 1}~100%`}
      >
        {segments.map((seg) => {
          if (seg.widthPct <= 0) return null;
          return (
            <div
              key={seg.label}
              className={`mixer-seg ${SEG_CLASS[DIFFICULTY_BUCKETS.indexOf(seg.label)] || ''}`}
              style={{ width: `${seg.widthPct}%` }}
              data-segment={seg.label}
            >
              <span className="mixer-seg-label">{seg.label}</span>
              {seg.widthPct >= 14 && (
                <span className="mixer-seg-range tabular">
                  {seg.minRate}–{seg.maxRate}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="mixer-rows">
        {ROWS.map((row) => {
          const bounds = getThresholdBounds(thresholds, row.idx);
          const v = thresholds[row.idx];
          const fillPct =
            bounds.max > bounds.min ? ((v - bounds.min) / (bounds.max - bounds.min)) * 100 : 0;
          return (
            <label key={row.idx} className="mixer-row">
              <span className="mixer-row-label">
                {row.prev} {row.next}
              </span>
              <input
                id={`${idPrefix}-threshold-${row.idx}`}
                className="mixer-range"
                type="range"
                min={bounds.min}
                max={bounds.max}
                step={1}
                value={v}
                style={{ '--mixer-fill': `${fillPct}%` } as React.CSSProperties}
                aria-label={`${row.prev}과 ${row.next} 구간 경계 반 정답률`}
                aria-valuetext={`${v}%`}
                onChange={(e) => onChange(clampThresholdAt(thresholds, row.idx, Number(e.target.value)))}
              />
              <output className="mixer-value tabular" htmlFor={`${idPrefix}-threshold-${row.idx}`}>
                {v}%
              </output>
            </label>
          );
        })}
      </div>
    </div>
  );
}
