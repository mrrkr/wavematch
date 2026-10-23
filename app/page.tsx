"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Onboarding, { type ConnectedUser } from "@/components/Onboarding";
import Dashboard from "@/components/Dashboard";
import PhoneSync from "@/components/PhoneSync";

export default function Home() {
  const [user, setUser] = useState<ConnectedUser | null>(null);
  const [phoneSync, setPhoneSync] = useState(false);
  // Read during the first render: Onboarding's effect clears ?error= before ours would run.
  const query = useRef(typeof window === "undefined" ? "" : window.location.search);

  // Back from the iPhone sync Spotify approval.
  useEffect(() => {
    const q = new URLSearchParams(query.current);
    if (q.get("phone") === "ready" || q.get("error") === "phone_secret") setPhoneSync(true);
  }, []);

  const signOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    window.location.href = "/";
  }, []);
  const openPhoneSync = useCallback(() => setPhoneSync(true), []);

  return (
    <>
      {user ? <Dashboard user={user} onSignOut={signOut} onPhoneSync={openPhoneSync} /> : <Onboarding onReady={setUser} onSignOut={signOut} />}
      {phoneSync && <PhoneSync query={query.current} onClose={() => setPhoneSync(false)} />}
    </>
  );
}
