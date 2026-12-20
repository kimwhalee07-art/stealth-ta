'use client';

import React, { useEffect } from 'react';
import { Shield, X } from 'lucide-react';

interface TermsModalProps {
  onClose: () => void;
}

export function TermsModal({ onClose }: TermsModalProps) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
            <Shield size={16} color="var(--navy)" style={{ flexShrink: 0 }} />
            <h2 className="card-title">이용 안내 및 자료·개인정보 처리 원칙</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body-scroll card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13, color: 'var(--text-secondary)' }}>
          <div style={{ padding: 12, background: 'var(--bg-subtle)', borderRadius: 4, border: '1px solid var(--border-subtle)', fontWeight: 600, color: 'var(--text-primary)' }}>
            업로드 자료의 적법 이용 권한은 강사에게 있음 · 원본 PDF 즉시 파기 · 시험지 사진 1년 보관 후 자동 파기 · AI 학습 보조용
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <li>
              <strong>저작권 및 적법 이용 권한:</strong> 시험지·답지 파일 업로드에 대한 적법한 이용 권한은 강사 본인에게 있으며, 시중 교재 원문 텍스트나 이미지는 DB에 보관하지 않습니다.
            </li>
            <li>
              <strong>원본 PDF 즉시 파기:</strong> 업로드된 시험지·답지 PDF는 서버에서 문항 메타데이터(문항번호·단원명·난이도·정답·AI 재작성 핵심 풀이/함정 요약)만 1회 추출한 직후 메모리에서 즉시 파기합니다.
            </li>
            <li>
              <strong>시험지 사진 1년 보관 후 자동 파기:</strong> 학생 시험지 사진은 강사별 격리 Private Storage에 저장되며 60초 Signed URL로만 열람됩니다. 기본 보관 기한은 1년이며, 강사가 언제든 [즉시 삭제]할 수 있습니다.
            </li>
            <li>
              <strong>개인정보 익명 치환 및 비공개 메모 분리:</strong> 외부 AI API 호출 전 학생 실명·전화번호는 익명 토큰으로 치환 후 복원되며, 강사 비공개 메모(메모2)는 물리 분리 저장되어 문자 생성 프롬프트에 절대 포함되지 않습니다.
            </li>
            <li>
              <strong>AI 학습 보조용:</strong> 판독이 불확실한 답안은 추측하지 않고 &apos;판독 보류&apos;로 표시하며, 최종 발송 판단과 확인은 강사가 직접 수행합니다.
            </li>
          </ul>
        </div>
        <div className="modal-sticky-footer">
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            확인
          </button>
        </div>
      </div>
    </div>
  );
}
