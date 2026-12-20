'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  ClipboardPaste,
  Eye,
  Lock,
  Save,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { parseBulkStudentLines } from '@/lib/client-utils';
import {
  ClassRoom,
  Exam,
  ExamSubmission,
  ParentMessage,
  Student,
  WeeklyScoreRecord,
} from '@/lib/types';

interface TabStudentsProps {
  activeClass: ClassRoom | null;
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  messages: ParentMessage[];
  scoreHistory: WeeklyScoreRecord[];
  initialStudentId?: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function TabStudents({
  activeClass,
  students,
  exams,
  submissions,
  messages,
  scoreHistory,
  initialStudentId,
  onRefresh,
  onToast,
}: TabStudentsProps) {
  const [selectedStudentId, setSelectedStudentId] = useState<string>(initialStudentId || students[0]?.id || '');

  // Bulk paste modal
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);

  // Memo 1 (public) & Memo 2 (physically separated private API)
  const [publicMemoDraft, setPublicMemoDraft] = useState('');
  const [savingPublicMemo, setSavingPublicMemo] = useState(false);

  const [privateMemoDraft, setPrivateMemoDraft] = useState('');
  const [loadingPrivateMemo, setLoadingPrivateMemo] = useState(false);
  const [savingPrivateMemo, setSavingPrivateMemo] = useState(false);

  // 60s Signed URL viewer
  const [viewerImageUrl, setViewerImageUrl] = useState<string | null>(null);
  const [viewerCaption, setViewerCaption] = useState('');

  const activeStudent = students.find((s) => s.id === selectedStudentId) || students[0] || null;

  useEffect(() => {
    if (initialStudentId && students.some((s) => s.id === initialStudentId)) {
      setSelectedStudentId(initialStudentId);
    }
  }, [initialStudentId, students]);

  useEffect(() => {
    if (!activeStudent) return;
    setPublicMemoDraft(activeStudent.publicMemo || '');

    // 메모2는 일반 학생 API에 포함되지 않으므로 전용 물리 분리 엔드포인트에서 별도 조회
    let cancelled = false;
    setLoadingPrivateMemo(true);
    fetch(`/api/students/${activeStudent.id}/private-memo`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setPrivateMemoDraft(data.privateMemo || '');
      })
      .catch(() => {
        if (!cancelled) setPrivateMemoDraft('');
      })
      .finally(() => {
        if (!cancelled) setLoadingPrivateMemo(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeStudent?.id, activeStudent?.publicMemo]);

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

  async function handleBulkInsert() {
    if (!activeClass || parsedBulkRows.length === 0) return;
    setBulkSaving(true);
    try {
      const res = await fetch('/api/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classId: activeClass.id,
          rows: parsedBulkRows,
        }),
      });
      if (!res.ok) {
        onToast('명단 일괄 등록에 실패했습니다.');
        return;
      }
      setBulkText('');
      setShowBulkModal(false);
      await onRefresh();
      onToast(`${parsedBulkRows.length}명 학생이 DB에 일괄 등록되었습니다.`);
    } finally {
      setBulkSaving(false);
    }
  }

  async function handleSavePublicMemo() {
    if (!activeStudent) return;
    setSavingPublicMemo(true);
    try {
      const res = await fetch('/api/students', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: activeStudent.id,
          publicMemo: publicMemoDraft,
        }),
      });
      if (res.ok) {
        await onRefresh();
        onToast('메모1(공개·문자 반영용)이 저장되었습니다.');
      }
    } finally {
      setSavingPublicMemo(false);
    }
  }

  async function handleSavePrivateMemo() {
    if (!activeStudent) return;
    setSavingPrivateMemo(true);
    try {
      const res = await fetch(`/api/students/${activeStudent.id}/private-memo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ privateMemo: privateMemoDraft }),
      });
      if (res.ok) {
        onToast('메모2(강사 비공개)가 분리 저장소에 저장되었습니다.');
      }
    } finally {
      setSavingPrivateMemo(false);
    }
  }

  async function handleViewSheetPage(pageId: string, label: string) {
    const res = await fetch(`/api/storage/signed-url?pageId=${encodeURIComponent(pageId)}`);
    const data = await res.json();
    if (!res.ok || !data.url) {
      onToast('시험지 이미지를 불러오지 못했습니다.');
      return;
    }
    setViewerCaption(`${label} (60초 Signed URL 발급됨)`);
    setViewerImageUrl(data.url);
  }

  async function handleDeleteSheetPage(pageId: string) {
    const res = await fetch(`/api/storage/signed-url?pageId=${encodeURIComponent(pageId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await onRefresh();
      onToast('보관 시험지 사진이 즉시 삭제되었습니다.');
    }
  }

  if (!activeClass) {
    return (
      <div className="card card-pad" style={{ textAlign: 'center', padding: 36 }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>먼저 홈 탭에서 반을 생성해 주세요.</div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{activeClass.name} 학생 DB</h1>
          <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
            등록 학생 <strong className="tabular">{students.length}명</strong> · 메모2(강사 비공개)는 일반 API와 물리 분리됩니다.
          </p>
        </div>
        <button id="bulk-paste-open-btn" type="button" className="btn btn-primary" onClick={() => setShowBulkModal(true)}>
          <ClipboardPaste size={15} /> + 명단 복붙 일괄 등록
        </button>
      </div>

      {students.length === 0 ? (
        <div className="card card-pad" style={{ textAlign: 'center', padding: 36 }}>
          <UserPlus size={24} color="var(--text-muted)" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 700, marginBottom: 6 }}>등록된 학생이 없습니다</div>
          <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-muted)' }}>
            카톡이나 엑셀 명단을 복사해서 한 번에 붙여넣기 등록해 보세요.
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowBulkModal(true)}>
            + 명단 복붙 일괄 등록
          </button>
        </div>
      ) : (
        <div className="split-layout">
          {/* 좌측: 학생 목록 */}
          <div id="student-list-card" className="card" style={{ overflow: 'hidden' }}>
            <div className="card-header" style={{ padding: '12px 14px' }}>
              <span style={{ fontWeight: 700, fontSize: 13.5 }}>학생 목록 ({students.length})</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {students.map((st) => {
                const isSelected = st.id === activeStudent?.id;
                const latestSub = submissions.find((s) => s.studentId === st.id);
                return (
                  <button
                    key={st.id}
                    type="button"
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
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      minHeight: 48,
                      padding: '11px 14px',
                      border: 'none',
                      borderBottom: '1px solid var(--border-subtle)',
                      background: isSelected ? 'var(--navy-soft)' : 'var(--bg-surface)',
                      textAlign: 'left',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13.5, color: isSelected ? 'var(--navy)' : 'var(--text-primary)' }}>
                        {st.name}
                      </div>
                      <div className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {st.parentPhone || '연락처 미등록'}
                      </div>
                    </div>
                    <span className="badge tabular">
                      {latestSub?.score !== null && latestSub?.score !== undefined ? `${latestSub.score}점` : '-'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 우측: 학생 상세 */}
          {activeStudent && (
            <div id="student-detail-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14, scrollMarginTop: 100 }}>
              {/* 주차별 성적 추이 */}
              <div className="card card-pad">
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                    <h2 className="card-title">{activeStudent.name} · 주차별 성적 추이</h2>
                    <p className="card-subtitle">학생 점수(딥 네이비) vs 반 평균(슬레이트 점선)</p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="tabular badge">{activeStudent.parentPhone || '연락처 미등록'}</span>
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
                </div>

                {studentHistory.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '16px 0' }}>
                    누적된 주차별 성적 기록이 아직 없습니다.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <svg viewBox="0 0 560 150" style={{ width: '100%', height: 150, background: 'var(--bg-subtle)', borderRadius: 4, border: '1px solid var(--border-subtle)' }}>
                      {[25, 50, 75, 100].map((v) => {
                        const y = 130 - v * 1.1;
                        return (
                          <g key={v}>
                            <line x1="36" y1={y} x2="540" y2={y} stroke="#e2e8f0" strokeWidth="1" />
                            <text x="8" y={y + 4} fontSize="10" fill="#64748b">{v}</text>
                          </g>
                        );
                      })}
                      {/* 반 평균 점선 */}
                      <polyline
                        fill="none"
                        stroke="#94a3b8"
                        strokeWidth="2"
                        strokeDasharray="4 4"
                        points={studentHistory
                          .map((h, i) => {
                            const x = 60 + (i * 450) / Math.max(studentHistory.length - 1, 1);
                            const y = 130 - h.classAverage * 1.1;
                            return `${x},${y}`;
                          })
                          .join(' ')}
                      />
                      {/* 학생 성적 실선 */}
                      <polyline
                        fill="none"
                        stroke="#1b365d"
                        strokeWidth="2.5"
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
                            <circle cx={x} cy={y} r="4" fill="#1b365d" />
                            <text x={x} y={y - 8} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">
                              {h.score}
                            </text>
                            <text x={x} y="144" textAnchor="middle" fontSize="10" fill="#475569">
                              {h.weekLabel.replace(/^\d+년\s*/, '')}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}
              </div>

              {/* 메모1(공개·문자 반영용) & 메모2(강사 비공개 — 물리 분리) */}
              <div className="grid-2">
                <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5 }}>메모 1 (공개 · 문자 반영용)</span>
                    <span className="badge badge-navy">문자 생성 참고</span>
                  </div>
                  <textarea
                    id="public-memo-textarea"
                    className="textarea-control"
                    rows={4}
                    value={publicMemoDraft}
                    onChange={(e) => setPublicMemoDraft(e.target.value)}
                    placeholder="학부모 문자에 긍정적으로 반영할 학습 태도·보완 포인트를 적어두세요."
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      id="save-public-memo-btn"
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleSavePublicMemo}
                      disabled={savingPublicMemo}
                    >
                      <Save size={13} /> {savingPublicMemo ? '저장 중...' : '메모1 저장'}
                    </button>
                  </div>
                </div>

                <div className="private-memo-box" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Lock size={14} color="var(--danger)" /> 메모 2 (강사 비공개)
                    </span>
                    <span className="badge badge-danger">물리 분리 · 문자 미포함</span>
                  </div>
                  <textarea
                    id="private-memo-textarea"
                    className="textarea-control"
                    rows={4}
                    value={loadingPrivateMemo ? '불러오는 중...' : privateMemoDraft}
                    disabled={loadingPrivateMemo}
                    onChange={(e) => setPrivateMemoDraft(e.target.value)}
                    placeholder="강사님만 보는 민감 메모(성향, 상담 이슈 등). 일반 API와 물리 분리되며 AI 문자 프롬프트에 절대 포함되지 않습니다."
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      id="save-private-memo-btn"
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleSavePrivateMemo}
                      disabled={savingPrivateMemo || loadingPrivateMemo}
                    >
                      <Save size={13} /> {savingPrivateMemo ? '저장 중...' : '비공개 메모 저장'}
                    </button>
                  </div>
                </div>
              </div>

              {/* 보관 시험지 사진 열람 (60초 Signed URL + 1년 보관 + 즉시 삭제) */}
              <div className="card card-pad">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 6 }}>
                  <div>
                    <h3 className="card-title">보관 시험지 사진 (60초 Signed URL 열람)</h3>
                    <p className="card-subtitle">기본 보유기한 1년 후 자동 파기 · 필요 시 즉시 삭제 가능</p>
                  </div>
                </div>
                {studentSubmissions.flatMap((s) => s.pages).length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>보관된 시험지 사진이 없습니다.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {studentSubmissions.map((sub) => {
                      const ex = exams.find((e) => e.id === sub.examId);
                      return sub.pages.map((p) => (
                        <div
                          key={p.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            padding: '9px 12px',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 4,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>
                              {ex?.title || '시험'} — {p.pageNumber}페이지
                            </div>
                            <div className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                              {p.widthPx}×{p.heightPx}px · 보관 만료일: {p.retentionExpiresAt.slice(0, 10)} (1년)
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleViewSheetPage(p.id, `${activeStudent.name} ${ex?.title || ''} (${p.pageNumber}p)`)}
                            >
                              <Eye size={13} /> 열람
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDeleteSheetPage(p.id)}
                            >
                              <Trash2 size={13} /> 즉시 삭제
                            </button>
                          </div>
                        </div>
                      ));
                    })}
                  </div>
                )}
              </div>

              {/* 과거 시험·문자 타임라인 */}
              <div className="card card-pad">
                <h3 className="card-title" style={{ marginBottom: 10 }}>과거 시험 · 문자 타임라인</h3>
                {studentMessages.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>발송·작성된 문자 기록이 없습니다.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {studentMessages.map((m) => {
                      const ex = exams.find((e) => e.id === m.examId);
                      const sub = studentSubmissions.find((s) => s.id === m.submissionId);
                      return (
                        <div
                          key={m.id}
                          style={{
                            padding: 12,
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 4,
                            background: 'var(--bg-subtle)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                            <span style={{ fontWeight: 700, fontSize: 13 }}>
                              [{ex?.weekLabel || '주차'}] {ex?.title || '시험'} · {sub?.score ?? '-'}점
                            </span>
                            <span className={`badge ${m.sentConfirmed ? 'badge-success' : ''}`}>
                              {m.sentConfirmed ? '보냄 확인 완료' : '초안 저장됨(미발송)'}
                            </span>
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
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

      {/* 명단 복붙 일괄 등록 모달 */}
      {showBulkModal && (
        <div className="modal-backdrop" onClick={() => setShowBulkModal(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-row">
              <div style={{ minWidth: 0, flex: 1 }}>
                <h2 className="card-title">명단 복붙 일괄 등록 ({activeClass.name})</h2>
                <p className="card-subtitle">카톡·엑셀에서 복사한 줄을 그대로 붙여넣으세요 (이름, 전화번호, 메모1 자동 인식)</p>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShowBulkModal(false)} aria-label="닫기">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body-scroll card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <textarea
                id="bulk-paste-textarea"
                className="textarea-control"
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'예시:\n김민준 010-1111-2222 서술형 꼼꼼함\n이서아\t010-3333-4444\t계산 실수 주의'}
              />

              {parsedBulkRows.length > 0 && (
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                    인식 미리보기 ({parsedBulkRows.length}명)
                  </div>
                  <div className="table-wrap" style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 4 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>이름</th>
                          <th>학부모 연락처</th>
                          <th>메모1(공개)</th>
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
            <div className="modal-sticky-footer">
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
                {bulkSaving ? '등록 중...' : `${parsedBulkRows.length}명 일괄 등록`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 60초 Signed URL 시험지 사진 열람 모달 */}
      {viewerImageUrl && (
        <div className="modal-backdrop" onClick={() => setViewerImageUrl(null)}>
          <div className="modal-panel" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-row">
              <h3 className="card-title" style={{ minWidth: 0, flex: 1 }}>{viewerCaption}</h3>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setViewerImageUrl(null)} aria-label="닫기">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body-scroll card-pad" style={{ textAlign: 'center', background: 'var(--bg-subtle)' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={viewerImageUrl}
                alt="보관 시험지 사본"
                style={{ maxWidth: '100%', maxHeight: '70vh', border: '1px solid var(--border-strong)', borderRadius: 4 }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
