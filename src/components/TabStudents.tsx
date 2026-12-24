'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  ImagePlus,
  Loader2,
  Lock,
  Save,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { compressRosterImage, parseBulkStudentLines } from '@/lib/client-utils';
import { isDuplicateStudent, normalizePhone, RosterExtractedRow } from '@/lib/roster';
import {
  ClassRoom,
  Exam,
  ExamSubmission,
  ParentMessage,
  Student,
  WeeklyMemo,
  WeeklyPrivateMemoRecord,
  WeeklyScoreRecord,
} from '@/lib/types';

interface TabStudentsProps {
  activeClass: ClassRoom | null;
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  messages: ParentMessage[];
  scoreHistory: WeeklyScoreRecord[];
  selectedWeekKey: string;
  selectedWeekLabel: string;
  weeklyMemos: WeeklyMemo[];
  initialStudentId?: string;
  classes?: ClassRoom[];
  allStudents?: Student[];
  onSelectWeek: (weekKey: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

function formatSavedAt(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}.${dd} ${hh}:${mi}`;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

interface RosterEditRow {
  key: string;
  name: string;
  parentPhone: string;
  checked: boolean;
}

interface RosterDupFlag {
  existing: boolean;
  inList: boolean;
}

interface RosterModalState {
  stage: 'reading' | 'preview' | 'saving' | 'done' | 'error';
  rows: RosterEditRow[];
  targetClassId: string;
  message?: string;
  registeredCount?: number;
  registeredClassName?: string;
}

function formatYmd(iso: string): string {
  return iso ? iso.slice(0, 10).replace(/-/g, '.') : '-';
}

export function TabStudents({
  activeClass,
  students,
  exams,
  submissions,
  messages,
  scoreHistory,
  selectedWeekKey,
  selectedWeekLabel,
  weeklyMemos,
  initialStudentId,
  classes,
  allStudents,
  onSelectWeek,
  onRefresh,
  onToast,
}: TabStudentsProps) {
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    initialStudentId || students[0]?.id || ''
  );

  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);

  // 명단 사진 등록
  const [rosterModal, setRosterModal] = useState<RosterModalState | null>(null);
  const rosterInputRef = useRef<HTMLInputElement | null>(null);
  const rosterRequestIdRef = useRef(0);
  const classList = useMemo(() => {
    if (classes && classes.length > 0) return classes;
    return activeClass ? [activeClass] : [];
  }, [classes, activeClass]);
  const studentPool = allStudents ?? students;

  // 주차별 메모 1 (공개·문자 반영) — 서버 값(baseline)과 입력값(draft) 분리
  const [publicDraft, setPublicDraft] = useState('');
  const [publicBaseline, setPublicBaseline] = useState('');
  const [publicSaved, setPublicSaved] = useState<SaveState>('idle');
  const [publicSavedAt, setPublicSavedAt] = useState<string | null>(null);

  // 주차별 메모 2 (강사 비공개) — 전용 API로만 조회/저장
  const [privateDraft, setPrivateDraft] = useState('');
  const [privateBaseline, setPrivateBaseline] = useState('');
  const [privateLoading, setPrivateLoading] = useState(false);
  const [privateSaved, setPrivateSaved] = useState<SaveState>('idle');
  const [privateSavedAt, setPrivateSavedAt] = useState<string | null>(null);
  const [allPrivateMemos, setAllPrivateMemos] = useState<WeeklyPrivateMemoRecord[]>([]);

  // 통합 메모 (전체 주차 모아보기)
  const [integratedOpen, setIntegratedOpen] = useState(false);

  const activeStudent = students.find((s) => s.id === selectedStudentId) || students[0] || null;
  const activeStudentIdRef = useRef<string>('');
  const memoContextRef = useRef('');
  const publicDraftRef = useRef('');
  const publicBaselineRef = useRef('');

  const [viewerImageUrl, setViewerImageUrl] = useState<string | null>(null);
  const [viewerCaption, setViewerCaption] = useState('');

  useEffect(() => {
    if (initialStudentId && students.some((s) => s.id === initialStudentId)) {
      setSelectedStudentId(initialStudentId);
    }
  }, [initialStudentId, students]);

  // 학생 또는 주차가 바뀔 때: 해당 주차 메모1 초기화 + 그 주차 메모2·전체 주차 메모2 조회
  // (편집 중 리프레시로 입력이 날아가지 않도록, 컨텍스트가 같을 때는 다시 덮어쓰지 않음)
  useEffect(() => {
    const st = activeStudent;
    if (!st) return;
    const ctx = `${st.id}|${selectedWeekKey}`;
    activeStudentIdRef.current = st.id;
    memoContextRef.current = ctx;

    const memoRecord = weeklyMemos.find(
      (m) => m.studentId === st.id && m.weekKey === selectedWeekKey
    );
    const memo1 = memoRecord?.memo1 || '';
    publicDraftRef.current = memo1;
    publicBaselineRef.current = memo1;
    setPublicDraft(memo1);
    setPublicBaseline(memo1);
    setPublicSaved(memoRecord ? 'saved' : 'idle');
    setPublicSavedAt(memoRecord?.updatedAt ?? null);

    setPrivateDraft('');
    setPrivateBaseline('');
    setPrivateSaved('idle');
    setPrivateSavedAt(null);
    setPrivateLoading(true);

    let cancelled = false;
    fetch(
      `/api/students/${st.id}/private-memo?weekKey=${encodeURIComponent(selectedWeekKey)}`,
      { cache: 'no-store' }
    )
      .then((r) => r.json())
      .then((data) => {
        if (cancelled || memoContextRef.current !== ctx) return;
        const priv = data.privateMemo || '';
        setPrivateDraft(priv);
        setPrivateBaseline(priv);
        setPrivateSaved(data.updatedAt ? 'saved' : 'idle');
        setPrivateSavedAt(data.updatedAt ?? null);
        setAllPrivateMemos(Array.isArray(data.all) ? data.all : []);
      })
      .catch(() => {
        if (cancelled || memoContextRef.current !== ctx) return;
        setPrivateDraft('');
        setPrivateBaseline('');
      })
      .finally(() => {
        if (!cancelled && memoContextRef.current === ctx) setPrivateLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStudent?.id, selectedWeekKey]);

  // 서버의 주차별 메모1이 갱신돼도, 사용자가 편집 중(dirty)이 아니면 그대로 동기화만 유지
  useEffect(() => {
    if (!activeStudent) return;
    if (memoContextRef.current !== `${activeStudent.id}|${selectedWeekKey}`) return;
    if (publicDraftRef.current !== publicBaselineRef.current) return; // 편집 중이면 건드리지 않음
    const serverVal =
      weeklyMemos.find((m) => m.studentId === activeStudent.id && m.weekKey === selectedWeekKey)
        ?.memo1 || '';
    if (serverVal !== publicBaselineRef.current) {
      publicDraftRef.current = serverVal;
      publicBaselineRef.current = serverVal;
      setPublicDraft(serverVal);
      setPublicBaseline(serverVal);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weeklyMemos, activeStudent?.id, selectedWeekKey]);

  const parsedBulkRows = useMemo(() => parseBulkStudentLines(bulkText), [bulkText]);

  const studentHistory = useMemo(
    () =>
      activeStudent
        ? scoreHistory
            .filter((h) => h.studentId === activeStudent.id)
            .sort((a, b) => (a.recordedAt > b.recordedAt ? 1 : -1))
        : [],
    [activeStudent, scoreHistory]
  );

  const studentSubmissions = useMemo(
    () => (activeStudent ? submissions.filter((s) => s.studentId === activeStudent.id) : []),
    [activeStudent, submissions]
  );

  const studentMessages = useMemo(
    () => (activeStudent ? messages.filter((m) => m.studentId === activeStudent.id) : []),
    [activeStudent, messages]
  );

  const publicDirty = publicDraft !== publicBaseline;
  const privateDirty = privateDraft !== privateBaseline;

  // 통합 메모: 이 학생의 모든 주차 메모 1·메모 2를 최신 주차순으로 합쳐 보여줌
  const integratedWeeks = useMemo(() => {
    if (!activeStudent) return [];
    const map = new Map<
      string,
      { weekKey: string; weekLabel: string; memo1: string; memo2: string; updatedAt: string }
    >();
    for (const m of weeklyMemos) {
      if (m.studentId !== activeStudent.id) continue;
      const cur = map.get(m.weekKey) || {
        weekKey: m.weekKey,
        weekLabel: m.weekLabel || m.weekKey,
        memo1: '',
        memo2: '',
        updatedAt: '',
      };
      cur.memo1 = m.memo1;
      if (m.weekLabel) cur.weekLabel = m.weekLabel;
      if (!cur.updatedAt || m.updatedAt > cur.updatedAt) cur.updatedAt = m.updatedAt;
      map.set(m.weekKey, cur);
    }
    for (const p of allPrivateMemos) {
      if (p.studentId !== activeStudent.id) continue;
      const cur = map.get(p.weekKey) || {
        weekKey: p.weekKey,
        weekLabel: p.weekLabel || p.weekKey,
        memo1: '',
        memo2: '',
        updatedAt: '',
      };
      cur.memo2 = p.memo2;
      if (p.weekLabel) cur.weekLabel = p.weekLabel;
      if (!cur.updatedAt || p.updatedAt > cur.updatedAt) cur.updatedAt = p.updatedAt;
      map.set(p.weekKey, cur);
    }
    return Array.from(map.values())
      .filter((w) => w.memo1.trim() || w.memo2.trim())
      .sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1));
  }, [activeStudent, weeklyMemos, allPrivateMemos]);

  function findClassStudents(targetClassId: string): Student[] {
    return studentPool.filter((s) => s.classId === targetClassId);
  }

  function computeRosterDupFlags(
    rows: RosterEditRow[],
    targetClassId: string
  ): Record<string, RosterDupFlag> {
    const existing = findClassStudents(targetClassId);
    const flags: Record<string, RosterDupFlag> = {};
    rows.forEach((row, index) => {
      const isExisting = existing.some((st) =>
        isDuplicateStudent(row, { name: st.name, parentPhone: st.parentPhone })
      );
      let isInList = false;
      if (!isExisting) {
        for (let j = 0; j < rows.length; j += 1) {
          if (j === index) continue;
          if (isDuplicateStudent(row, rows[j])) {
            isInList = true;
            break;
          }
        }
      }
      flags[row.key] = { existing: isExisting, inList: isInList };
    });
    return flags;
  }

  const rosterDupFlags = useMemo<Record<string, RosterDupFlag>>(() => {
    if (!rosterModal || (rosterModal.stage !== 'preview' && rosterModal.stage !== 'saving')) return {};
    return computeRosterDupFlags(rosterModal.rows, rosterModal.targetClassId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterModal, studentPool]);

  const rosterCheckedCount = useMemo(() => {
    if (!rosterModal || (rosterModal.stage !== 'preview' && rosterModal.stage !== 'saving')) return 0;
    return rosterModal.rows.filter((r) => r.checked && r.name.trim().length > 0).length;
  }, [rosterModal]);

  function buildRosterRows(extracted: RosterExtractedRow[], targetClassId: string): RosterEditRow[] {
    const base: RosterEditRow[] = [];
    extracted.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const name = String(item.name ?? '').trim();
      const parentPhone = normalizePhone(String(item.parentPhone ?? ''));
      if (!name && !parentPhone) return;
      base.push({ key: `r-${Date.now()}-${idx}`, name, parentPhone, checked: true });
    });
    const flags = computeRosterDupFlags(base, targetClassId);
    return base.map((row) => ({
      ...row,
      checked: !(flags[row.key]?.existing || flags[row.key]?.inList),
    }));
  }

  function handleRosterPick() {
    rosterInputRef.current?.click();
  }

  async function startRosterExtraction(file: File) {
    const requestId = rosterRequestIdRef.current + 1;
    rosterRequestIdRef.current = requestId;
    const targetClassId = activeClass?.id || '';
    setRosterModal({ stage: 'reading', rows: [], targetClassId });

    try {
      const compressed = await compressRosterImage(file);
      const form = new FormData();
      form.append('file', compressed.blob, 'roster.jpg');

      const res = await fetch('/api/students/extract-roster', { method: 'POST', body: form });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; rows?: RosterExtractedRow[]; error?: string }
        | null;
      if (requestId !== rosterRequestIdRef.current) return;

      if (!res.ok) {
        const message =
          res.status === 401
            ? '다시 로그인해 주세요.'
            : data?.error || '명단을 읽지 못했어요. 잠시 후 다시 시도해 주세요.';
        setRosterModal({ stage: 'error', rows: [], targetClassId, message });
        return;
      }

      const rows = buildRosterRows(Array.isArray(data?.rows) ? data!.rows : [], targetClassId);
      if (rows.length === 0) {
        setRosterModal({
          stage: 'error',
          rows: [],
          targetClassId,
          message: '사진에서 이름을 찾지 못했어요. 명단이 크게 보이게 다시 찍어 주세요.',
        });
        return;
      }
      setRosterModal({ stage: 'preview', rows, targetClassId });
    } catch (err) {
      if (requestId !== rosterRequestIdRef.current) return;
      const message =
        err instanceof Error && err.message
          ? err.message
          : '명단을 읽지 못했어요. 잠시 후 다시 시도해 주세요.';
      setRosterModal({ stage: 'error', rows: [], targetClassId, message });
    }
  }

  async function handleRosterFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await startRosterExtraction(file);
  }

  function updateRosterRow(
    key: string,
    patch: Partial<Pick<RosterEditRow, 'name' | 'parentPhone' | 'checked'>>,
    recalcCheck: boolean
  ) {
    setRosterModal((prev) => {
      if (!prev || prev.stage !== 'preview') return prev;
      let rows = prev.rows.map((r) => (r.key === key ? { ...r, ...patch } : r));
      if (recalcCheck) {
        const flags = computeRosterDupFlags(rows, prev.targetClassId);
        rows = rows.map((r) =>
          r.key === key ? { ...r, checked: !(flags[r.key]?.existing || flags[r.key]?.inList) } : r
        );
      }
      return { ...prev, rows, message: undefined };
    });
  }

  function removeRosterRow(key: string) {
    setRosterModal((prev) => {
      if (!prev || prev.stage !== 'preview') return prev;
      return { ...prev, rows: prev.rows.filter((r) => r.key !== key), message: undefined };
    });
  }

  function changeRosterClass(classId: string) {
    setRosterModal((prev) => {
      if (!prev || prev.stage !== 'preview') return prev;
      const flags = computeRosterDupFlags(prev.rows, classId);
      const rows = prev.rows.map((r) => ({
        ...r,
        checked: !(flags[r.key]?.existing || flags[r.key]?.inList),
      }));
      return { ...prev, targetClassId: classId, rows, message: undefined };
    });
  }

  async function handleRosterRegister() {
    if (!rosterModal || rosterModal.stage !== 'preview') return;
    const { targetClassId } = rosterModal;
    const selected = rosterModal.rows
      .filter((r) => r.checked && r.name.trim().length > 0)
      .map((r) => ({ name: r.name.trim(), parentPhone: normalizePhone(r.parentPhone) }));
    if (!targetClassId || selected.length === 0) return;

    const registeredClassName = classList.find((c) => c.id === targetClassId)?.name || '';
    setRosterModal({ ...rosterModal, stage: 'saving', message: undefined });
    try {
      const res = await fetch('/api/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId: targetClassId, rows: selected }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        const message = data?.error || '등록하지 못했어요. 잠시 후 다시 시도해 주세요.';
        setRosterModal({ ...rosterModal, stage: 'preview', message });
        onToast('명단을 등록하지 못했습니다.');
        return;
      }
      await onRefresh();
      setRosterModal({
        stage: 'done',
        rows: [],
        targetClassId,
        registeredCount: selected.length,
        registeredClassName,
      });
    } catch {
      setRosterModal({
        ...rosterModal,
        stage: 'preview',
        message: '등록하지 못했어요. 잠시 후 다시 시도해 주세요.',
      });
      onToast('명단을 등록하지 못했습니다.');
    }
  }

  async function handleBulkInsert() {
    if (!activeClass || parsedBulkRows.length === 0) return;
    setBulkSaving(true);
    try {
      const res = await fetch('/api/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId: activeClass.id, rows: parsedBulkRows }),
      });
      if (!res.ok) {
        onToast('명단을 등록하지 못했습니다.');
        return;
      }
      setBulkText('');
      setShowBulkModal(false);
      await onRefresh();
      onToast(`${parsedBulkRows.length}명을 등록했습니다.`);
    } finally {
      setBulkSaving(false);
    }
  }

  async function handleSavePublicMemo() {
    if (!activeStudent) return;
    const value = publicDraft;
    const studentId = activeStudent.id;
    const weekKey = selectedWeekKey;
    const ctx = `${studentId}|${weekKey}`;
    setPublicSaved('saving');
    try {
      const res = await fetch(`/api/students/${studentId}/weekly-memo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekKey, weekLabel: selectedWeekLabel, memo1: value }),
      });
      if (!res.ok) {
        setPublicSaved('error');
        onToast('메모를 저장하지 못했습니다.');
        return;
      }
      const data = await res.json().catch(() => null);
      const savedAt = data?.memo?.updatedAt || new Date().toISOString();
      if (memoContextRef.current === ctx) {
        publicBaselineRef.current = value;
        setPublicBaseline(value);
        setPublicSaved('saved');
        setPublicSavedAt(savedAt);
      }
      onToast(`${selectedWeekLabel} 메모 1을 저장했습니다.`);
      await onRefresh();
    } catch {
      setPublicSaved('error');
      onToast('메모를 저장하지 못했습니다.');
    }
  }

  async function handleSavePrivateMemo() {
    if (!activeStudent) return;
    const value = privateDraft;
    const studentId = activeStudent.id;
    const weekKey = selectedWeekKey;
    const ctx = `${studentId}|${weekKey}`;
    setPrivateSaved('saving');
    try {
      const res = await fetch(`/api/students/${studentId}/private-memo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          privateMemo: value,
          weekKey,
          weekLabel: selectedWeekLabel,
        }),
      });
      if (!res.ok) {
        setPrivateSaved('error');
        onToast('메모를 저장하지 못했습니다.');
        return;
      }
      const data = await res.json().catch(() => null);
      const savedAt = data?.updatedAt || new Date().toISOString();
      if (memoContextRef.current === ctx) {
        setPrivateBaseline(value);
        setPrivateSaved('saved');
        setPrivateSavedAt(savedAt);
        setAllPrivateMemos((prev) => {
          const rest = prev.filter((m) => m.weekKey !== weekKey);
          return [
            ...rest,
            { studentId, weekKey, weekLabel: selectedWeekLabel, memo2: value, updatedAt: savedAt },
          ];
        });
      }
      onToast(`${selectedWeekLabel} 메모 2를 저장했습니다.`);
    } catch {
      setPrivateSaved('error');
      onToast('메모를 저장하지 못했습니다.');
    }
  }

  async function handleViewSheetPage(pageId: string, label: string) {
    const res = await fetch(`/api/storage/signed-url?pageId=${encodeURIComponent(pageId)}`);
    const data = await res.json();
    if (!res.ok || !data.url) {
      onToast('시험지 사진을 불러오지 못했습니다.');
      return;
    }
    setViewerCaption(label);
    setViewerImageUrl(data.url);
  }

  async function handleDeleteSheetPage(pageId: string) {
    const res = await fetch(`/api/storage/signed-url?pageId=${encodeURIComponent(pageId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await onRefresh();
      onToast('사진을 삭제했습니다.');
    }
  }

  if (!activeClass) {
    return (
      <div className="card empty">
        <span className="empty-icon">
          <UserPlus size={20} />
        </span>
        <div className="empty-title">반을 먼저 만들어 주세요</div>
        <p className="empty-desc">홈에서 반을 만들면 학생 명단을 등록할 수 있습니다.</p>
      </div>
    );
  }

  return (
    <div className="stack-md">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">{activeClass.name} 학생</h1>
          <p className="page-sub">등록 학생 {students.length}명 · {selectedWeekLabel} 기준 주차별 메모와 성적을 관리합니다.</p>
        </div>
        <div className="page-head-actions">
          <button
            id="roster-photo-open-btn"
            type="button"
            className="btn btn-primary"
            onClick={handleRosterPick}
          >
            <Camera size={15} /> 명단 사진 등록
          </button>
          <button
            id="bulk-paste-open-btn"
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowBulkModal(true)}
          >
            <ClipboardPaste size={15} /> 명단 일괄 등록
          </button>
        </div>
      </div>

      <input
        ref={rosterInputRef}
        id="roster-photo-input"
        className="roster-file-input"
        type="file"
        accept="image/*"
        aria-label="명단 사진 선택"
        tabIndex={-1}
        onChange={handleRosterFileChange}
      />

      {students.length === 0 ? (
        <div className="card empty">
          <span className="empty-icon">
            <UserPlus size={20} />
          </span>
          <div className="empty-title">등록된 학생이 없습니다</div>
          <p className="empty-desc">명단을 사진으로 찍거나 복사해서 한 번에 등록해 보세요.</p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary" onClick={handleRosterPick}>
              <Camera size={15} /> 명단 사진 등록
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowBulkModal(true)}
            >
              <ClipboardPaste size={15} /> 명단 복붙 등록
            </button>
          </div>
        </div>
      ) : (
        <div className="split">
          {/* 학생 목록 */}
          <div id="student-list-card" className="card" style={{ overflow: 'hidden' }}>
            <div className="card-head" style={{ padding: '12px 16px' }}>
              <span style={{ fontWeight: 700, fontSize: 13.5 }}>학생 {students.length}명</span>
            </div>
            <div>
              {students.map((st) => {
                const isSelected = st.id === activeStudent?.id;
                const latestSub = submissions.find((s) => s.studentId === st.id);
                return (
                  <button
                    key={st.id}
                    type="button"
                    className={`person-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedStudentId(st.id);
                      if (typeof window !== 'undefined' && window.innerWidth <= 900) {
                        requestAnimationFrame(() => {
                          document.getElementById('student-detail-panel')?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          });
                        });
                      }
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: 13.5,
                          color: isSelected ? 'var(--text-strong)' : 'var(--text)',
                        }}
                      >
                        {st.name}
                      </div>
                      <div className="tabular" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                        {st.parentPhone || '연락처 없음'}
                      </div>
                    </div>
                    <span className="pill tabular">
                      {latestSub?.score !== null && latestSub?.score !== undefined
                        ? `${latestSub.score}점`
                        : '-'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 학생 상세 */}
          {activeStudent && (
            <div
              id="student-detail-panel"
              className="stack-md"
              style={{ scrollMarginTop: 90 }}
            >
              <div className="row-between">
                <div className="row" style={{ gap: 6 }}>
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em' }}>
                    {activeStudent.name}
                  </h2>
                  <span className="pill tabular">{activeStudent.parentPhone || '연락처 없음'}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm mobile-only-inline"
                  onClick={() => {
                    document.getElementById('student-list-card')?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  }}
                >
                  <ArrowUp size={13} /> 목록
                </button>
              </div>

              {/* 주차별 성적 */}
              <div className="card card-pad">
                <div className="row-between" style={{ marginBottom: 12, alignItems: 'flex-start' }}>
                  <div>
                    <h3 className="card-title">주차별 성적</h3>
                    <p className="card-sub">학생 점수 실선 · 반 평균 점선</p>
                  </div>
                </div>

                {studentHistory.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-3)', padding: '8px 0' }}>
                    아직 쌓인 성적 기록이 없습니다.
                  </div>
                ) : (
                  <div className="chart-wrap">
                    <svg
                      viewBox="0 0 560 150"
                      style={{ width: '100%', height: 150, display: 'block' }}
                      role="img"
                      aria-label="주차별 성적 추이 그래프"
                    >
                      {[25, 50, 75, 100].map((v) => {
                        const y = 130 - v * 1.1;
                        return (
                          <g key={v}>
                            <line x1="36" y1={y} x2="540" y2={y} stroke="#e5e5e5" strokeWidth="1" />
                            <text x="8" y={y + 4} fontSize="10" fill="#737373">
                              {v}
                            </text>
                          </g>
                        );
                      })}
                      <polyline
                        fill="none"
                        stroke="#a3a3a3"
                        strokeWidth="1.5"
                        strokeDasharray="4 4"
                        points={studentHistory
                          .map((h, i) => {
                            const x = 60 + (i * 450) / Math.max(studentHistory.length - 1, 1);
                            const y = 130 - h.classAverage * 1.1;
                            return `${x},${y}`;
                          })
                          .join(' ')}
                      />
                      <polyline
                        fill="none"
                        stroke="#111111"
                        strokeWidth="2"
                        points={studentHistory
                          .map((h, i) => {
                            const x = 60 + (i * 450) / Math.max(studentHistory.length - 1, 1);
                            const y = 130 - h.score * 1.1;
                            return `${x},${y}`;
                          })
                          .join(' ')}
                      />
                      {studentHistory.map((h, i) => {
                        const x = 60 + (i * 450) / Math.max(studentHistory.length - 1, 1);
                        const y = 130 - h.score * 1.1;
                        return (
                          <g key={h.id}>
                            <circle cx={x} cy={y} r="3.5" fill="#111111" />
                            <text
                              x={x}
                              y={y - 8}
                              textAnchor="middle"
                              fontSize="11"
                              fontWeight="700"
                              fill="#0a0a0a"
                            >
                              {h.score}
                            </text>
                            <text x={x} y="144" textAnchor="middle" fontSize="10" fill="#737373">
                              {h.weekLabel.replace(/^\d+년\s*/, '')}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}
              </div>

              {/* 주차별 메모 1 / 메모 2 */}
              <div id="weekly-memo-section" className="memo-week-head">
                <span className="pill pill-blue">{selectedWeekLabel}</span>
                <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
                  이 주차 전용 메모입니다. 저장을 누르면 이 주차에 고정되고, 언제든 다시 수정해 저장할 수 있습니다.
                </span>
              </div>
              <div className="grid-2">
                <div className="card card-pad stack-sm">
                  <div className="row-between">
                    <h3 className="card-title">메모 1</h3>
                    <span className="pill pill-blue">문자에 반영</span>
                  </div>
                  <p className="card-sub">
                    {selectedWeekLabel} 학부모 문자에 참고할 학습 태도와 보완 포인트입니다.
                  </p>
                  <textarea
                    id="public-memo-textarea"
                    className="textarea"
                    rows={4}
                    value={publicDraft}
                    onChange={(e) => {
                      publicDraftRef.current = e.target.value;
                      setPublicDraft(e.target.value);
                      if (publicSaved !== 'idle') setPublicSaved('idle');
                    }}
                    placeholder="예: 서술형 풀이 정리가 꼼꼼함. 시간 배분 연습이 필요합니다."
                  />
                  <div className="row-between">
                    <span
                      id="public-memo-status"
                      style={{ fontSize: 12 }}
                      className={publicSaved === 'saved' ? 'saved-flag' : 'dirty-flag'}
                    >
                      {publicSaved === 'saving' && '저장 중…'}
                      {publicSaved === 'saved' && (
                        <>
                          <Check size={13} /> 저장됨
                          {publicSavedAt ? ` · ${formatSavedAt(publicSavedAt)}` : ''}
                        </>
                      )}
                      {publicSaved === 'error' && (
                        <span style={{ color: 'var(--red)' }}>저장 실패</span>
                      )}
                      {publicSaved === 'idle' &&
                        (publicDirty ? '수정됨 · [메모 저장]을 누르면 이 주차에 고정됩니다' : '')}
                    </span>
                    <button
                      id="save-public-memo-btn"
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleSavePublicMemo}
                      disabled={publicSaved === 'saving'}
                    >
                      <Save size={13} /> {publicSaved === 'saving' ? '저장 중…' : '메모 저장'}
                    </button>
                  </div>
                </div>

                <div className="card card-pad stack-sm">
                  <div className="row-between">
                    <h3
                      className="card-title"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    >
                      <Lock size={14} color="var(--text-3)" /> 메모 2
                    </h3>
                    <span className="pill">강사만 보기</span>
                  </div>
                  <p className="card-sub">
                    {selectedWeekLabel} 강사님이 혼자 보는 메모입니다. 학부모 문자에는 들어가지 않습니다.
                  </p>
                  <textarea
                    id="private-memo-textarea"
                    className="textarea"
                    rows={4}
                    value={privateDraft}
                    disabled={privateLoading}
                    onChange={(e) => {
                      setPrivateDraft(e.target.value);
                      if (privateSaved !== 'idle') setPrivateSaved('idle');
                    }}
                    placeholder={privateLoading ? '불러오는 중…' : '예: 점수에 민감한 편이라 보완 포인트 위주로 안내.'}
                  />
                  <div className="row-between">
                    <span
                      id="private-memo-status"
                      style={{ fontSize: 12 }}
                      className={privateSaved === 'saved' ? 'saved-flag' : 'dirty-flag'}
                    >
                      {privateSaved === 'saving' && '저장 중…'}
                      {privateSaved === 'saved' && (
                        <>
                          <Check size={13} /> 저장됨
                          {privateSavedAt ? ` · ${formatSavedAt(privateSavedAt)}` : ''}
                        </>
                      )}
                      {privateSaved === 'error' && (
                        <span style={{ color: 'var(--red)' }}>저장 실패</span>
                      )}
                      {privateSaved === 'idle' &&
                        (privateDirty ? '수정됨 · [메모 저장]을 누르면 이 주차에 고정됩니다' : '')}
                    </span>
                    <button
                      id="save-private-memo-btn"
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleSavePrivateMemo}
                      disabled={privateSaved === 'saving' || privateLoading}
                    >
                      <Save size={13} /> {privateSaved === 'saving' ? '저장 중…' : '메모 저장'}
                    </button>
                  </div>
                </div>
              </div>

              {/* 통합 메모 (전체 주차 모아보기) */}
              <div className="card card-pad stack-sm" id="integrated-memo-card">
                <div className="row-between" style={{ alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h3 className="card-title">통합 메모 (전체 주차 모아보기)</h3>
                    <p className="card-sub" style={{ marginBottom: 0 }}>
                      {activeStudent.name} 학생의 모든 주차별 메모 1·메모 2를 최신 주차순으로 모아 봅니다. 주차를
                      골라 바로 그 주차 메모를 수정할 수 있습니다.
                    </p>
                  </div>
                  <button
                    id="toggle-integrated-memo-btn"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-expanded={integratedOpen}
                    onClick={() => setIntegratedOpen((v) => !v)}
                  >
                    {integratedOpen ? (
                      <>
                        <ChevronUp size={14} /> 접기
                      </>
                    ) : (
                      <>
                        <ChevronDown size={14} /> 통합 메모 보기 ({integratedWeeks.length}주차)
                      </>
                    )}
                  </button>
                </div>

                {integratedOpen && (
                  <div className="stack-sm" id="integrated-memo-panel">
                    {integratedWeeks.length === 0 ? (
                      <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
                        아직 저장된 주차별 메모가 없습니다.
                      </div>
                    ) : (
                      integratedWeeks.map((w) => (
                        <div
                          key={w.weekKey}
                          className={`integrated-memo-row ${w.weekKey === selectedWeekKey ? 'current' : ''}`}
                          data-integrated-week={w.weekKey}
                        >
                          <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 700, fontSize: 13.5 }}>{w.weekLabel}</span>
                              {w.weekKey === selectedWeekKey && (
                                <span className="pill pill-blue">지금 보는 주차</span>
                              )}
                              {w.updatedAt && (
                                <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                                  최근 저장 {formatSavedAt(w.updatedAt)}
                                </span>
                              )}
                            </div>
                            <button
                              id={`goto-week-${w.weekKey}`}
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                onSelectWeek(w.weekKey);
                                requestAnimationFrame(() => {
                                  document.getElementById('weekly-memo-section')?.scrollIntoView({
                                    behavior: 'smooth',
                                    block: 'start',
                                  });
                                });
                              }}
                            >
                              {w.weekKey === selectedWeekKey ? '이 주차 메모 수정' : '이 주차로 이동해 수정'}
                            </button>
                          </div>
                          <div className="integrated-memo-grid">
                            <div>
                              <div className="integrated-memo-label">메모 1 · 문자 반영</div>
                              <div className="integrated-memo-text">
                                {w.memo1.trim() || '기록 없음'}
                              </div>
                            </div>
                            <div>
                              <div className="integrated-memo-label">
                                <Lock size={11} /> 메모 2 · 강사만 보기
                              </div>
                              <div className="integrated-memo-text">
                                {w.memo2.trim() || '기록 없음'}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* 시험지 사진 */}
              <div className="card card-pad">
                <div style={{ marginBottom: 10 }}>
                  <h3 className="card-title">시험지 사진</h3>
                  <p className="card-sub">보관 기한이 지나면 자동으로 지워지고, 필요하면 바로 삭제할 수 있습니다.</p>
                </div>
                {studentSubmissions.flatMap((s) => s.pages).length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-3)' }}>보관 중인 사진이 없습니다.</div>
                ) : (
                  <div>
                    {studentSubmissions.map((sub) => {
                      const ex = exams.find((e) => e.id === sub.examId);
                      return sub.pages.map((p) => (
                        <div key={p.id} className="sheet-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                              {ex?.title || '시험'} · {p.pageNumber}쪽
                            </div>
                            <div className="tabular" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                              {p.widthPx}×{p.heightPx}px · 보관 만료 {formatYmd(p.retentionExpiresAt)}
                            </div>
                          </div>
                          <div className="row" style={{ gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() =>
                                handleViewSheetPage(
                                  p.id,
                                  `${activeStudent.name} · ${ex?.title || '시험'} · ${p.pageNumber}쪽`
                                )
                              }
                            >
                              보기
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDeleteSheetPage(p.id)}
                            >
                              <Trash2 size={13} /> 삭제
                            </button>
                          </div>
                        </div>
                      ));
                    })}
                  </div>
                )}
              </div>

              {/* 과거 시험 · 문자 */}
              <div className="card card-pad">
                <h3 className="card-title" style={{ marginBottom: 10 }}>
                  과거 시험 · 문자
                </h3>
                {studentMessages.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
                    아직 보낸 문자가 없습니다.
                  </div>
                ) : (
                  <div>
                    {studentMessages.map((m) => {
                      const ex = exams.find((e) => e.id === m.examId) || exams.find((e) => e.weekKey === m.weekKey);
                      const sub = studentSubmissions.find((s) => s.id === m.submissionId);
                      return (
                        <div key={m.id} className="list-row" style={{ flexDirection: 'column', gap: 6 }}>
                          <div className="row-between" style={{ width: '100%' }}>
                            <span style={{ fontWeight: 700, fontSize: 13 }}>
                              {ex?.title || '수업 안내 문자'}
                              {sub
                                ? ` · ${sub.score ?? '-'}점`
                                : m.weekKey
                                  ? ` · ${m.weekKey}`
                                  : ''}
                            </span>
                            <span className={`pill ${m.sentConfirmed ? 'pill-green' : ''}`}>
                              {m.sentConfirmed ? '보냄 확인' : '초안'}
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: 13,
                              color: 'var(--text-2)',
                              whiteSpace: 'pre-wrap',
                              lineHeight: 1.6,
                            }}
                          >
                            {m.draftText}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 명단 사진 등록 모달 */}
      {rosterModal && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (rosterModal.stage === 'reading' || rosterModal.stage === 'saving') return;
            setRosterModal(null);
          }}
        >
          <div
            className="modal roster-modal"
            role="dialog"
            aria-modal="true"
            aria-label="명단 사진 등록"
            onClick={(e) => e.stopPropagation()}
          >
            {rosterModal.stage === 'reading' && (
              <>
                <div className="modal-head">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 className="modal-title">명단 사진 등록</h2>
                    <p className="modal-sub">사진에서 이름과 번호를 찾고 있어요.</p>
                  </div>
                </div>
                <div className="roster-state" role="status" aria-live="polite">
                  <span className="roster-state-icon">
                    <Loader2 size={26} className="spin" />
                  </span>
                  <div className="roster-state-title">명단 읽는 중...</div>
                  <p className="roster-state-desc">잠시만 기다려 주세요.</p>
                </div>
              </>
            )}

            {rosterModal.stage === 'error' && (
              <>
                <div className="modal-head">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 className="modal-title">명단 사진 등록</h2>
                    <p className="modal-sub">사진을 다시 확인해 주세요.</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    onClick={() => setRosterModal(null)}
                    aria-label="닫기"
                  >
                    <X size={18} />
                  </button>
                </div>
                <div className="roster-state" role="alert">
                  <span className="roster-state-icon error">
                    <ImagePlus size={26} />
                  </span>
                  <div className="roster-state-title">명단을 읽지 못했어요</div>
                  <p className="roster-state-desc">
                    {rosterModal.message || '사진이 선명한지 확인한 뒤 다시 시도해 주세요.'}
                  </p>
                  <div className="roster-state-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => setRosterModal(null)}>
                      닫기
                    </button>
                    <button id="roster-retry-btn" type="button" className="btn btn-primary" onClick={handleRosterPick}>
                      <Camera size={15} /> 다시 시도
                    </button>
                  </div>
                </div>
              </>
            )}

            {rosterModal.stage === 'done' && (
              <>
                <div className="modal-head">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 className="modal-title">명단 사진 등록</h2>
                    <p className="modal-sub">
                      {rosterModal.registeredClassName
                        ? `${rosterModal.registeredClassName}에 등록했어요.`
                        : '학생 DB에 등록했어요.'}
                    </p>
                  </div>
                </div>
                <div className="roster-state" role="status">
                  <span className="roster-state-icon done">
                    <CheckCircle2 size={28} />
                  </span>
                  <div className="roster-state-title">{rosterModal.registeredCount || 0}명을 등록했습니다</div>
                  <p className="roster-state-desc">학생 DB에 바로 반영됐어요.</p>
                  <div className="roster-state-actions">
                    <button id="roster-done-btn" type="button" className="btn btn-primary" onClick={() => setRosterModal(null)}>
                      확인
                    </button>
                  </div>
                </div>
              </>
            )}

            {(rosterModal.stage === 'preview' || rosterModal.stage === 'saving') && (
              <>
                <div className="modal-head">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 className="modal-title">명단 사진 등록</h2>
                    <p className="modal-sub">이름과 번호를 확인해 주세요.</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    onClick={() => setRosterModal(null)}
                    aria-label="닫기"
                    disabled={rosterModal.stage === 'saving'}
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="roster-toolbar">
                  <label className="roster-class-field" htmlFor="roster-class-select">
                    <span className="roster-class-label">등록할 반</span>
                    <select
                      id="roster-class-select"
                      className="select"
                      value={rosterModal.targetClassId}
                      onChange={(e) => changeRosterClass(e.target.value)}
                      disabled={rosterModal.stage === 'saving'}
                    >
                      {classList.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    id="roster-register-btn"
                    type="button"
                    className="btn btn-primary roster-register-btn"
                    onClick={handleRosterRegister}
                    disabled={rosterModal.stage === 'saving' || rosterCheckedCount === 0}
                  >
                    {rosterModal.stage === 'saving' ? '등록 중…' : `${rosterCheckedCount}명 바로 등록`}
                  </button>
                </div>

                {rosterModal.message && (
                  <div className="roster-inline-msg" role="alert">
                    {rosterModal.message}
                  </div>
                )}

                <div className="modal-body roster-body">
                  {rosterModal.rows.length === 0 ? (
                    <div className="roster-empty">남은 학생이 없어요. 다른 사진으로 다시 읽어 주세요.</div>
                  ) : (
                    <div className="roster-list">
                      {rosterModal.rows.map((row) => {
                        const flags = rosterDupFlags[row.key] || { existing: false, inList: false };
                        const isDup = flags.existing || flags.inList;
                        return (
                          <div
                            key={row.key}
                            className={`roster-row${row.checked ? ' checked' : ''}${isDup ? ' dup' : ''}`}
                            data-roster-row="true"
                          >
                            <label className="roster-check">
                              <input
                                type="checkbox"
                                className="roster-check-input"
                                checked={row.checked}
                                disabled={rosterModal.stage === 'saving'}
                                onChange={(e) => updateRosterRow(row.key, { checked: e.target.checked }, false)}
                                aria-label={`${row.name || '이름 없는 학생'} 선택`}
                              />
                              <span className="roster-check-box" aria-hidden="true">
                                <Check size={14} />
                              </span>
                            </label>
                            <div className="roster-main">
                              <div className="roster-fields">
                                <input
                                  className="input roster-name-input"
                                  value={row.name}
                                  placeholder="이름"
                                  aria-label="이름"
                                  disabled={rosterModal.stage === 'saving'}
                                  onChange={(e) => updateRosterRow(row.key, { name: e.target.value }, true)}
                                />
                                <input
                                  className="input roster-phone-input tabular"
                                  value={row.parentPhone}
                                  placeholder="전화번호"
                                  aria-label="전화번호"
                                  inputMode="tel"
                                  disabled={rosterModal.stage === 'saving'}
                                  onChange={(e) => updateRosterRow(row.key, { parentPhone: e.target.value }, true)}
                                />
                              </div>
                              {isDup && (
                                <div className="roster-badges">
                                  <span className="pill pill-amber roster-dup-pill">
                                    {flags.existing ? '이미 등록됨' : '명단에 중복'}
                                  </span>
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon roster-remove-btn"
                              onClick={() => removeRosterRow(row.key)}
                              aria-label={`${row.name || '학생'} 삭제`}
                              disabled={rosterModal.stage === 'saving'}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="modal-foot">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setRosterModal(null)}
                    disabled={rosterModal.stage === 'saving'}
                  >
                    취소
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 명단 일괄 등록 모달 */}
      {showBulkModal && (
        <div className="modal-backdrop" onClick={() => setShowBulkModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div style={{ minWidth: 0, flex: 1 }}>
                <h2 className="modal-title">명단 일괄 등록</h2>
                <p className="modal-sub">
                  카톡·엑셀에서 복사한 줄을 그대로 붙여넣으세요. 이름, 학부모 연락처, 메모 1을 자동으로 나눕니다.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setShowBulkModal(false)}
                aria-label="닫기"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <textarea
                id="bulk-paste-textarea"
                className="textarea"
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'예시:\n김민준 010-1111-2222 서술형 꼼꼼함\n이서아\t010-3333-4444\t계산 실수 주의'}
              />

              {parsedBulkRows.length > 0 && (
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                    미리보기 {parsedBulkRows.length}명
                  </div>
                  <div
                    className="table-wrap"
                    style={{ maxHeight: 190, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 2 }}
                  >
                    <table className="table">
                      <thead>
                        <tr>
                          <th>이름</th>
                          <th>학부모 연락처</th>
                          <th>메모 1</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedBulkRows.map((r, i) => (
                          <tr key={i}>
                            <td style={{ fontWeight: 600 }}>{r.name}</td>
                            <td className="tabular">{r.parentPhone || '-'}</td>
                            <td>{r.publicMemo || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-secondary" onClick={() => setShowBulkModal(false)}>
                취소
              </button>
              <button
                id="bulk-paste-submit-btn"
                type="button"
                className="btn btn-primary"
                onClick={handleBulkInsert}
                disabled={bulkSaving || parsedBulkRows.length === 0}
              >
                {bulkSaving ? '등록 중…' : `${parsedBulkRows.length}명 등록`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 시험지 사진 보기 */}
      {viewerImageUrl && (
        <div className="modal-backdrop" onClick={() => setViewerImageUrl(null)}>
          <div className="modal" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 className="modal-title" style={{ minWidth: 0, flex: 1 }}>
                {viewerCaption}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setViewerImageUrl(null)}
                aria-label="닫기"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ textAlign: 'center', background: 'var(--surface-3)' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={viewerImageUrl}
                alt="시험지 사진"
                style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 2 }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
