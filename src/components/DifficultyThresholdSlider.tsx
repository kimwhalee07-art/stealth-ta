'use client';

import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  DEFAULT_DIFFICULTY_THRESHOLDS,
  DIFFICULTY_BUCKETS,
  clampThresholdAt,
  getDifficultySegments,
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
 * 반 정답률 4구간 임계값 믹서 — 얇은 수평 트랙 + #111111 직각 핸들 + 4구간 미리보기 바 + 직접 입력 가능한 % 숫자 칸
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
  // 숫자 칸을 편집하는 동안에만 입력 중인 문자열을 그대로 보여준다 (빈 값·미완성 입력 허용)
  const [editing, setEditing] = useState<{ idx: 0 | 1 | 2; draft: string } | null>(null);

  function startEditing(idx: 0 | 1 | 2, e: React.FocusEvent<HTMLInputElement>) {
    setEditing({ idx, draft: String(thresholds[idx]) });
    e.currentTarget.select();
  }

  function applyDraft(idx: 0 | 1 | 2, raw: string) {
    const digits = raw.replace(/[^0-9]/g, '').slice(0, 3);
    setEditing({ idx, draft: digits });
    if (digits === '') return;
    const next = clampThresholdAt(thresholds, idx, Number(digits));
    if (next[idx] !== thresholds[idx]) onChange(next);
  }

  function handleNumberKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      // 설정 모달 form 안에서 Enter가 저장(submit)으로 새지 않게
      e.preventDefault();
      e.currentTarget.blur();
    }
  }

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
            onClick={() => {
              setEditing(null);
              onChange([...DEFAULT_DIFFICULTY_THRESHOLDS] as DifficultyThresholds);
            }}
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
          const v = thresholds[row.idx];
          const displayValue = editing && editing.idx === row.idx ? editing.draft : String(v);
          return (
            <div key={row.idx} className="mixer-row">
              <span className="mixer-row-label">
                {row.prev} {row.next}
              </span>
              <input
                id={`${idPrefix}-threshold-${row.idx}`}
                className="mixer-range"
                type="range"
                min={0}
                max={100}
                step={1}
                value={v}
                style={{ '--mixer-fill': `${v}%` } as React.CSSProperties}
                aria-label={`${row.prev}과 ${row.next} 구간 경계 반 정답률`}
                aria-valuetext={`${v}%`}
                onChange={(e) => onChange(clampThresholdAt(thresholds, row.idx, Number(e.target.value)))}
              />
              <span className="mixer-value-field">
                <input
                  id={`${idPrefix}-threshold-input-${row.idx}`}
                  className="mixer-number tabular"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={3}
                  autoComplete="off"
                  value={displayValue}
                  onFocus={(e) => startEditing(row.idx, e)}
                  onChange={(e) => applyDraft(row.idx, e.target.value)}
                  onBlur={() => setEditing(null)}
                  onKeyDown={handleNumberKeyDown}
                  aria-label={`${row.prev}과 ${row.next} 구간 경계 반 정답률 숫자 입력`}
                />
                <span className="mixer-unit" aria-hidden="true">
                  %
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
