"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Onboarding, { type ConnectedUser } from "@/components/Onboarding";
import Dashboard from "@/components/Dashboard";
import PhoneSync from "@/components/PhoneSync";

const GUEST: ConnectedUser = { id: "guest", name: "Guest", image: null };

export default function Home() {
  const [user, setUser] = useState<ConnectedUser | null>(null);
  // Guest mode: no Spotify sign-in, songs go straight to the iPhone.
  const [guest, setGuest] = useState(false);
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
  const startGuest = useCallback(async () => {
    const res = await fetch("/api/guest", { method: "POST" }).catch(() => null);
    if (res?.ok) setGuest(true);
    return !!res?.ok;
  }, []);
  const onGuest = useCallback(() => setGuest(true), []);

  return (
    <>
      {user || guest ? (
        <Dashboard user={user ?? GUEST} guest={!user} onSignOut={signOut} onPhoneSync={openPhoneSync} />
      ) : (
        <Onboarding onReady={setUser} onGuest={onGuest} startGuest={startGuest} onSignOut={signOut} />
      )}
      {phoneSync && <PhoneSync query={query.current} guest={!user && guest} onClose={() => setPhoneSync(false)} />}
    </>
  );
}
