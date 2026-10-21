"use client";

import { useState } from "react";
import Onboarding, { type ConnectedUser } from "@/components/Onboarding";
import Dashboard from "@/components/Dashboard";

export default function Home() {
  const [session, setSession] = useState<{ music: any; user: ConnectedUser } | null>(null);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    try {
      await session?.music?.unauthorize();
    } catch {}
    window.location.href = "/";
  }

  return session ? (
    <Dashboard music={session.music} user={session.user} onSignOut={signOut} />
  ) : (
    <Onboarding onReady={(music, user) => setSession({ music, user })} onSignOut={signOut} />
  );
}
