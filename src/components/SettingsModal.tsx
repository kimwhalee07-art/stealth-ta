'use client';

import React, { useEffect, useState } from 'react';
import { LogOut, Save, X } from 'lucide-react';
import { SmsOptions, SUBJECT_PRESETS, TeacherSettings, DifficultyThresholds } from '@/lib/types';
import { normalizeThresholds } from '@/lib/difficulty';
import { DifficultyThresholdSlider } from './DifficultyThresholdSlider';

interface SettingsModalProps {
  settings: TeacherSettings;
  onClose: () => void;
  onSave: (next: Partial<TeacherSettings>) => Promise<void>;
  onLogout?: () => void;
}

const CUSTOM_SUBJECT = '__custom__';

const SMS_OPTION_ITEMS: Array<{ key: keyof SmsOptions; label: string }> = [
  { key: 'includeScore', label: '시험 점수' },
  { key: 'includeWrongItems', label: '틀린 문항과 원인' },
  { key: 'includeNextHomework', label: '오늘 숙제' },
  { key: 'includeEncouragement', label: '격려 멘트' },
  { key: 'includeClassAverage', label: '반 평균 함께 표기' },
];

export function SettingsModal({ settings, onClose, onSave, onLogout }: SettingsModalProps) {
  const [samples, setSamples] = useState<string[]>([
    settings.toneSamples[0] || '',
    settings.toneSamples[1] || '',
    settings.toneSamples[2] || '',
  ]);
  const [smsOptions, setSmsOptions] = useState<SmsOptions>(settings.smsOptions);
  const [thresholds, setThresholds] = useState<DifficultyThresholds>(() =>
    normalizeThresholds(settings.difficultyThresholds)
  );
  const [saving, setSaving] = useState(false);

  const presetIds = SUBJECT_PRESETS.map((p) => p.id);
  const initialIsCustom = !presetIds.includes(settings.subjectPreset);
  const [subjectChoice, setSubjectChoice] = useState<string>(
    initialIsCustom ? CUSTOM_SUBJECT : settings.subjectPreset || 'math'
  );
  const [customSubject, setCustomSubject] = useState(initialIsCustom ? settings.subjectPreset : '');

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const subject = subjectChoice === CUSTOM_SUBJECT ? customSubject.trim() : subjectChoice;
    if (!subject) return;
    setSaving(true);
    try {
      await onSave({
        toneSamples: samples,
        smsOptions,
        subjectPreset: subject,
        difficultyThresholds: thresholds,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className="modal-title">설정</h2>
          </div>
          <button
            id="settings-close-btn"
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div className="modal-body">
            {/* 말투 샘플 */}
            <section>
              <h3 className="section-title" style={{ marginBottom: 10 }}>
                학부모 문자 말투
              </h3>
              <div className="stack-sm">
                {samples.map((val, idx) => (
                  <label key={idx} className="field">
                    <span className="field-label">
                      샘플 {idx + 1} {idx < 2 ? '(권장)' : '(선택)'}
                    </span>
                    <textarea
                      className="textarea"
                      rows={3}
                      value={val}
                      onChange={(e) => {
                        const next = [...samples];
                        next[idx] = e.target.value;
                        setSamples(next);
                      }}
                      placeholder="학부모님께 보냈던 문자 내용을 그대로 붙여넣어 주세요."
                    />
                  </label>
                ))}
              </div>
            </section>

            <hr className="divider" />

            {/* 문자 포함 항목 */}
            <section>
              <h3 className="section-title" style={{ marginBottom: 10 }}>
                학부모 문자에 넣을 항목
              </h3>
              <div>
                {SMS_OPTION_ITEMS.map((opt) => (
                  <button
                    key={opt.key}
                    id={`toggle-${opt.key}`}
                    type="button"
                    role="switch"
                    aria-checked={smsOptions[opt.key]}
                    className="switch-row"
                    onClick={() => setSmsOptions({ ...smsOptions, [opt.key]: !smsOptions[opt.key] })}
                  >
                    <span className="switch-copy">
                      <span className="switch-label">{opt.label}</span>
                    </span>
                    <span className="toggle" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>

            <hr className="divider" />

            {/* 반 정답률 4구간 임계값 */}
            <section>
              <DifficultyThresholdSlider
                value={thresholds}
                onChange={setThresholds}
                idPrefix="settings"
              />
            </section>

            <hr className="divider" />

            {/* 과목 */}
            <section>
              <h3 className="section-title" style={{ marginBottom: 10 }}>
                과목
              </h3>
              <div className="habit-chip-row">
                {SUBJECT_PRESETS.map((s) => (
                  <button
                    key={s.id}
                    id={`subject-chip-${s.id}`}
                    type="button"
                    className={`habit-chip ${subjectChoice === s.id ? 'active' : ''}`}
                    onClick={() => setSubjectChoice(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
                <button
                  id="subject-chip-custom"
                  type="button"
                  className={`habit-chip ${subjectChoice === CUSTOM_SUBJECT ? 'active' : ''}`}
                  onClick={() => setSubjectChoice(CUSTOM_SUBJECT)}
                >
                  직접 입력
                </button>
              </div>
              {subjectChoice === CUSTOM_SUBJECT && (
                <label className="field" style={{ marginTop: 10 }}>
                  <span className="field-label">과목명</span>
                  <input
                    id="settings-subject-custom-input"
                    className="input"
                    value={customSubject}
                    onChange={(e) => setCustomSubject(e.target.value)}
                    placeholder="예: 물리학Ⅱ, 경제, 제2외국어"
                    required
                  />
                </label>
              )}
            </section>

            {onLogout && (
              <>
                <hr className="divider" />
                <section className="settings-account">
                  <h3 className="section-title" style={{ marginBottom: 10 }}>
                    계정
                  </h3>
                  <button
                    id="settings-logout-btn"
                    type="button"
                    className="btn btn-danger btn-block"
                    onClick={() => {
                      onClose();
                      onLogout();
                    }}
                  >
                    <LogOut size={15} /> 로그아웃
                  </button>
                </section>
              </>
            )}
          </div>

          <div className="modal-foot">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              취소
            </button>
            <button id="save-settings-btn" type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={14} /> {saving ? '저장 중…' : '설정 저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
