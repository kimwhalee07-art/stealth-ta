import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { getWorkspaceSnapshot } from '@/lib/store';

export async function GET() {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const snapshot = await getWorkspaceSnapshot(session.teacherId, session.email);
  return NextResponse.json({
    session: {
      teacherId: session.teacherId,
      email: session.email,
      isDemo: session.isDemo,
      inviteVerified: session.inviteVerified,
    },
    ...snapshot,
  });
}
