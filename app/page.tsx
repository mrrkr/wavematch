"use client";

import { useEffect, useRef, useState } from "react";
import Onboarding, { type ConnectedUser } from "@/components/Onboarding";
import Dashboard from "@/components/Dashboard";
import PhoneSync from "@/components/PhoneSync";

export default function Home() {
  const [session, setSession] = useState<{ music: any; user: ConnectedUser } | null>(null);
  const [phoneSync, setPhoneSync] = useState(false);
  // Read during the first render: Onboarding's effect clears ?error= before ours would run.
  const query = useRef(typeof window === "undefined" ? "" : window.location.search);

  // Back from the iPhone sync Spotify approval.
  useEffect(() => {
    const q = new URLSearchParams(query.current);
    if (q.get("phone") === "ready" || q.get("error") === "phone_secret") setPhoneSync(true);
  }, []);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    try {
      await session?.music?.unauthorize();
    } catch {}
    window.location.href = "/";
  }

  return (
    <>
      {session ? (
        <Dashboard music={session.music} user={session.user} onSignOut={signOut} onPhoneSync={() => setPhoneSync(true)} />
      ) : (
        <Onboarding onReady={(music, user) => setSession({ music, user })} onSignOut={signOut} />
      )}
      {phoneSync && <PhoneSync query={query.current} onClose={() => setPhoneSync(false)} />}
    </>
  );
}
