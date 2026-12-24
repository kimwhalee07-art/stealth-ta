'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Mail,
  MessageSquare,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import {
  SmsOptions,
  SUBJECT_PRESETS,
  TeacherSettings,
  DifficultyThresholds,
  getSubjectLabel,
} from '@/lib/types';
import { normalizeThresholds } from '@/lib/difficulty';
import { DifficultyThresholdSlider } from './DifficultyThresholdSlider';

/** 설정 모달 화면 구분 — 'list'가 메인 리스트, 나머지는 하위(드릴다운) 화면 */
export type SettingsTab = 'list' | 'sms' | 'analysis' | 'subject' | 'account';

type SettingsSubSection = Exclude<SettingsTab, 'list'>;

interface SettingsModalProps {
  settings: TeacherSettings;
  initialTab?: SettingsTab;
  onClose: () => void;
  onSave: (next: Partial<TeacherSettings>) => Promise<void>;
  onLogout?: () => void;
  teacherEmail?: string;
}

const CUSTOM_SUBJECT = '__custom__';

const SUB_SECTION_TITLES: Record<SettingsSubSection, string> = {
  sms: '문자',
  analysis: '분석',
  subject: '과목',
  account: '계정',
};

const SMS_TOGGLE_ITEMS: Array<{ key: keyof SmsOptions; label: string }> = [
  { key: 'includeScore', label: '점수' },
  { key: 'includeClassAverage', label: '반 평균' },
  { key: 'includeClassAnalysis', label: '반 전체 분석' },
  { key: 'includePersonalAnalysis', label: '개인화 분석' },
  { key: 'includePreviousHistory', label: '이전 주차 흐름' },
  { key: 'includeMemo1', label: '개별 메모' },
];

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface SettingsDraft {
  smsOptions: SmsOptions;
  subjectChoice: string;
  customSubject: string;
  difficultyThresholds: DifficultyThresholds;
  defaultNextHomework: string;
  academyName: string;
  instructorName: string;
  defaultNotice: string;
}

/** 현재 초안을 PUT /api/settings 페이로드로 변환 (과목이 비어 있으면 과목 변경은 보내지 않음) */
function payloadFromDraft(draft: SettingsDraft): Partial<TeacherSettings> {
  const subject = (draft.subjectChoice === CUSTOM_SUBJECT ? draft.customSubject : draft.subjectChoice).trim();
  const payload: Partial<TeacherSettings> = {
    smsOptions: draft.smsOptions,
    difficultyThresholds: draft.difficultyThresholds,
    defaultNextHomework: draft.defaultNextHomework.trim(),
    academyName: draft.academyName.trim(),
    instructorName: draft.instructorName.trim(),
    defaultNotice: draft.defaultNotice.trim(),
  };
  if (subject) payload.subjectPreset = subject;
  return payload;
}

export function SettingsModal({
  settings,
  initialTab = 'list',
  onClose,
  onSave,
  onLogout,
  teacherEmail,
}: SettingsModalProps) {
  const [section, setSection] = useState<SettingsTab>(initialTab);
  const [academyName, setAcademyName] = useState(settings.academyName || '');
  const [instructorName, setInstructorName] = useState(settings.instructorName || '');
  const [defaultHomework, setDefaultHomework] = useState(settings.defaultNextHomework || '');
  const [defaultNotice, setDefaultNotice] = useState(settings.defaultNotice || '');
  const presetIds = SUBJECT_PRESETS.map((p) => p.id);
  const initialIsCustom = !presetIds.includes(settings.subjectPreset);
  const initialSmsOptions: SmsOptions = {
    ...settings.smsOptions,
    includeClassAnalysis: settings.smsOptions.includeClassAnalysis !== false,
    includePersonalAnalysis: settings.smsOptions.includePersonalAnalysis !== false,
    includePreviousHistory: settings.smsOptions.includePreviousHistory !== false,
    includeMemo1: settings.smsOptions.includeMemo1 !== false,
  };
  const initialThresholds = normalizeThresholds(settings.difficultyThresholds);
  const [smsOptions, setSmsOptions] = useState<SmsOptions>(initialSmsOptions);
  const [thresholds, setThresholds] = useState<DifficultyThresholds>(initialThresholds);
  const [subjectChoice, setSubjectChoice] = useState<string>(
    initialIsCustom ? CUSTOM_SUBJECT : settings.subjectPreset || 'math'
  );
  const [customSubject, setCustomSubject] = useState(initialIsCustom ? settings.subjectPreset : '');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [resetState, setResetState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [resetMessage, setResetMessage] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);

  const initialDraft: SettingsDraft = {
    smsOptions: initialSmsOptions,
    subjectChoice: initialIsCustom ? CUSTOM_SUBJECT : settings.subjectPreset || 'math',
    customSubject: initialIsCustom ? settings.subjectPreset : '',
    difficultyThresholds: initialThresholds,
    defaultNextHomework: settings.defaultNextHomework || '',
    academyName: settings.academyName || '',
    instructorName: settings.instructorName || '',
    defaultNotice: settings.defaultNotice || '',
  };
  const draftRef = useRef<SettingsDraft>(initialDraft);
  const savedJsonRef = useRef<string>(JSON.stringify(payloadFromDraft(initialDraft)));
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // 화면을 옮길 때마다 본문 스크롤을 맨 위로
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [section]);

  // 저장됨 표시는 잠시 뒤 조용히 사라짐
  useEffect(() => {
    if (saveStatus !== 'saved') return;
    const timer = setTimeout(() => {
      setSaveStatus((prev) => (prev === 'saved' ? 'idle' : prev));
    }, 1600);
    return () => clearTimeout(timer);
  }, [saveStatus]);

  // 닫힐 때 남은 타이머 정리
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  // 모든 변경을 순서대로 자동 저장 (연속 변경은 체인으로 직렬 처리)
  function enqueueSave(): Promise<boolean> {
    const run = saveChainRef.current.then(async () => {
      const payload = payloadFromDraft(draftRef.current);
      const json = JSON.stringify(payload);
      if (json === savedJsonRef.current) return true;
      setSaveStatus('saving');
      try {
        await onSave(payload);
        savedJsonRef.current = json;
        if (
          JSON.stringify(payloadFromDraft(draftRef.current)) === json &&
          saveTimerRef.current === null
        ) {
          setSaveStatus('saved');
        }
        return true;
      } catch {
        setSaveStatus('error');
        return false;
      }
    });
    saveChainRef.current = run.catch(() => false);
    return run;
  }

  function scheduleSave(delay: number) {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveStatus('idle');
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void enqueueSave();
    }, delay);
  }

  function saveNow() {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    void enqueueSave();
  }

  async function flushPending(): Promise<boolean> {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const ok = await enqueueSave();
    if (!ok) return false;
    // 저장 중에 추가 변경이 들어왔으면 한 번 더
    if (JSON.stringify(payloadFromDraft(draftRef.current)) !== savedJsonRef.current) {
      return await enqueueSave();
    }
    return true;
  }

  async function handleClose() {
    const ok = await flushPending();
    if (ok) onClose();
  }

  function handleTextChange(
    field: 'academyName' | 'instructorName' | 'defaultNextHomework' | 'defaultNotice',
    value: string
  ) {
    draftRef.current = { ...draftRef.current, [field]: value };
    if (field === 'academyName') setAcademyName(value);
    else if (field === 'instructorName') setInstructorName(value);
    else if (field === 'defaultNextHomework') setDefaultHomework(value);
    else setDefaultNotice(value);
    scheduleSave(500);
  }

  function handleToggleSms(key: keyof SmsOptions) {
    const next = { ...draftRef.current.smsOptions, [key]: !draftRef.current.smsOptions[key] };
    setSmsOptions(next);
    draftRef.current = { ...draftRef.current, smsOptions: next };
    saveNow();
  }

  function handleThresholdsChange(next: DifficultyThresholds) {
    const normalized = normalizeThresholds(next);
    setThresholds(normalized);
    draftRef.current = { ...draftRef.current, difficultyThresholds: normalized };
    scheduleSave(350);
  }

  function handleSubjectSelect(id: string) {
    setSubjectChoice(id);
    draftRef.current = { ...draftRef.current, subjectChoice: id };
    saveNow();
  }

  function handleCustomSubjectChange(value: string) {
    setCustomSubject(value);
    draftRef.current = { ...draftRef.current, subjectChoice: CUSTOM_SUBJECT, customSubject: value };
    scheduleSave(500);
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

  const isSub = section !== 'list';
  const smsSummary = academyName.trim();
  const analysisSummary = `${thresholds.join(' / ')}%`;
  const subjectSummary =
    subjectChoice === CUSTOM_SUBJECT
      ? customSubject.trim() || '직접 입력'
      : getSubjectLabel(subjectChoice);
  const accountSummary = teacherEmail ? teacherEmail : '비밀번호 · 로그아웃';

  const listRows: Array<{
    key: SettingsSubSection;
    label: string;
    summary: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'sms',
      label: '문자',
      summary: smsSummary,
      icon: <MessageSquare size={19} strokeWidth={1.75} aria-hidden="true" />,
    },
    {
      key: 'analysis',
      label: '분석',
      summary: analysisSummary,
      icon: <SlidersHorizontal size={19} strokeWidth={1.75} aria-hidden="true" />,
    },
    {
      key: 'subject',
      label: '과목',
      summary: subjectSummary,
      icon: <BookOpen size={19} strokeWidth={1.75} aria-hidden="true" />,
    },
    {
      key: 'account',
      label: '계정',
      summary: accountSummary,
      icon: <User size={19} strokeWidth={1.75} aria-hidden="true" />,
    },
  ];

  return (
    <div className="modal-backdrop" onClick={() => void handleClose()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head settings-head">
          <div className="settings-head-left">
            {isSub && (
              <button
                id="settings-back-btn"
                type="button"
                className="settings-back-btn"
                onClick={() => setSection('list')}
              >
                <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
                <span>설정</span>
              </button>
            )}
          </div>
          <h2 className="modal-title settings-head-title">
            {isSub ? SUB_SECTION_TITLES[section] : '설정'}
          </h2>
          <div className="settings-head-right">
            {saveStatus !== 'idle' && (
              <span
                id="settings-save-status"
                className={`settings-save-status${saveStatus === 'error' ? ' is-error' : ''}`}
                role="status"
                aria-live="polite"
              >
                {saveStatus === 'saving'
                  ? '저장 중…'
                  : saveStatus === 'saved'
                    ? '저장됨'
                    : '저장하지 못했습니다'}
              </span>
            )}
            <button
              id="settings-close-btn"
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => void handleClose()}
              aria-label="닫기"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div
          className="settings-form"
          style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}
        >
          <div
            ref={bodyRef}
            className={`modal-body settings-body${isSub ? '' : ' settings-body-list'}`}
          >
            {/* ==================== 메인 리스트 ==================== */}
            {section === 'list' && (
              <div className="settings-list" id="settings-list" aria-label="설정 항목">
                {listRows.map((row) => (
                  <button
                    key={row.key}
                    id={`settings-row-${row.key}`}
                    type="button"
                    className="settings-row"
                    onClick={() => setSection(row.key)}
                  >
                    <span className="settings-row-icon">{row.icon}</span>
                    <span className="settings-row-label">{row.label}</span>
                    <span className="settings-row-value" title={row.summary}>
                      {row.summary}
                    </span>
                    <ChevronRight
                      size={16}
                      strokeWidth={1.75}
                      className="settings-row-chevron"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            )}

            {/* ==================== 문자 하위 화면 ==================== */}
            {section === 'sms' && (
              <div
                id="settings-panel-sms"
                role="region"
                aria-label="문자 설정"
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
                        onChange={(e) => handleTextChange('academyName', e.target.value)}
                        onBlur={saveNow}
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
                        onChange={(e) => handleTextChange('instructorName', e.target.value)}
                        onBlur={saveNow}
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
                        onChange={(e) => handleTextChange('defaultNextHomework', e.target.value)}
                        onBlur={saveNow}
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
                        onChange={(e) => handleTextChange('defaultNotice', e.target.value)}
                        onBlur={saveNow}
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
                        onClick={() => handleToggleSms(opt.key)}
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

            {/* ==================== 분석 하위 화면 ==================== */}
            {section === 'analysis' && (
              <div
                id="settings-panel-analysis"
                role="region"
                aria-label="분석 설정"
                className="stack-md"
              >
                <section>
                  <DifficultyThresholdSlider
                    value={thresholds}
                    onChange={handleThresholdsChange}
                    idPrefix="settings"
                  />
                </section>
              </div>
            )}

            {/* ==================== 과목 하위 화면 ==================== */}
            {section === 'subject' && (
              <div
                id="settings-panel-subject"
                role="region"
                aria-label="과목 설정"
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
                        onClick={() => handleSubjectSelect(s.id)}
                      >
                        {s.label}
                      </button>
                    ))}
                    <button
                      id="subject-chip-custom"
                      type="button"
                      className={`habit-chip ${subjectChoice === CUSTOM_SUBJECT ? 'active' : ''}`}
                      onClick={() => handleSubjectSelect(CUSTOM_SUBJECT)}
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
                        onChange={(e) => handleCustomSubjectChange(e.target.value)}
                        onBlur={saveNow}
                        placeholder="예: 물리학Ⅱ, 경제, 제2외국어"
                      />
                    </label>
                  )}
                </section>
              </div>
            )}

            {/* ==================== 계정 하위 화면 ==================== */}
            {section === 'account' && (
              <div
                id="settings-panel-account"
                role="region"
                aria-label="계정 설정"
                className="stack-md"
              >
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
                          void (async () => {
                            const ok = await flushPending();
                            if (!ok) return;
                            onClose();
                            onLogout();
                          })();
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
        </div>
      </div>
    </div>
  );
}
