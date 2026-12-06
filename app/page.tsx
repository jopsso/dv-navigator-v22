"use client";

import { useEffect, useState } from "react";
import { ReadinessDashboard, type DashboardUser } from "@/components/dv/readiness-dashboard";
import {
  SplashOnboarding,
  type OnboardingProfile,
} from "@/components/dv/splash-onboarding";

export default function HomePage() {
  const [profile, setProfile] = useState<OnboardingProfile | null>(null);
  const [telegramUser, setTelegramUser] = useState<DashboardUser | undefined>();

  // Telegram identity is read only for display. Authentication must still be
  // validated server-side from Telegram initData in the real application.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const user = window.Telegram?.WebApp?.initDataUnsafe?.user;
    if (user) {
      setTelegramUser({
        firstName: user.first_name,
        photoUrl: user.photo_url,
        username: user.username,
      });
    }
  }, []);

  if (!profile) {
    return (
      <SplashOnboarding
        onComplete={(completedProfile) => setProfile(completedProfile)}
      />
    );
  }

  return (
    <ReadinessDashboard
      user={telegramUser}
      profile={profile}
      onRestart={() => setProfile(null)}
    />
  );
}
