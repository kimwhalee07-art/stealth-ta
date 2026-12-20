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
      <div className="modal" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
            <Shield size={16} color="var(--blue)" style={{ flexShrink: 0 }} />
            <h2 className="modal-title">이용 약관 및 자료 처리 원칙</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div
            style={{
              padding: 12,
              background: 'var(--surface-3)',
              borderRadius: 8,
              border: '1px solid var(--border)',
              fontWeight: 600,
              fontSize: 13,
              color: 'var(--text)',
            }}
          >
            업로드한 자료의 적법한 이용 권한은 강사 본인에게 있습니다.
          </div>
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              fontSize: 13,
              color: 'var(--text-2)',
              lineHeight: 1.65,
            }}
          >
            <li>
              <strong>저작권 및 이용 권한:</strong> 시험지·답지 파일에 대한 적법한 이용 권한은 강사 본인에게
              있으며, 시중 교재의 원문 문장이나 이미지는 저장하지 않습니다.
            </li>
            <li>
              <strong>시험지·답지 파일:</strong> 업로드한 파일은 문항 번호·단원·난이도·정답·핵심 풀이 요약을
              정리한 뒤 바로 삭제합니다.
            </li>
            <li>
              <strong>학생 시험지 사진:</strong> 학생 시험지 사진은 강사별로 분리해 보관하며, 1년 뒤 자동으로
              삭제됩니다. 강사가 필요할 때 언제든지 바로 삭제할 수 있습니다.
            </li>
            <li>
              <strong>학생 정보 보호:</strong> 외부 AI로 내용을 보낼 때는 학생 이름과 전화번호를 가려서 보내고,
              강사 비공개 메모(메모 2)는 학부모 문자에 사용하지 않습니다.
            </li>
            <li>
              <strong>AI 보조 사용:</strong> 판독이 어려운 답안은 임의로 추정하지 않고 &lsquo;판독 보류&rsquo;로
              표시합니다. 문자의 발송 여부와 최종 내용 확인은 강사 본인이 합니다.
            </li>
          </ul>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            확인
          </button>
        </div>
      </div>
    </div>
  );
}
