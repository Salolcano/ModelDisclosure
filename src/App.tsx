import { useCallback, useEffect, useMemo, useState } from "react";
import { PendingTxError, connectWallet, read, write } from "./lib/chain";
import templates from "./lib/templates.json";
import { ENV_ADDRESS, getContractAddress, saveContractAddress } from "./lib/config";
import {
  AccountStatus,
  Amendment,
  Attestation,
  MAX_CURATORS,
  MAX_REQUIREMENTS,
  MAX_SUBJECTS,
  PROPOSAL_QUOTA,
  RESERVED_SLOTS,
  SUBJECTS_PER_ACCOUNT,
  isValidAddress,
  publicSlotsLeft,
  sameAddress,
  Standard,
  StandardSummary,
  buildEvidenceJson,
  explainError,
  parseRequirementLines,
  shortAddress,
  shortFingerprint,
  statusLabel,
  validateEvidence,
  validateRequirements,
  versionBadge,
  isHttpUrl,
} from "./lib/helpers";

type Tab = "home" | "standards" | "create" | "registry";
type Notice = { kind: "error" | "ok" | "info"; text: string } | null;

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

function Mark() {
  return (
    <svg className="mark" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="2" y="17" width="16" height="7" rx="3.5" fill="#bfe6e2" />
      <rect x="6" y="9.5" width="16" height="7" rx="3.5" fill="#5fb7b0" />
      <rect x="10" y="2" width="16" height="7" rx="3.5" fill="#0b7a75" />
    </svg>
  );
}

function Spinner() {
  return <span className="spin" aria-hidden="true" />;
}

function StatusPill({ status }: { status: "PASS" | "FAIL" | "UNCLEAR" }) {
  const cls = status === "PASS" ? "pass" : status === "FAIL" ? "fail" : "unclear";
  return <span className={`pill ${cls}`}>{statusLabel(status)}</span>;
}

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [account, setAccount] = useState("");
  const [address, setAddress] = useState(getContractAddress());
  const [addressDraft, setAddressDraft] = useState(getContractAddress());
  const [standards, setStandards] = useState<StandardSummary[]>([]);
  const [registry, setRegistry] = useState<Attestation[]>([]);
  const [counts, setCounts] = useState({ standards: 0, attestations: 0, amendments: 0 });
  const [selected, setSelected] = useState<Standard | null>(null);
  const [amendments, setAmendments] = useState<Amendment[]>([]);
  const [standardRegistry, setStandardRegistry] = useState<Attestation[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [status, setStatus] = useState<AccountStatus | null>(null);

  const ready = ADDRESS_RE.test(address);

  const loadAll = useCallback(async () => {
    if (!ADDRESS_RE.test(getContractAddress())) return;
    setLoading(true);
    try {
      const [c, s, r] = await Promise.all([
        read<typeof counts>("get_counts"),
        read<StandardSummary[]>("list_standards", [1, 50]),
        read<Attestation[]>("list_attestations", [0, 50]),
      ]);
      setCounts(c);
      setStandards(s);
      setRegistry(r);
    } catch (e) {
      setNotice({ kind: "error", text: explainError(e) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, address]);

  const openStandard = useCallback(async (id: number) => {
    setLoading(true);
    setNotice(null);
    try {
      const [s, a, r] = await Promise.all([
        read<Standard>("get_standard", [id]),
        read<Amendment[]>("list_amendments", [id]),
        read<Attestation[]>("list_attestations", [id, 50]),
      ]);
      setSelected(s);
      setAmendments(a);
      setStandardRegistry(r);
      setTab("standards");
      window.scrollTo({ top: 0 });
    } catch (e) {
      setNotice({ kind: "error", text: explainError(e) });
    } finally {
      setLoading(false);
    }
  }, []);

  const selectedId = selected?.id;
  useEffect(() => {
    let alive = true;
    if (!selectedId || !account) {
      setStatus(null);
      return;
    }
    read<AccountStatus>("get_account_status", [selectedId, account])
      .then((v) => alive && setStatus(v))
      .catch(() => alive && setStatus(null));
    return () => {
      alive = false;
    };
  }, [selectedId, account, selected]);

  async function onConnect() {
    setNotice(null);
    try {
      setAccount(await connectWallet());
    } catch (e) {
      setNotice({ kind: "error", text: explainError(e) });
    }
  }

  function saveAddress() {
    const v = addressDraft.trim();
    if (!ADDRESS_RE.test(v)) {
      setNotice({ kind: "error", text: "A contract address starts with 0x and has 40 more characters." });
      return;
    }
    saveContractAddress(v);
    setAddress(v);
    setNotice({ kind: "ok", text: "Contract address saved." });
  }

  async function send(label: string, fn: string, args: unknown[], after: () => Promise<void>, done: string) {
    setNotice(null);
    if (!account) {
      setNotice({ kind: "error", text: "Connect your wallet first, then try again." });
      return false;
    }
    setBusy(label);
    try {
      await write(account, fn, args);
      await after();
      setNotice({ kind: "ok", text: done });
      return true;
    } catch (e) {
      if (e instanceof PendingTxError) {
        setNotice({
          kind: "info",
          text: `Your action was submitted (${shortAddress(e.hash)}) but is still being confirmed. Do not submit it again. Refresh in a minute to see the result.`,
        });
      } else {
        setNotice({ kind: "error", text: explainError(e) });
      }
      return false;
    } finally {
      setBusy("");
    }
  }

  const current = selected?.versions.find((v) => v.version === selected.current_version);

  return (
    <>
      <header className="bar">
        <div className="wrap bar-inner">
          <a className="brand" href="#" onClick={(e) => { e.preventDefault(); setTab("home"); }}>
            <Mark />
            <span className="word">ModelDisclosure</span>
          </a>
          <nav className="nav" aria-label="Main">
            {(
              [
                ["home", "Overview"],
                ["standards", "Standards"],
                ["registry", "Registry"],
                ["create", "New standard"],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button key={key} aria-current={tab === key ? "page" : undefined} onClick={() => { setTab(key); if (key === "standards") setSelected(null); }}>
                {label}
              </button>
            ))}
          </nav>
          {account ? (
            <span className="pill blue" title={account}>{shortAddress(account)}</span>
          ) : (
            <button className="btn small" onClick={onConnect}>Connect wallet</button>
          )}
        </div>
      </header>

      {tab === "home" && (
        <section className="hero">
          <div className="wrap hero-grid">
            <div>
              <h1>Disclosure rules for AI that keep up, with proof of which version was met.</h1>
              <p className="lede">
                AI products attest to a public disclosure standard with one public page per requirement. Anyone can propose an amendment as expectations change; validators rule on it, and an accepted change becomes the next version. Every attestation is stamped with the version it passed, so you can always tell current from out of date.
              </p>
              <div className="hero-actions">
                <button className="btn blue" onClick={() => setTab("standards")}>Browse standards</button>
                <button className="btn ghost" onClick={() => setTab("create")}>Create a standard</button>
              </div>
              <div className="stats">
                <div className="stat"><b>{counts.standards}</b><span>disclosure standards</span></div>
                <div className="stat"><b>{counts.amendments}</b><span>amendments ruled on</span></div>
                <div className="stat"><b>{counts.attestations}</b><span>AI products attested</span></div>
              </div>
            </div>
            <div className="ladder" aria-label="Example of a standard gaining versions">
              <h3>AI transparency baseline</h3>
              <div className="sub">An example standard as it changes over time</div>
              <div className="rung">
                <span className="dot" />
                <div className="ver">Version 1</div>
                <div className="what">Starts with 6 requirements</div>
                <div className="pills"><span className="pill pass">Atlas Assistant met it</span><span className="pill old">Out of date</span></div>
              </div>
              <div className="rung">
                <span className="dot" />
                <div className="ver">Version 2</div>
                <div className="what">Model card must list the evaluations it used</div>
                <div className="pills"><span className="pill pass">Nova met it</span><span className="pill old">Out of date</span></div>
              </div>
              <div className="rung now">
                <span className="dot" />
                <div className="ver">Version 3, current</div>
                <div className="what">Adds: publishes how model incidents are reported</div>
                <div className="pills"><span className="pill fail">Orbit missed one</span><span className="pill unclear">Pixel needs evidence</span></div>
              </div>
            </div>
          </div>
        </section>
      )}

      <main className="wrap">
        {notice && (
          <div className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
            {notice.text}
          </div>
        )}
        {busy && (
          <div className="notice info busy" role="status">
            <Spinner /> {busy} Validators are reviewing this, which can take a minute or two. Keep this tab open.
          </div>
        )}

        {!ready && !ENV_ADDRESS && (
          <section className="block">
            <div className="panel">
              <h2>Connect the contract</h2>
              <p className="section-sub">Paste the address Studio gave you after deploying model_disclosure.py. It is saved in this browser.</p>
              <label htmlFor="addr">Contract address</label>
              <input id="addr" type="text" value={addressDraft} onChange={(e) => setAddressDraft(e.target.value)} placeholder="0x…" />
              <div className="row"><button className="btn blue" onClick={saveAddress}>Save address</button></div>
            </div>
          </section>
        )}

        {ready && tab === "home" && (
          <section className="block">
            <div className="toolbar">
              <div>
                <h2>Latest attestations</h2>
                <p className="section-sub" style={{ marginBottom: 0 }}>The newest ruling for each subject.</p>
              </div>
              <button className="btn ghost small" onClick={() => void loadAll()} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
            </div>
            <RegistryList items={registry.slice(0, 6)} onOpen={openStandard} />
          </section>
        )}

        {ready && tab === "standards" && !selected && (
          <section className="block">
            <div className="toolbar">
              <div>
                <h2>Standards</h2>
                <p className="section-sub" style={{ marginBottom: 0 }}>Pick one to read its rules, propose a change or submit evidence.</p>
              </div>
              <button className="btn blue small" onClick={() => setTab("create")}>New standard</button>
            </div>
            {standards.length === 0 ? (
              <div className="empty">
                <b>{loading ? "Loading standards…" : "No standards yet"}</b>
                {!loading && <span>Create the first one and set its requirements.</span>}
              </div>
            ) : (
              <div className="grid">
                {standards.map((s) => (
                  <button key={s.id} className="card link" onClick={() => void openStandard(s.id)}>
                    <h3>{s.title}</h3>
                    <p>{s.description || "No description."}</p>
                    <div className="pills">
                      <span className="pill blue">Version {s.current_version}</span>
                      <span className="pill">{s.requirement_count} requirements</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {ready && tab === "standards" && selected && current && (
          <StandardView
            standard={selected}
            current={current}
            amendments={amendments}
            attestations={standardRegistry}
            busy={!!busy}
            account={account}
            status={status}
            onRefresh={() => openStandard(selected.id)}
            act={(label, fn, args, done) =>
              send(label, fn, args, async () => { await openStandard(selected.id); await loadAll(); }, done)
            }
            onBack={() => setSelected(null)}
            onAmend={(args) =>
              send(
                "Reviewing your amendment.",
                "propose_amendment",
                [selected.id, args.action, args.reqId, args.newText, args.reason, args.evidenceUrl],
                () => openStandard(selected.id),
                "Your amendment was ruled on. See the history below for the outcome.",
              )
            }
            onAttest={(subject, urls) =>
              send(
                "Checking your evidence.",
                "submit_attestation",
                [selected.id, subject, buildEvidenceJson(current.requirements, urls)],
                async () => { await openStandard(selected.id); await loadAll(); },
                "Attestation recorded. It now appears in the list below.",
              )
            }
          />
        )}

        {ready && tab === "registry" && (
          <section className="block">
            <div className="toolbar">
              <div>
                <h2>Registry</h2>
                <p className="section-sub" style={{ marginBottom: 0 }}>Each subject's latest attestation, and whether its standard has moved on since.</p>
              </div>
              <button className="btn ghost small" onClick={() => void loadAll()} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
            </div>
            <RegistryList items={registry} onOpen={openStandard} />
          </section>
        )}

        {tab === "create" && (
          <CreateStandard
            busy={!!busy}
            onCreate={async (title, description, lines) => {
              const ok = await send(
                "Creating your standard.",
                "create_standard",
                [title, description, JSON.stringify(lines)],
                async () => { await loadAll(); },
                "Standard created at version 1.",
              );
              if (ok) setTab("standards");
              return ok;
            }}
          />
        )}
      </main>

      <footer>
        <div className="wrap">
          ModelDisclosure runs on GenLayer. Validators read the public pages you link and rule on each requirement; they judge what a page says, not whether the claim is true in practice. Every ruling and the exact rules it used stay on the public record.
        </div>
      </footer>
    </>
  );
}

function RegistryList({ items, onOpen }: { items: Attestation[]; onOpen: (id: number) => void }) {
  if (items.length === 0) {
    return (
      <div className="empty">
        <b>No attestations yet</b>
        <span>Open a standard and submit evidence to add the first one.</span>
      </div>
    );
  }
  return (
    <div className="grid">
      {items.map((a) => (
        <article key={a.id} className="card">
          <h3>{a.subject}</h3>
          <p>
            {a.standard_title}: {a.pass_count} of {a.total} requirements met
          </p>
          <div className="pills" style={{ marginBottom: 12 }}>
            <StatusPill status={a.status} />
            <span className={`pill ${a.is_current ? "blue" : "old"}`}>{versionBadge(a.standard_version, a.latest_version)}</span>
          </div>
          <button className="btn ghost small" onClick={() => onOpen(a.standard_id)}>Open standard</button>
        </article>
      ))}
    </div>
  );
}

function CreateStandard({
  busy,
  onCreate,
}: {
  busy: boolean;
  onCreate: (title: string, description: string, lines: string[]) => Promise<boolean>;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const lines = useMemo(() => parseRequirementLines(text), [text]);

  async function submit() {
    const problem = !title.trim() ? "Give the standard a title." : validateRequirements(lines);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    const ok = await onCreate(title.trim(), description.trim(), lines);
    if (ok) {
      setTitle("");
      setDescription("");
      setText("");
    }
  }

  return (
    <section className="block">
      <h2>New standard</h2>
      <p className="section-sub">Write each requirement as something a public web page can show, such as a published policy, model card or contact. Validators read page text, so private processes and live behavior cannot be checked. You can change the requirements later through amendments.</p>
      <div className="panel">
        <label>Start from a template <span className="hint">optional, you can edit everything</span></label>
        <div className="pills" style={{ gap: 8 }}>
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              className="btn ghost small"
              onClick={() => {
                setTitle(t.title);
                setDescription(t.description);
                setText(t.requirements.join("\n"));
                setError("");
              }}
            >
              {t.title}
            </button>
          ))}
        </div>
        <label htmlFor="t">Title</label>
        <input id="t" type="text" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="AI transparency baseline" />
        <label htmlFor="d">Description <span className="hint">optional</span></label>
        <input id="d" type="text" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} placeholder="Basics every public project should meet" />
        <label htmlFor="r">Requirements <span className="hint">one per line, up to {MAX_REQUIREMENTS}</span></label>
        <textarea id="r" value={text} onChange={(e) => setText(e.target.value)} placeholder={"Publishes a model card that names the model and its developer\nPublishes a way to report harmful outputs\nPublishes an acceptable use policy"} />
        <div className="meta" style={{ marginTop: 6 }}>{lines.length} requirement{lines.length === 1 ? "" : "s"}</div>
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="row">
          <button className="btn blue" onClick={() => void submit()} disabled={busy}>Create standard</button>
        </div>
      </div>
    </section>
  );
}

interface AmendArgs {
  action: "add" | "edit" | "remove";
  reqId: string;
  newText: string;
  reason: string;
  evidenceUrl: string;
}

function StandardView({
  standard,
  current,
  amendments,
  attestations,
  busy,
  account,
  status,
  onRefresh,
  act,
  onBack,
  onAmend,
  onAttest,
}: {
  standard: Standard;
  current: Standard["versions"][number];
  amendments: Amendment[];
  attestations: Attestation[];
  busy: boolean;
  account: string;
  status: AccountStatus | null;
  onRefresh: () => void;
  act: (label: string, fn: string, args: unknown[], done: string) => Promise<boolean>;
  onBack: () => void;
  onAmend: (args: AmendArgs) => Promise<boolean>;
  onAttest: (subject: string, urls: Record<string, string>) => Promise<boolean>;
}) {
  const reqs = current.requirements;
  const staff = !!status?.is_staff;
  const isMaintainer = !!status?.is_maintainer || sameAddress(account, standard.maintainer);
  const publicLeft = publicSlotsLeft(reqs.length);
  const addDisabled = reqs.length >= MAX_REQUIREMENTS || (!staff && publicLeft === 0);
  const [curatorDraft, setCuratorDraft] = useState("");
  const [revertTo, setRevertTo] = useState("");
  const [staffError, setStaffError] = useState("");

  // amendment form
  const [action, setAction] = useState<AmendArgs["action"]>("edit");
  const [reqId, setReqId] = useState(reqs[0]?.id ?? "");
  const [newText, setNewText] = useState("");
  const [reason, setReason] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [amendError, setAmendError] = useState("");

  // attestation form
  const [subject, setSubject] = useState("");
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [attestError, setAttestError] = useState("");

  useEffect(() => {
    if (!reqs.some((r) => r.id === reqId)) setReqId(reqs[0]?.id ?? "");
  }, [reqs, reqId]);

  const target = reqs.find((r) => r.id === reqId);

  async function submitAmend() {
    if (status && !status.can_propose) {
      return setAmendError(
        !standard.open
          ? "Amendments are limited to the maintainer and curators on this standard."
          : `You have used all ${PROPOSAL_QUOTA} amendment proposals allowed per account on this standard.`,
      );
    }
    if (action === "add" && addDisabled) {
      return setAmendError(
        reqs.length >= MAX_REQUIREMENTS
          ? `This version already has ${MAX_REQUIREMENTS} requirements. Remove or rewrite one instead.`
          : `The last ${RESERVED_SLOTS} requirement slots are reserved for the maintainer and curators.`,
      );
    }
    if (action !== "add" && !target) return setAmendError("Pick the requirement to change.");
    if (action !== "remove" && !newText.trim()) return setAmendError("Write the new requirement text.");
    if (!reason.trim()) return setAmendError("Explain why this change is needed.");
    if (evidenceUrl.trim() && !isHttpUrl(evidenceUrl)) return setAmendError("The evidence link must start with http:// or https://.");
    if (action === "remove" && reqs.length <= 1) return setAmendError("A standard must keep at least one requirement.");
    setAmendError("");
    const ok = await onAmend({
      action,
      reqId: action === "add" ? "" : reqId,
      newText: action === "remove" ? "" : newText.trim(),
      reason: reason.trim(),
      evidenceUrl: evidenceUrl.trim(),
    });
    if (ok) {
      setNewText("");
      setReason("");
      setEvidenceUrl("");
    }
  }

  async function submitAttest() {
    if (!subject.trim()) return setAttestError("Name the AI product or model you are attesting for.");
    const problem = validateEvidence(reqs, urls);
    if (problem) return setAttestError(problem);
    setAttestError("");
    const ok = await onAttest(subject.trim(), urls);
    if (ok) {
      setSubject("");
      setUrls({});
    }
  }

  return (
    <section className="block">
      <button className="back" onClick={onBack}>Back to standards</button>
      <div className="toolbar">
        <div>
          <h2>{standard.title}</h2>
          <p className="section-sub" style={{ marginBottom: 0 }}>{standard.description || "No description."}</p>
        </div>
        <div className="pills">
          <span className="pill blue">Version {standard.current_version}</span>
          <span className="pill" title={current.fingerprint}>Rules fingerprint {shortFingerprint(current.fingerprint)}</span>
          <button className="btn ghost small" onClick={onRefresh} disabled={busy}>Refresh</button>
        </div>
      </div>

      <div className="split">
        <div>
          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Current requirements</h3>
            <ul className="reqs">
              {reqs.map((r) => (
                <li key={r.id}>
                  <div>{r.text}</div>
                  <span className="rid">{r.id}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Slots and access</h3>
            <div className="meter" role="img" aria-label={`${reqs.length} of ${MAX_REQUIREMENTS} requirement slots used`}>
              <span style={{ width: `${(reqs.length / MAX_REQUIREMENTS) * 100}%` }} />
              <i style={{ left: `${((MAX_REQUIREMENTS - RESERVED_SLOTS) / MAX_REQUIREMENTS) * 100}%` }} />
            </div>
            <p className="meta" style={{ margin: "8px 0 14px" }}>
              {reqs.length} of {MAX_REQUIREMENTS} requirement slots used. Outside accounts can add until {MAX_REQUIREMENTS - RESERVED_SLOTS}; the last {RESERVED_SLOTS} are kept for the maintainer and curators. Rewriting and removing stay open at any size.
            </p>
            <ul className="kv">
              <li><span>Amendments</span><b>{standard.open ? `Open to everyone, ${PROPOSAL_QUOTA} proposals per account` : "Maintainer and curators only"}</b></li>
              <li><span>Maintainer</span><b title={standard.maintainer}>{shortAddress(standard.maintainer)}</b></li>
              <li><span>Curators</span><b>{standard.curators.length ? standard.curators.map(shortAddress).join(", ") : "None yet"}</b></li>
              <li><span>Registry</span><b>{SUBJECTS_PER_ACCOUNT} subjects per account, {MAX_SUBJECTS} per standard{status ? `, ${status.registry_slots_left} open` : ""}</b></li>
            </ul>
            {!account && <div className="meta" style={{ marginTop: 12 }}>Connect your wallet to see your own allowance.</div>}
            {account && status && (
              <div className="notice info" style={{ marginBottom: 0 }}>
                {status.is_staff
                  ? `You are ${status.is_maintainer ? "the maintainer" : "a curator"} of this standard, so the per-account quotas do not apply to you.`
                  : `You can make ${status.proposals_left} more amendment proposal${status.proposals_left === 1 ? "" : "s"} and hold ${status.subjects_left} more registry subject${status.subjects_left === 1 ? "" : "s"} on this standard.`}
              </div>
            )}
          </div>

          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Submit evidence</h3>
            <p className="section-sub">Link one public page per requirement. Validators read each page and rule on whether it shows the requirement is met, under version {current.version}.</p>
            <label htmlFor="subject">Which AI product or model?</label>
            <input id="subject" type="text" maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Acme Assistant" />
            {reqs.map((r) => (
              <div key={r.id}>
                <label htmlFor={`u-${r.id}`}>{r.text}</label>
                <input id={`u-${r.id}`} type="url" value={urls[r.id] ?? ""} onChange={(e) => setUrls({ ...urls, [r.id]: e.target.value })} placeholder="https://" />
              </div>
            ))}
            {attestError && <div className="notice error" role="alert">{attestError}</div>}
            <div className="row">
              <button className="btn blue" onClick={() => void submitAttest()} disabled={busy}>Submit evidence</button>
            </div>
          </div>

          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Propose an amendment</h3>
            <p className="section-sub">Validators rule on whether the change is specific, checkable and not just easier to pass. A justified change becomes version {standard.current_version + 1}.</p>
            <label htmlFor="act">What do you want to do?</label>
            <select id="act" value={action} onChange={(e) => setAction(e.target.value as AmendArgs["action"])}>
              <option value="edit">Rewrite a requirement</option>
              <option value="add" disabled={addDisabled}>
                {addDisabled ? "Add a requirement (no open slots for you)" : "Add a requirement"}
              </option>
              <option value="remove">Remove a requirement</option>
            </select>
            {action !== "add" && (
              <>
                <label htmlFor="which">Which requirement?</label>
                <select id="which" value={reqId} onChange={(e) => setReqId(e.target.value)}>
                  {reqs.map((r) => (
                    <option key={r.id} value={r.id}>{r.id}: {r.text.slice(0, 70)}</option>
                  ))}
                </select>
              </>
            )}
            {action !== "remove" && (
              <>
                <label htmlFor="nt">{action === "add" ? "New requirement" : "Rewritten requirement"}</label>
                <textarea id="nt" style={{ minHeight: 80 }} value={newText} maxLength={400} onChange={(e) => setNewText(e.target.value)} />
              </>
            )}
            <label htmlFor="why">Why is this needed?</label>
            <textarea id="why" style={{ minHeight: 80 }} value={reason} maxLength={600} onChange={(e) => setReason(e.target.value)} />
            <label htmlFor="ev">Supporting page <span className="hint">optional</span></label>
            <input id="ev" type="url" value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} placeholder="https://" />
            {amendError && <div className="notice error" role="alert">{amendError}</div>}
            <div className="row">
              <button className="btn" onClick={() => void submitAmend()} disabled={busy}>Propose amendment</button>
            </div>
          </div>

          {staff && (
            <div className="panel">
              <h3 style={{ marginTop: 0 }}>{isMaintainer ? "Maintainer tools" : "Curator tools"}</h3>
              <p className="section-sub">
                Retire a registry entry with the button on that entry; this frees its slot and lets someone else claim the name.
                {isMaintainer ? " As maintainer you can also manage curators, open or close amendments, and restore an earlier version." : ""}
              </p>
              {staffError && <div className="notice error" role="alert">{staffError}</div>}
              {isMaintainer && (
                <>
                  <label>Who can propose amendments</label>
                  <div className="row" style={{ marginTop: 0 }}>
                    <span className={`pill ${standard.open ? "pass" : "unclear"}`}>{standard.open ? "Open to everyone" : "Maintainer and curators only"}</span>
                    <button
                      className="btn ghost small"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          "Updating access.",
                          "set_amendments_open",
                          [standard.id, !standard.open],
                          standard.open ? "Amendments are now limited to the maintainer and curators." : "Amendments are open to everyone again.",
                        )
                      }
                    >
                      {standard.open ? "Limit to staff" : "Open to everyone"}
                    </button>
                  </div>

                  <label htmlFor="cur">Curators <span className="hint">{standard.curators.length} of {MAX_CURATORS}</span></label>
                  {standard.curators.length > 0 && (
                    <ul className="reqs" style={{ marginBottom: 10 }}>
                      {standard.curators.map((c) => (
                        <li key={c}>
                          <div title={c}>{shortAddress(c)}</div>
                          <button
                            className="btn ghost small"
                            disabled={busy}
                            onClick={() => void act("Removing the curator.", "remove_curator", [standard.id, c], "Curator removed.")}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="row" style={{ marginTop: 0 }}>
                    <input id="cur" type="text" style={{ flex: 1, minWidth: 200 }} value={curatorDraft} onChange={(e) => setCuratorDraft(e.target.value)} placeholder="0x… wallet address" />
                    <button
                      className="btn small"
                      disabled={busy || standard.curators.length >= MAX_CURATORS}
                      onClick={async () => {
                        if (!isValidAddress(curatorDraft)) return setStaffError("A wallet address starts with 0x and has 40 more characters.");
                        setStaffError("");
                        const ok = await act("Adding the curator.", "add_curator", [standard.id, curatorDraft.trim()], "Curator added.");
                        if (ok) setCuratorDraft("");
                      }}
                    >
                      Add curator
                    </button>
                  </div>

                  <label htmlFor="rev">Restore an earlier version</label>
                  <div className="row" style={{ marginTop: 0 }}>
                    <select id="rev" style={{ flex: 1, minWidth: 200 }} value={revertTo} onChange={(e) => setRevertTo(e.target.value)}>
                      <option value="">Choose a version</option>
                      {standard.versions
                        .filter((v) => v.version !== standard.current_version)
                        .map((v) => (
                          <option key={v.version} value={v.version}>Version {v.version}: {v.note.slice(0, 50)}</option>
                        ))}
                    </select>
                    <button
                      className="btn small"
                      disabled={busy || !revertTo}
                      onClick={async () => {
                        const ok = await act(
                          "Restoring the version.",
                          "revert_to_version",
                          [standard.id, Number(revertTo)],
                          `Version ${revertTo} was restored as version ${standard.current_version + 1}.`,
                        );
                        if (ok) setRevertTo("");
                      }}
                    >
                      Restore
                    </button>
                  </div>
                  <p className="meta" style={{ marginTop: 8 }}>
                    Restoring publishes the old requirements as a new version, so history stays intact. Use it to clear out unwanted additions.
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        <div>
          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Attestations</h3>
            {attestations.length === 0 ? (
              <div className="empty"><b>None yet</b><span>Submit evidence to add the first.</span></div>
            ) : (
              <ul className="timeline">
                {attestations.map((a) => (
                  <li key={a.id}>
                    <div style={{ fontWeight: 700 }}>{a.subject}</div>
                    <div className="pills" style={{ margin: "6px 0" }}>
                      <StatusPill status={a.status} />
                      <span className={`pill ${a.is_current ? "blue" : "old"}`}>{versionBadge(a.standard_version, a.latest_version)}</span>
                    </div>
                    {staff && (
                      <button
                        className="btn ghost small"
                        style={{ marginBottom: 6 }}
                        disabled={busy}
                        onClick={() => void act("Retiring the entry.", "retire_subject", [standard.id, a.subject], "Entry retired and its slot freed.")}
                      >
                        Retire entry
                      </button>
                    )}
                    <details>
                      <summary>See each requirement</summary>
                      <ul className="reqs">
                        {a.results.map((row) => (
                          <li key={row.id}>
                            <div>
                              {row.text}
                              <div className="reason">{row.reason}</div>
                              <a className="src" href={row.url} target="_blank" rel="noreferrer noopener">{row.url}</a>
                            </div>
                            <StatusPill status={row.verdict} />
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Version history</h3>
            <ul className="timeline">
              {[...standard.versions].reverse().map((v) => (
                <li key={v.version}>
                  <div style={{ fontWeight: 700 }}>Version {v.version}{v.version === standard.current_version ? ", current" : ""}</div>
                  <div className="meta">{v.note}</div>
                  <div className="meta">Fingerprint {shortFingerprint(v.fingerprint)}</div>
                </li>
              ))}
            </ul>
          </div>

          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Amendment rulings</h3>
            {amendments.length === 0 ? (
              <div className="empty"><b>No amendments yet</b><span>Be the first to propose a change.</span></div>
            ) : (
              <ul className="timeline">
                {amendments.map((a) => (
                  <li key={a.id}>
                    <div className="pills" style={{ marginBottom: 6 }}>
                      <span className={`pill ${a.ruling === "JUSTIFIED" || a.ruling === "MAINTAINER" ? "pass" : a.ruling === "NOT_JUSTIFIED" ? "fail" : "unclear"}`}>
                        {a.ruling === "JUSTIFIED"
                          ? `Accepted, now v${a.resulting_version}`
                          : a.ruling === "MAINTAINER"
                            ? `Restored by maintainer, now v${a.resulting_version}`
                            : a.ruling === "NOT_JUSTIFIED"
                              ? "Rejected"
                              : "Unclear, no change"}
                      </span>
                      <span className="pill">{a.action}{a.req_id ? ` ${a.req_id}` : ""}</span>
                    </div>
                    {a.action !== "remove" && a.action !== "revert" && (
                      <div className="diff">
                        {a.old_text && <del>{a.old_text}</del>}
                        {a.old_text && " "}
                        <ins>{a.new_text}</ins>
                      </div>
                    )}
                    {a.action === "remove" && <div className="diff"><del>{a.old_text}</del></div>}
                    {a.action === "revert" && <div className="diff"><ins>{a.ruling_reason}</ins></div>}
                    <div className="meta" style={{ marginTop: 6 }}>Reason: {a.reason}</div>
                    <div className="meta">Ruling: {a.ruling_reason}</div>
                    <div className="meta">Proposed by {shortAddress(a.proposer)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
