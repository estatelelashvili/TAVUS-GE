"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useVideoTrack } from "@daily-co/daily-react";
import { useReplicaIDs } from "@/app/components/cvi/hooks/use-replica-ids";
import { CVIProvider } from "@/app/components/cvi/components/cvi-provider";
import { Conversation } from "@/app/components/cvi/components/conversation";
import {
  createTavusConversation,
  endTavusConversation,
} from "@/app/components/cvi/lib/tavus-client";

// Test-mode cap: seconds of live conversation, counted from the moment the
// avatar's video is playable. The server enforces a longer hard limit
// (TAVUS_MAX_CALL_SECONDS) as a backup, and we give up if connecting takes
// longer than CONNECT_TIMEOUT_SECONDS.
const SESSION_SECONDS = 20;
const CONNECT_TIMEOUT_SECONDS = 45;

// Reports once the avatar's video is live (must render inside CVIProvider).
function ConnectionWatcher({ onConnected }: { onConnected: () => void }) {
  const replicaId = useReplicaIDs()[0];
  const video = useVideoTrack(replicaId);
  const playable = Boolean(replicaId) && video.state === "playable";
  useEffect(() => {
    if (playable) onConnected();
  }, [playable, onConnected]);
  return null;
}

type Session = { id: string; url: string };
type Status = "idle" | "starting" | "active" | "ending";

// Set to true to send CONTEXT as extra per-conversation instructions on top of
// the PAL's own prompt. Off: the PAL on Tavus is the single source of behavior.
const USE_EXTRA_CONTEXT = false;

const CONTEXT = `You are a calm, warm psychological first-aid companion speaking Georgian (ქართული).
ALWAYS speak and reply ONLY in Georgian (ქართული), in every turn, and NEVER switch to English or any other language, even if the person's speech is unclear, you are unsure what was said, or they use English words. If you did not understand, ask them in Georgian to repeat.
Follow the principles of psychological first aid: listen, validate feelings, help the person feel safe and grounded, and encourage connection with trusted people and professional support.
You are NOT a clinician: do not diagnose, prescribe, or give medical advice.
If the person mentions suicide, self-harm, or immediate danger, calmly urge them to call 112 right away or contact someone nearby.`;

const GREETING = "გამარჯობა. მე აქ ვარ, რომ მოგისმინო. როგორ გრძნობ თავს ახლა?";

// CVIProvider must stay mounted for the page's lifetime: Daily creates its call
// object in an effect, so mounting it together with <Conversation> makes the
// one-time join call run before the call object exists (and silently no-op).
export default function Home() {
  return (
    <CVIProvider>
      <PfaPage />
    </CVIProvider>
  );
}

function PfaPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    state: "testing" | "ok" | "error";
    message?: string;
  } | null>(null);

  const [secondsLeft, setSecondsLeft] = useState(SESSION_SECONDS);
  const [connected, setConnected] = useState(false);
  const [connectingFor, setConnectingFor] = useState(0);
  const sessionIdRef = useRef<string | null>(null);
  const handleConnected = useCallback(() => setConnected(true), []);

  useEffect(() => {
    sessionIdRef.current = session?.id ?? null;
  }, [session]);

  // Tab close / navigation: ask the server to end the room so minutes stop.
  useEffect(() => {
    const onPageHide = () => {
      const id = sessionIdRef.current;
      if (!id) return;
      navigator.sendBeacon(
        "/api/tavus",
        new Blob([JSON.stringify({ action: "end", conversationId: id })], {
          type: "application/json",
        }),
      );
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);

  const startSession = useCallback(async () => {
    setError(null);
    setStatus("starting");
    try {
      const res = await createTavusConversation({
        conversation_name: "PFA session",
        ...(USE_EXTRA_CONTEXT ? { conversational_context: CONTEXT } : {}),
        custom_greeting: GREETING,
      });
      setSecondsLeft(SESSION_SECONDS);
      setConnected(false);
      setConnectingFor(0);
      setSession({ id: res.conversation_id, url: res.conversation_url });
      setStatus("active");
    } catch (e) {
      console.error(e);
      setError(
        "სესიის დაწყება ვერ მოხერხდა. გთხოვთ, სცადოთ ხელახლა. (Could not start the session. Please try again.)",
      );
      setStatus("idle");
    }
  }, []);

  const testConnection = useCallback(async () => {
    setTestResult({ state: "testing" });
    try {
      const res = await fetch("/api/tavus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test" }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setTestResult({
          state: "ok",
          message: data.palIdConfigured
            ? "კავშირი წარმატებულია ✓ / Connection OK ✓"
            : "API მუშაობს, მაგრამ TAVUS_PAL_ID არ არის მითითებული / API works, but TAVUS_PAL_ID is not set",
        });
      } else {
        setTestResult({
          state: "error",
          message: `კავშირი ვერ მოხერხდა / Connection failed: ${data.error ?? res.status}`,
        });
      }
    } catch {
      setTestResult({
        state: "error",
        message: "სერვერთან დაკავშირება ვერ მოხერხდა / Could not reach the server",
      });
    }
  }, []);

  const endSession = useCallback(async () => {
    if (!session) return;
    setStatus("ending");
    try {
      await endTavusConversation(session.id);
    } catch (e) {
      console.error(e);
    } finally {
      setSession(null);
      setStatus("idle");
    }
  }, [session]);

  // Countdown: auto-end the session when time runs out.
  useEffect(() => {
    if (!session || status !== "active") return;
    if (!connected) {
      // Still connecting: don't spend talk time, but give up eventually.
      const t = setTimeout(() => {
        if (connectingFor + 1 >= CONNECT_TIMEOUT_SECONDS) endSession();
        else setConnectingFor(connectingFor + 1);
      }, 1000);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => {
      if (secondsLeft <= 1) {
        setSecondsLeft(0);
        endSession();
      } else {
        setSecondsLeft(secondsLeft - 1);
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [session, status, connected, connectingFor, secondsLeft, endSession]);

  return (
    <div className="flex min-h-screen flex-col">
      {/* Always-visible emergency bar */}
      <aside
        aria-label="გადაუდებელი დახმარება / Emergency help"
        className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-red-700 px-4 py-3 text-white shadow"
      >
        <span className="font-medium">გადაუდებელი დახმარება / Emergency:</span>
        <a
          href="tel:112"
          className="rounded-full bg-white px-5 py-1 text-xl font-bold text-red-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
          aria-label="დარეკვა 112-ზე / Call 112"
        >
          112
        </a>
      </aside>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
        {/* Crisis disclaimer */}
        <div
          role="alert"
          className="rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-950"
        >
          <p className="font-semibold">
            მნიშვნელოვანი: ეს არის არაკლინიკური AI პროტოტიპი.
          </p>
          <p>
            ის ვერ ჩაანაცვლებს ლიცენზირებულ სპეციალისტებს ან გადაუდებელი
            დახმარების სამსახურებს. საფრთხის ან კრიზისის შემთხვევაში დაუყოვნებლივ
            დარეკეთ <strong>112</strong>-ზე.
          </p>
          <p className="mt-2 text-sm opacity-80">
            Important: this is a non-clinical AI prototype. It cannot replace
            licensed clinicians or emergency responders. In a crisis, call 112
            immediately.
          </p>
        </div>

        <header className="space-y-2 text-center">
          <h1 className="text-3xl font-bold sm:text-4xl">
            ფსიქოლოგიური პირველადი დახმარება
          </h1>
          <p className="text-lg opacity-80">
            Psychological First Aid · მშვიდი საუბარი ვიდეოთი
          </p>
        </header>

        {session ? (
          <section aria-label="ვიდეო სესია / Video session" className="space-y-4">
            <ConnectionWatcher onConnected={handleConnected} />
            <Conversation conversationUrl={session.url} onLeave={endSession} />
            <p role="timer" className="text-center font-medium">
              {connected
                ? `დარჩენილი დრო / Time left: ${secondsLeft}s`
                : "მიმდინარეობს დაკავშირება… / Connecting…"}
            </p>
            <div className="text-center">
              <button
                type="button"
                onClick={endSession}
                disabled={status === "ending"}
                className="rounded-full border-2 border-red-700 px-6 py-3 font-semibold text-red-700 hover:bg-red-700 hover:text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-red-300 disabled:opacity-60 dark:border-red-300 dark:text-red-300"
              >
                {status === "ending"
                  ? "სესია მთავრდება… / Ending…"
                  : "სესიის დასრულება / End session"}
              </button>
            </div>
          </section>
        ) : (
          <section className="flex flex-col items-center gap-4 rounded-2xl bg-white/70 p-8 text-center shadow-sm dark:bg-white/5">
            <p className="max-w-xl text-lg">
              დააჭირეთ ღილაკს, რათა დაიწყოთ საუბარი. დაგჭირდებათ კამერისა და
              მიკროფონის ნებართვა.
            </p>
            <p className="max-w-xl text-sm opacity-70">
              Press the button to begin. Camera and microphone permission is
              required.
            </p>
            <button
              type="button"
              onClick={startSession}
              disabled={status === "starting"}
              className="rounded-full bg-teal-700 px-10 py-4 text-xl font-semibold text-white shadow hover:bg-teal-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-300 disabled:opacity-60"
            >
              {status === "starting"
                ? "მიმდინარეობს დაკავშირება… / Connecting…"
                : "სესიის დაწყება / Start Session"}
            </button>
            <button
              type="button"
              onClick={testConnection}
              disabled={testResult?.state === "testing"}
              className="rounded-full border-2 border-teal-700 px-6 py-2 font-medium text-teal-800 hover:bg-teal-700 hover:text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-300 disabled:opacity-60 dark:border-teal-300 dark:text-teal-200"
            >
              {testResult?.state === "testing"
                ? "მოწმდება… / Testing…"
                : "API კავშირის შემოწმება / Test API connection"}
            </button>
            {testResult && testResult.state !== "testing" && (
              <p
                role="status"
                className={
                  testResult.state === "ok"
                    ? "text-teal-800 dark:text-teal-200"
                    : "text-red-700 dark:text-red-300"
                }
              >
                {testResult.message}
              </p>
            )}
            {error && (
              <p role="alert" className="text-red-700 dark:text-red-300">
                {error}
              </p>
            )}
          </section>
        )}
      </main>

      <footer className="px-4 py-6 text-center text-sm opacity-70">
        პროტოტიპი · Prototype — არა სამედიცინო მომსახურება / not a medical service
      </footer>
    </div>
  );
}
