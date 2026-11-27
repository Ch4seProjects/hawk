import { connection } from "next/server";

// Milestone 0 placeholder. The real dashboard (three lists of cards) arrives in Milestone 8.
export default async function Home() {
  // Read env at request time, not at build time, so Docker's runtime env is what shows.
  await connection();
  const demoOn = process.env.HAWK_DEMO === "true";
  const aiMode = process.env.HAWK_AI === "real" ? "real" : "mock";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-16">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Hawk</h1>
        <p className="mt-2 text-ink-muted">
          Foundations ready (Milestone 0). The dashboard arrives in Milestone 8.
        </p>
      </header>

      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3 rounded-lg border border-line p-5">
        <dt className="text-ink-muted">Demo mode</dt>
        <dd>
          <span
            className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${
              demoOn ? "bg-state-confirmed-bg text-state-confirmed" : "bg-state-not-recorded-bg text-state-not-recorded"
            }`}
          >
            {demoOn ? "on" : "off"}
          </span>
        </dd>
        <dt className="text-ink-muted">AI reader</dt>
        <dd>
          <span className="rounded-full bg-state-in-review-bg px-2.5 py-0.5 text-sm font-medium text-state-in-review">
            {aiMode}
          </span>
        </dd>
      </dl>
    </main>
  );
}
