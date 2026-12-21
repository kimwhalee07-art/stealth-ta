import type { Metadata } from 'next';
import { ResetPasswordForm } from '@/components/ResetPasswordForm';

export const metadata: Metadata = {
  title: '비밀번호 다시 설정하기 | 강의 운영 워크스페이스',
};

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}
