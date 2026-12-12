'use client';

import { ProfileView } from '@/components/ProfileView';
import { useAuth } from '@/components/providers';

export default function OwnProfilePage() {
  const { user, loading } = useAuth();

  if (loading || !user) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-center text-xs text-[var(--text-muted)]">
        Loading your profile...
      </div>
    );
  }

  return <ProfileView targetUsername={user.username} />;
}
