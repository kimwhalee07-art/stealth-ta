'use client';

import React, { useEffect, useState } from 'react';
import { LogOut, Mail, Save, X } from 'lucide-react';
import { SmsOptions, SUBJECT_PRESETS, TeacherSettings, DifficultyThresholds } from '@/lib/types';
import { normalizeThresholds } from '@/lib/difficulty';
import { DifficultyThresholdSlider } from './DifficultyThresholdSlider';

export type SettingsTab = 'sms' | 'analysis' | 'account';

interface SettingsModalProps {
  settings: TeacherSettings;
  initialTab?: SettingsTab;
  onClose: () => void;
  onSave: (next: Partial<TeacherSettings>) => Promise<void>;
  onLogout?: () => void;
  teacherEmail?: string;
}

const CUSTOM_SUBJECT = '__custom__';

const SETTINGS_TABS: Array<{ key: SettingsTab; label: string }> = [
  { key: 'sms', label: '문자' },
  { key: 'analysis', label: '분석' },
  { key: 'account', label: '계정' },
];

const SMS_TOGGLE_ITEMS: Array<{ key: keyof SmsOptions; label: string }> = [
  { key: 'includeScore', label: '점수' },
  { key: 'includeClassAverage', label: '반 평균' },
  { key: 'includeClassAnalysis', label: '반 전체 분석' },
  { key: 'includePersonalAnalysis', label: '개인화 분석' },
  { key: 'includePreviousHistory', label: '이전 주차 흐름' },
  { key: 'includeMemo1', label: '개별 메모' },
];

export function SettingsModal({
  settings,
  initialTab = 'sms',
  onClose,
  onSave,
  onLogout,
  teacherEmail,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [academyName, setAcademyName] = useState(settings.academyName || '');
  const [instructorName, setInstructorName] = useState(settings.instructorName || '');
  const [defaultHomework, setDefaultHomework] = useState(settings.defaultNextHomework || '');
  const [defaultNotice, setDefaultNotice] = useState(settings.defaultNotice || '');
  const [smsOptions, setSmsOptions] = useState<SmsOptions>(() => ({
    ...settings.smsOptions,
    includeClassAnalysis: settings.smsOptions.includeClassAnalysis !== false,
    includePersonalAnalysis: settings.smsOptions.includePersonalAnalysis !== false,
    includePreviousHistory: settings.smsOptions.includePreviousHistory !== false,
    includeMemo1: settings.smsOptions.includeMemo1 !== false,
  }));
  const [thresholds, setThresholds] = useState<DifficultyThresholds>(() =>
    normalizeThresholds(settings.difficultyThresholds)
  );
  const [saving, setSaving] = useState(false);
  const [resetState, setResetState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [resetMessage, setResetMessage] = useState('');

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
        smsOptions,
        subjectPreset: subject,
        difficultyThresholds: thresholds,
        defaultNextHomework: defaultHomework.trim(),
        academyName: academyName.trim(),
        instructorName: instructorName.trim(),
        defaultNotice: defaultNotice.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  async function handlePasswordReset() {
    if (!teacherEmail || resetState === 'sending') return;
    setResetState('sending');
    setResetMessage('');
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: teacherEmail }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (res.ok) {
        setResetState('sent');
        setResetMessage(data.message || '비밀번호 재설정 링크를 보내드렸습니다.');
      } else {
        setResetState('error');
        setResetMessage(data.error || '재설정 링크를 보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }
    } catch {
      setResetState('error');
      setResetMessage('네트워크 오류가 발생했습니다.');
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

        <div className="settings-tabs" role="tablist" aria-label="설정 구분">
          {SETTINGS_TABS.map((tab) => (
            <button
              key={tab.key}
              id={`settings-tab-${tab.key}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              aria-controls={`settings-panel-${tab.key}`}
              className={`settings-tab${activeTab === tab.key ? ' active' : ''}`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div className="modal-body">
            {/* ==================== 문자 탭 ==================== */}
            {activeTab === 'sms' && (
              <div
                id="settings-panel-sms"
                role="tabpanel"
                aria-labelledby="settings-tab-sms"
                className="stack-md"
              >
                <section>
                  <h3 className="section-title" style={{ marginBottom: 10 }}>
                    문자 기본 정보
                  </h3>
                  <div className="stack-sm">
                    <label className="field">
                      <span className="field-label">학원명</span>
                      <input
                        id="settings-academy-name-input"
                        className="input"
                        value={academyName}
                        onChange={(e) => setAcademyName(e.target.value)}
                        placeholder="○○수학"
                        maxLength={40}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">강사명</span>
                      <input
                        id="settings-instructor-name-input"
                        className="input"
                        value={instructorName}
                        onChange={(e) => setInstructorName(e.target.value)}
                        placeholder="김○○"
                        maxLength={30}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">고정 숙제</span>
                      <input
                        id="settings-default-homework-input"
                        className="input"
                        value={defaultHomework}
                        onChange={(e) => setDefaultHomework(e.target.value)}
                        placeholder="예: 미적분 워크북 p.64~71 (오답 재풀이 포함)"
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">고정 전달사항</span>
                      <textarea
                        id="settings-default-notice-input"
                        className="textarea"
                        rows={2}
                        value={defaultNotice}
                        onChange={(e) => setDefaultNotice(e.target.value)}
                        placeholder="예: 다음 주 화요일 단원평가 예정"
                        maxLength={300}
                      />
                    </label>
                  </div>
                </section>

                <hr className="divider" />

                <section>
                  <h3 className="section-title" style={{ marginBottom: 10 }}>
                    포함 항목
                  </h3>
                  <div>
                    {SMS_TOGGLE_ITEMS.map((opt) => (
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
              </div>
            )}

            {/* ==================== 분석 탭 ==================== */}
            {activeTab === 'analysis' && (
              <div
                id="settings-panel-analysis"
                role="tabpanel"
                aria-labelledby="settings-tab-analysis"
                className="stack-md"
              >
                <section>
                  <DifficultyThresholdSlider
                    value={thresholds}
                    onChange={setThresholds}
                    idPrefix="settings"
                  />
                </section>
              </div>
            )}

            {/* ==================== 계정 탭 ==================== */}
            {activeTab === 'account' && (
              <div
                id="settings-panel-account"
                role="tabpanel"
                aria-labelledby="settings-tab-account"
                className="stack-md"
              >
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

                <hr className="divider" />

                <section className="settings-account">
                  <h3 className="section-title" style={{ marginBottom: 10 }}>
                    비밀번호
                  </h3>
                  <button
                    id="settings-password-reset-btn"
                    type="button"
                    className="btn btn-secondary btn-block"
                    onClick={handlePasswordReset}
                    disabled={!teacherEmail || resetState === 'sending'}
                  >
                    <Mail size={15} />{' '}
                    {resetState === 'sending' ? '보내는 중…' : '비밀번호 재설정 링크 보내기'}
                  </button>
                  {resetMessage && (
                    <p
                      id="settings-password-reset-msg"
                      role="status"
                      className="settings-inline-msg"
                      style={{ color: resetState === 'error' ? 'var(--red)' : 'var(--text-3)' }}
                    >
                      {resetMessage}
                    </p>
                  )}
                </section>

                {onLogout && (
                  <>
                    <hr className="divider" />
                    <section className="settings-account">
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
            )}
          </div>

          <div className="modal-foot">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              취소
            </button>
            <button id="save-settings-btn" type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={14} /> {saving ? '저장 중…' : '저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
