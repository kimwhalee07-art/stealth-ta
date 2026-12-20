'use client';

import React, { useEffect, useState } from 'react';
import { Save, X } from 'lucide-react';
import { SubjectPreset, TeacherSettings } from '@/lib/types';

interface SettingsModalProps {
  settings: TeacherSettings;
  onClose: () => void;
  onSave: (next: Partial<TeacherSettings>) => Promise<void>;
}

export function SettingsModal({ settings, onClose, onSave }: SettingsModalProps) {
  const [samples, setSamples] = useState<string[]>([
    settings.toneSamples[0] || '',
    settings.toneSamples[1] || '',
    settings.toneSamples[2] || '',
  ]);
  const [smsOptions, setSmsOptions] = useState(settings.smsOptions);
  const [subjectPreset, setSubjectPreset] = useState<SubjectPreset>(settings.subjectPreset);
  const [defaultNextHomework, setDefaultNextHomework] = useState(settings.defaultNextHomework || '');
  const [saving, setSaving] = useState(false);

  // 모달 열림 중 배경 스크롤 잠금
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        toneSamples: samples,
        smsOptions,
        subjectPreset,
        defaultNextHomework,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className="card-title">강사 맞춤 설정</h2>
            <p className="card-subtitle">말투 복제 샘플 · 문자 포함 항목 · 과목 프리셋 (DB 영속 저장)</p>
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

        <form onSubmit={handleSubmit} className="modal-body-scroll" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* ① 강사 말투 복제용 기존 학부모 문자 2~3개 */}
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
                ① 강사 말투 복제용 기존 학부모 문자 (2~3개 붙여넣기)
              </div>
              <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--text-muted)' }}>
                실제 보내셨던 문자를 붙여두면 인사말·문장 호흡·맺음말을 자연스럽게 맞춥니다. 생성 문자에는 브랜드/워터마크가 절대 들어가지 않습니다.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {samples.map((val, idx) => (
                  <div key={idx}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                      문자 샘플 {idx + 1} {idx < 2 ? '(권장)' : '(선택)'}
                    </div>
                    <textarea
                      className="textarea-control"
                      rows={3}
                      value={val}
                      onChange={(e) => {
                        const next = [...samples];
                        next[idx] = e.target.value;
                        setSamples(next);
                      }}
                      placeholder="기존에 학부모님께 보냈던 문자 내용을 그대로 붙여넣어 주세요."
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* ② 문자 포함 항목 ON/OFF 체크박스 + 기본 다음 수업·숙제 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>② 학부모 문자 포함 항목 ON/OFF</div>
                <div className="grid-2" style={{ gap: 8 }}>
                  {(
                    [
                      { key: 'includeScore', label: '시험 점수' },
                      { key: 'includeWrongItems', label: '틀린 문항 / 원인' },
                      { key: 'includeNextHomework', label: '다음 수업 · 숙제' },
                      { key: 'includeEncouragement', label: '격려 멘트' },
                      { key: 'includeClassAverage', label: '반 평균 함께 표기' },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.key}
                      className="checkbox-row"
                      style={{
                        padding: '8px 10px',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 4,
                        background: smsOptions[opt.key] ? 'var(--navy-soft)' : 'var(--bg-surface)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={smsOptions[opt.key]}
                        onChange={(e) => setSmsOptions({ ...smsOptions, [opt.key]: e.target.checked })}
                      />
                      <span style={{ fontSize: 13, fontWeight: 500 }}>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>기본 다음 수업 · 숙제 문구</span>
                <input
                  className="input-control"
                  value={defaultNextHomework}
                  onChange={(e) => setDefaultNextHomework(e.target.value)}
                  placeholder="예: 미적분 워크북 p.64~71 (오답 재풀이 포함)"
                />
              </label>
            </div>

            {/* ③ 과목 프리셋 */}
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>③ 과목 프리셋</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {(
                  [
                    { id: 'math', label: '수학' },
                    { id: 'english', label: '영어' },
                    { id: 'korean', label: '국어' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`btn ${subjectPreset === item.id ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setSubjectPreset(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="modal-sticky-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              취소
            </button>
            <button id="save-settings-btn" type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={14} /> {saving ? '저장 중...' : '설정 저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
