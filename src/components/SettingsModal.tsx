'use client';

import React, { useEffect, useState } from 'react';
import { LogOut, Save, X } from 'lucide-react';
import { SmsOptions, SUBJECT_PRESETS, TeacherSettings } from '@/lib/types';

interface SettingsModalProps {
  settings: TeacherSettings;
  onClose: () => void;
  onSave: (next: Partial<TeacherSettings>) => Promise<void>;
  onLogout?: () => void;
}

const CUSTOM_SUBJECT = '__custom__';

const SMS_OPTION_ITEMS: Array<{ key: keyof SmsOptions; label: string; desc: string }> = [
  { key: 'includeScore', label: '시험 점수', desc: '이번 시험 점수를 알립니다.' },
  { key: 'includeWrongItems', label: '틀린 문항과 원인', desc: '틀린 번호와 원인을 요약해 넣습니다.' },
  { key: 'includeNextHomework', label: '오늘 숙제', desc: '오늘 숙제를 다음 수업 안내로 넣습니다.' },
  { key: 'includeEncouragement', label: '격려 멘트', desc: '따뜻한 마무리 문장을 넣습니다.' },
  { key: 'includeClassAverage', label: '반 평균 함께 표기', desc: '점수 옆에 반 평균을 덧붙입니다.' },
];

export function SettingsModal({ settings, onClose, onSave, onLogout }: SettingsModalProps) {
  const [samples, setSamples] = useState<string[]>([
    settings.toneSamples[0] || '',
    settings.toneSamples[1] || '',
    settings.toneSamples[2] || '',
  ]);
  const [smsOptions, setSmsOptions] = useState<SmsOptions>(settings.smsOptions);
  const [defaultNextHomework, setDefaultNextHomework] = useState(settings.defaultNextHomework || '');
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
        defaultNextHomework,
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
            <p className="modal-sub">말투, 문자에 넣을 항목, 과목을 내 수업에 맞게 설정합니다.</p>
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
              <h3 className="section-title" style={{ marginBottom: 4 }}>
                학부모 문자 말투
              </h3>
              <p className="card-sub" style={{ marginBottom: 10 }}>
                평소 학부모님께 보내던 문자를 붙여넣으면 인사말과 말투를 맞춥니다.
              </p>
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
              <h3 className="section-title" style={{ marginBottom: 4 }}>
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
                      <span className="switch-desc" style={{ display: 'block' }}>
                        {opt.desc}
                      </span>
                    </span>
                    <span className="toggle" aria-hidden="true" />
                  </button>
                ))}
              </div>
              <label className="field" style={{ marginTop: 14 }}>
                <span className="field-label">기본 숙제 문구</span>
                <input
                  className="input"
                  value={defaultNextHomework}
                  onChange={(e) => setDefaultNextHomework(e.target.value)}
                  placeholder="예: 미적분 워크북 p.64~71 (오답 재풀이 포함)"
                />
                <span className="field-hint">‘오늘 숙제’를 비워 두었을 때 대신 쓰입니다.</span>
              </label>
            </section>

            <hr className="divider" />

            {/* 과목 */}
            <section>
              <h3 className="section-title" style={{ marginBottom: 4 }}>
                과목
              </h3>
              <p className="card-sub" style={{ marginBottom: 10 }}>
                과목에 맞는 표현으로 분석과 학부모 문자를 다듬습니다.
              </p>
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
                  <h3 className="section-title" style={{ marginBottom: 4 }}>
                    계정
                  </h3>
                  <p className="card-sub" style={{ marginBottom: 10 }}>
                    이 기기에서 로그아웃합니다. 등록한 학생 정보는 그대로 남습니다.
                  </p>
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
