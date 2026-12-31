import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type Certificate = {
  id: number;
  name: string;
  title: string;
  serial: string;
  status: string;
  localTime: string;
};
type Course = { id: number; title: string };
type Result = { name: string; id: number; outcome: string; reason?: string };
const actors = ["alice@east.test", "bob@west.test"];
const columns = [
  ["name", "Learner"],
  ["course", "Course"],
  ["serial", "Serial number"],
  ["date", "Issued (local)"],
  ["status", "Status"],
];
const base = "/api/certificates";
function App() {
  const [actor, setActor] = useState(actors[0]);
  return (
    <>
      <header>
        <div>
          <strong>
            <span>✓</span> Training Admin
          </strong>
          <label>
            Acting as{" "}
            <select
              aria-label="Actor"
              value={actor}
              onChange={(e) => setActor(e.target.value)}
            >
              {actors.map((a, i) => (
                <option key={a} value={a}>
                  {i ? "West" : "East"} · {a}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>
      <Dashboard key={actor} actor={actor} />
    </>
  );
}

function Dashboard({ actor }: { actor: string }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [course, setCourse] = useState(0);
  const [q, search] = useState("");
  const [sort, setSort] = useState("date"),
    [dir, setDir] = useState("desc");
  const [page, setPage] = useState(1),
    [revision, refresh] = useState(0);
  const [data, setData] = useState<{ rows: Certificate[]; total: number }>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  const [results, setResults] = useState<Result[]>();
  const [selected, select] = useState<Certificate>();
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef("");
  const query = new URLSearchParams({ q, sort, dir }).toString();
  async function api(path: string, method = "GET", token = "") {
    const res = await fetch(path, {
      method,
      headers: {
        "X-Actor": actor,
        ...(token ? { "Idempotency-Key": token } : {}),
      },
    });
    if (!res.ok) throw new Error((await res.json()).error || "Request failed");
    return res;
  }
  useEffect(() => {
    let active = true;
    api("/api/courses")
      .then((r) => r.json())
      .then((rows) => {
        if (active) {
          setCourses(rows);
          setCourse(rows[0]?.id);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError("");
    api(base + "?" + query + "&page=" + page)
      .then((r) => r.json())
      .then((rows) => {
        if (active) setData(rows);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [query, page, revision]);
  async function run(label: string, task: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  function issue() {
    run("Issuing…", async () => {
      key.current ||= crypto.randomUUID();
      const response = await api(
        "/api/courses/" + course + "/issue",
        "POST",
        key.current,
      );
      const result = await response.json();
      key.current = "";
      setResults(result.outcomes);
      setPage(1);
      refresh((n) => n + 1);
    });
  }
  function download() {
    run("Exporting…", async () => {
      const blob = await (await api(base + "/export?" + query)).blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "certificates.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  }
  function view(id: number) {
    run("Opening…", async () => {
      select(await (await api(base + "/" + id)).json());
      dialog.current?.showModal();
    });
  }
  function revoke() {
    if (
      !selected ||
      !confirm("Revoke the certificate for " + selected.name + "?")
    )
      return;
    run("Revoking…", async () => {
      await api(base + "/" + selected.id + "/revoke", "POST");
      dialog.current?.close();
      refresh((n) => n + 1);
    });
  }
  return (
    <main>
      <small>
        {actor === actors[0]
          ? "East / Australia/Sydney"
          : "West / Australia/Perth"}
      </small>
      <h1>Certificates</h1>
      <section className="issue">
        <div>
          <b>Bulk issue</b>
          <p>Issue to all eligible learners who completed this course.</p>
        </div>
        <div className="group">
          <select
            aria-label="Course"
            value={course}
            disabled={!!busy}
            onChange={(e) => {
              setCourse(+e.target.value);
              key.current = "";
              setResults(undefined);
            }}
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <button
            className="primary"
            disabled={!!busy || !course}
            onClick={issue}
          >
            {busy === "Issuing…"
              ? busy
              : key.current
                ? "Retry issue"
                : "Issue certificates"}
          </button>
        </div>
      </section>
      {results && (
        <section className="results" role="status">
          <button onClick={() => setResults(undefined)}>Dismiss</button>
          <b>
            Completed · {results.filter((r) => r.outcome === "issued").length}{" "}
            of {results.length} issued
          </b>
          {results.map((r) => (
            <p key={r.id}>
              {r.name} · {r.outcome}
              {r.reason ? " — " + r.reason : ""}
            </p>
          ))}
        </section>
      )}
      {error && (
        <p role="alert">
          {error} <button onClick={() => location.reload()}>Reload</button>
        </p>
      )}
      <section className="list">
        <div className="tools">
          <input
            type="search"
            aria-label="Search certificates"
            placeholder="Search learner or serial number"
            value={q}
            onChange={(e) => {
              search(e.target.value);
              setPage(1);
            }}
          />
          <button disabled={!!busy} onClick={download}>
            {busy === "Exporting…" ? busy : "↓ Export CSV"}
          </button>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {columns.map(([field, name]) => (
                  <th key={field}>
                    <button
                      onClick={() => {
                        setDir(
                          sort === field && dir === "asc" ? "desc" : "asc",
                        );
                        setSort(field);
                        setPage(1);
                      }}
                    >
                      {name}{" "}
                      {sort === field ? (dir === "desc" ? "↓" : "↑") : "↕"}
                    </button>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.rows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <b>{c.name}</b>
                  </td>
                  <td>{c.title}</td>
                  <td>
                    <code>{c.serial}</code>
                  </td>
                  <td>{c.localTime}</td>
                  <td>
                    <span className={c.status}>{c.status}</span>
                  </td>
                  <td>
                    <button disabled={!!busy} onClick={() => view(c.id)}>
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data && !error && <p className="empty">Loading…</p>}
        {data && !data.rows.length && (
          <p className="empty">No certificates found.</p>
        )}
        <footer>
          <span>
            {data?.total ?? "–"}{" "}
            {data?.total === 1 ? "certificate" : "certificates"}
          </span>
          <div className="group">
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>{" "}
            {page} / {Math.ceil((data?.total ?? 0) / 20) || 1}{" "}
            <button
              disabled={!data || page * 20 >= data.total}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        </footer>
      </section>
      <dialog ref={dialog}>
        <h2>Certificate details</h2>
        {selected && (
          <>
            <h3>{selected.name}</h3>
            <p>{selected.title}</p>
            <code>{selected.serial}</code>
            <p>Issued {selected.localTime} local time</p>
            <span className={selected.status}>{selected.status}</span>
            {error && <p role="alert">{error}</p>}
            <footer>
              <button onClick={() => dialog.current?.close()}>Close</button>
              {selected.status === "ACTIVE" && (
                <button className="danger" disabled={!!busy} onClick={revoke}>
                  Revoke certificate
                </button>
              )}
            </footer>
          </>
        )}
      </dialog>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
