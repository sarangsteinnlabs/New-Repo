import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownUp,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  CirclePlus,
  ClipboardCheck,
  ClipboardList,
  Eye,
  EyeOff,
  FlaskConical,
  Layers3,
  LayoutDashboard,
  LogOut,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { apiRequest } from "./api";
import type { CaseInput, CaseStatus, TestCase } from "./types";

type AuthState = "checking" | "signed-in" | "signed-out";
type Screen = "dashboard" | "cases";
type StatusFilter = "all" | CaseStatus;

function screenFromHash(): Screen {
  return window.location.hash === "#/cases" ? "cases" : "dashboard";
}

const statusLabels: Record<CaseStatus, string> = {
  "not-run": "Not run",
  passed: "Passed",
  failed: "Failed",
};

const emptyMessage = {
  title: "",
  module: "",
  release: "",
  steps: "",
  expectedResult: "",
  priority: "medium" as const,
};

function App() {
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [screen, setScreen] = useState<Screen>(screenFromHash);
  const [loginError, setLoginError] = useState("");
  const [cases, setCases] = useState<TestCase[]>([]);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [search, setSearch] = useState("");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [releaseFilter, setReleaseFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [editingCase, setEditingCase] = useState<TestCase | null>(null);
  const [isAddingCase, setIsAddingCase] = useState(false);
  const [prefill, setPrefill] = useState({ module: "", release: "" });
  const [quickAdd, setQuickAdd] = useState(false);

  async function loadCases() {
    setLoading(true);
    try {
      const savedCases = await apiRequest<TestCase[]>("/api/cases");
      setCases(savedCases);
      setPageError("");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not load test cases.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const onHashChange = () => setScreen(screenFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    apiRequest<{ authenticated: boolean }>("/api/session")
      .then(({ authenticated }) => {
        setAuthState(authenticated ? "signed-in" : "signed-out");
        if (authenticated) void loadCases();
      })
      .catch((error: unknown) => {
        setAuthState("signed-out");
        setLoginError(error instanceof Error ? error.message : "Could not connect to TestNest.");
      });
  }, []);

  const modules = useMemo(
    () => [...new Set(cases.map((testCase) => testCase.module))].sort(),
    [cases],
  );
  const releases = useMemo(
    () =>
      [...new Set(cases.map((testCase) => testCase.release))].sort((a, b) =>
        b.localeCompare(a, undefined, { numeric: true, sensitivity: "base" }),
      ),
    [cases],
  );

  const filteredCases = useMemo(() => {
    const query = search.trim().toLowerCase();
    return cases.filter((testCase) => {
      if (moduleFilter !== "all" && testCase.module !== moduleFilter) return false;
      if (releaseFilter !== "all" && testCase.release !== releaseFilter) return false;
      if (statusFilter !== "all" && testCase.status !== statusFilter) return false;
      if (!query) return true;
      return [
        testCase.title,
        testCase.module,
        testCase.release,
        testCase.steps,
        testCase.expectedResult,
      ].some((value) => value.toLowerCase().includes(query));
    });
  }, [cases, moduleFilter, releaseFilter, search, statusFilter]);

  async function signIn(password: string) {
    setLoginError("");
    try {
      await apiRequest("/api/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setAuthState("signed-in");
      await loadCases();
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Could not sign in.");
    }
  }

  async function signOut() {
    try {
      await apiRequest("/api/logout", { method: "POST" });
      setCases([]);
      setAuthState("signed-out");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not sign out.");
    }
  }

  function goToScreen(next: Screen) {
    setScreen(next);
    window.location.hash = next === "cases" ? "#/cases" : "#/dashboard";
  }

  function openCasesWith(module = "all", release = "all") {
    setModuleFilter(module);
    setReleaseFilter(release);
    goToScreen("cases");
  }

  function openAddCase(module = "", release = "") {
    setEditingCase(null);
    setPrefill({ module, release });
    setIsAddingCase(true);
  }

  function openAddToModule(module: string) {
    setEditingCase(null);
    setPrefill({ module, release: releaseFilter !== "all" ? releaseFilter : (releases[0] ?? "") });
    setQuickAdd(true);
    openCasesWith(module, releaseFilter !== "all" ? releaseFilter : "all");
  }

  function openQuickAdd(module = "") {
    setEditingCase(null);
    setPrefill({
      module: module || (moduleFilter !== "all" ? moduleFilter : ""),
      release: releaseFilter !== "all" ? releaseFilter : (releases[0] ?? ""),
    });
    setQuickAdd(true);
  }

  async function saveCase(input: CaseInput, id?: string) {
    try {
      const savedCase = await apiRequest<TestCase>(
        id ? `/api/cases/${id}` : "/api/cases",
        {
          method: id ? "PUT" : "POST",
          body: JSON.stringify(input),
        },
      );
      setCases((current) =>
        id
          ? current.map((testCase) => (testCase.id === id ? savedCase : testCase))
          : [savedCase, ...current],
      );
      setIsAddingCase(false);
      setEditingCase(null);
      setPageError("");
    } catch (error) {
      throw error instanceof Error ? error : new Error("Could not save this test case.");
    }
  }

  async function updateStatus(testCase: TestCase, status: CaseStatus) {
    try {
      const updatedCase = await apiRequest<TestCase>(
        `/api/cases/${testCase.id}/status`,
        { method: "PATCH", body: JSON.stringify({ status }) },
      );
      setCases((current) =>
        current.map((item) => (item.id === updatedCase.id ? updatedCase : item)),
      );
      setPageError("");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not update the result.");
    }
  }

  async function deleteCase(testCase: TestCase) {
    if (!window.confirm(`Delete "${testCase.title}"? You can't undo this.`)) return;
    try {
      await apiRequest(`/api/cases/${testCase.id}`, { method: "DELETE" });
      setCases((current) => current.filter((item) => item.id !== testCase.id));
      setPageError("");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not delete this test case.");
    }
  }

  if (authState === "checking") {
    return (
      <main className="loading-screen">
        <span className="brand-mark"><Check size={20} strokeWidth={3} /></span>
        <span>Getting your nest ready…</span>
      </main>
    );
  }

  if (authState === "signed-out") {
    return <LoginScreen error={loginError} onSignIn={signIn} />;
  }

  const stats = {
    total: cases.length,
    passed: cases.filter((testCase) => testCase.status === "passed").length,
    failed: cases.filter((testCase) => testCase.status === "failed").length,
    toRun: cases.filter((testCase) => testCase.status === "not-run").length,
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#/dashboard"
          aria-label="TestNest home"
          onClick={(event) => {
            event.preventDefault();
            goToScreen("dashboard");
          }}
        >
          <span className="brand-mark"><Check size={20} strokeWidth={3} /></span>
          <span>TestNest<span className="brand-period">.</span></span>
        </a>

        <div className="workspace-label">YOUR WORKSPACE</div>
        <button
          className={`side-link ${screen === "dashboard" ? "active" : ""}`}
          onClick={() => goToScreen("dashboard")}
        >
          <LayoutDashboard size={18} />
          <span>Dashboard</span>
        </button>
        <button
          className={`side-link ${screen === "cases" && moduleFilter === "all" && releaseFilter === "all" ? "active" : ""}`}
          onClick={() => openCasesWith("all", "all")}
        >
          <ClipboardList size={18} />
          <span>All test cases</span>
          <span className="side-count">{cases.length}</span>
        </button>

        <div className="side-section">
          <div className="side-section-title"><Layers3 size={15} /> Modules</div>
          {modules.length === 0 ? (
            <p className="side-empty">Your modules will show up here</p>
          ) : (
            modules.map((module) => (
              <div className={`side-module-row ${screen === "cases" && moduleFilter === module ? "selected" : ""}`} key={module}>
                <button
                  className="side-sub-link"
                  onClick={() => openCasesWith(module, "all")}
                >
                  <span className="module-dot" />
                  <span className="truncate">{module}</span>
                  <span className="side-count">
                    {cases.filter((testCase) => testCase.module === module).length}
                  </span>
                </button>
                <button
                  className="module-add-button"
                  aria-label={`Add a test case to ${module}`}
                  title={`Add a test case to ${module}`}
                  onClick={() => openAddToModule(module)}
                >
                  <Plus size={14} strokeWidth={2.5} />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="side-section release-section">
          <div className="side-section-title"><FlaskConical size={15} /> Releases</div>
          {releases.length === 0 ? (
            <p className="side-empty">Add a case to start a release</p>
          ) : (
            releases.map((release) => (
              <button
                className={`side-sub-link ${screen === "cases" && releaseFilter === release ? "selected" : ""}`}
                key={release}
                onClick={() => openCasesWith("all", release)}
              >
                <span className="release-glyph">#</span>
                <span className="truncate">{release}</span>
                <span className="side-count">
                  {cases.filter((testCase) => testCase.release === release).length}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="sidebar-spacer" />
        <div className="sidebar-tip">
          <span className="tip-icon"><Sparkles size={16} /></span>
          <p><strong>Little steps, big confidence.</strong><br />Keep your checks clear and simple.</p>
        </div>
        <button className="side-link signout-link" onClick={() => void signOut()}>
          <LogOut size={17} />
          <span>Sign out</span>
        </button>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <nav className="view-tabs" aria-label="Views">
            <button
              className={`view-tab ${screen === "dashboard" ? "active" : ""}`}
              onClick={() => goToScreen("dashboard")}
            >
              <LayoutDashboard size={17} /> Dashboard
            </button>
            <button
              className={`view-tab ${screen === "cases" ? "active" : ""}`}
              onClick={() => openCasesWith("all", "all")}
            >
              <ClipboardList size={17} /> Test cases
              <span className="tab-count">{cases.length}</span>
            </button>
          </nav>
          <div className="topbar-right">
            <span className="shared-pill"><ShieldCheck size={14} /> Shared with your team</span>
            <span className="avatar">T</span>
          </div>
        </header>

        {pageError && (
          <div className="content error-content">
            <div className="error-banner" role="alert">
              <CircleHelp size={17} /> {pageError}
              <button aria-label="Dismiss message" onClick={() => setPageError("")}><X size={16} /></button>
            </div>
          </div>
        )}

        {screen === "dashboard" ? (
          <div className="content">
            <div className="welcome-row">
              <div>
                <div className="eyebrow"><Sparkles size={14} /> YOUR TEAM'S HAPPY PLACE FOR TESTING</div>
                <h1>Dashboard</h1>
                <p className="page-subtitle">A quick look at how your checks are doing.</p>
              </div>
              <div className="welcome-actions">
                <button className="quiet-button" onClick={() => openCasesWith("all", "all")}>
                  <ClipboardList size={17} /> View test cases
                </button>
                <button className="primary-button add-button" onClick={() => openAddCase()}>
                  <Plus size={18} strokeWidth={2.5} /> Add a test case
                </button>
              </div>
            </div>

            <section className="stats-grid" aria-label="Test case overview">
              <StatCard label="All checks" value={stats.total} icon={<ClipboardCheck size={18} />} tone="violet" />
              <StatCard label="Passed" value={stats.passed} icon={<CheckCircle2 size={18} />} tone="green" />
              <StatCard label="Need a run" value={stats.toRun} icon={<ArrowDownUp size={18} />} tone="amber" />
              <StatCard label="Need a fix" value={stats.failed} icon={<XCircle size={18} />} tone="rose" />
            </section>

            <section className="dashboard-grid" aria-label="Progress overview">
              <div className="dashboard-panel">
                <div className="panel-head"><h2>Progress at a glance</h2></div>
                <div className="progress-body">
                  <div
                    className="progress-pie"
                    role="img"
                    aria-label={`${stats.passed} passed, ${stats.toRun} not run, ${stats.failed} failed`}
                    style={{
                      background: stats.total
                        ? `conic-gradient(#f7f7f5 0 ${(stats.passed / stats.total) * 100}%, #e08d97 ${(stats.passed / stats.total) * 100}% ${((stats.passed + stats.failed) / stats.total) * 100}%, #4a4a4a ${((stats.passed + stats.failed) / stats.total) * 100}% 100%)`
                        : "#2b2b2b",
                    }}
                  />
                  <div className="progress-legend">
                    <div className="legend-row"><span className="legend-swatch passed" /><span>Passed</span><strong>{stats.passed}</strong></div>
                    <div className="legend-row"><span className="legend-swatch not-run" /><span>Not run</span><strong>{stats.toRun}</strong></div>
                    <div className="legend-row"><span className="legend-swatch failed" /><span>Failed</span><strong>{stats.failed}</strong></div>
                    <p className="panel-note">
                      {stats.total ? Math.round((stats.passed / stats.total) * 100) : 0}% of {stats.total} checks passed.
                    </p>
                  </div>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${stats.total ? (stats.passed / stats.total) * 100 : 0}%` }} />
                </div>
              </div>
              <div className="dashboard-panel">
                <div className="panel-head"><h2>By module</h2></div>
                {modules.length === 0 ? (
                  <p className="panel-note">Add a test case to see your modules here.</p>
                ) : (
                  <div className="module-breakdown">
                    {modules.map((module) => {
                      const moduleCases = cases.filter((testCase) => testCase.module === module);
                      const passed = moduleCases.filter((testCase) => testCase.status === "passed").length;
                      return (
                        <button key={module} className="breakdown-row" onClick={() => openCasesWith(module, "all")}>
                          <span className="truncate">{module}</span>
                          <span className="breakdown-bar"><span style={{ width: `${(passed / moduleCases.length) * 100}%` }} /></span>
                          <span className="breakdown-count">{passed}/{moduleCases.length}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            <section className="dashboard-panel recent-panel">
              <div className="panel-head">
                <h2>Recently added</h2>
                <button className="quiet-button" onClick={() => openCasesWith("all", "all")}>See all checks</button>
              </div>
              {cases.length === 0 ? (
                <p className="panel-note">Nothing here yet. Add your first check to get started.</p>
              ) : (
                <div className="recent-list">
                  {cases.slice(0, 5).map((testCase) => (
                    <button key={testCase.id} className="recent-row" onClick={() => openCasesWith("all", "all")}>
                      <span className={`status-dot ${testCase.status}`} />
                      <span className="truncate recent-title">{testCase.title}</span>
                      <span className="module-pill">{testCase.module}</span>
                      <span className="recent-status">{statusLabels[testCase.status]}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
            <footer className="page-footer">
              Made for curious minds <span>✳</span> Your whole team, one nest.
            </footer>
          </div>
        ) : (
          <div className="content">
            <div className="welcome-row cases-welcome">
              <div>
                <div className="eyebrow"><Sparkles size={14} /> YOUR TEAM'S HAPPY PLACE FOR TESTING</div>
                <h1>Test cases</h1>
              </div>
              <button
                className="primary-button add-button"
                onClick={() => openAddCase(moduleFilter !== "all" ? moduleFilter : "", releaseFilter !== "all" ? releaseFilter : "")}
              >
                <Plus size={18} strokeWidth={2.5} /> Add a test case
              </button>
            </div>

            <section className="case-section">
            <div className="section-heading">
              <div>
                <h2>Your checks <span className="heading-count">{filteredCases.length}</span></h2>
                <p>Each one is a tiny promise your app should keep.</p>
              </div>
              <div className="section-actions">
                {moduleFilter !== "all" ? (
                  <button className="quiet-button module-quick-add" onClick={() => openQuickAdd(moduleFilter)}>
                    <CirclePlus size={17} /> Quick add to {moduleFilter}
                  </button>
                ) : (
                  <button className="quiet-button" onClick={() => openQuickAdd()}>
                    <CirclePlus size={17} /> Quick add
                  </button>
                )}
                <button className="quiet-button" onClick={() => openAddCase(moduleFilter !== "all" ? moduleFilter : "", releaseFilter !== "all" ? releaseFilter : "")}>
                  Full form
                </button>
              </div>
            </div>

            <div className="filter-bar">
              <label className="search-box">
                <Search size={17} />
                <input
                  aria-label="Search test cases"
                  placeholder="Search your checks..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search && <button aria-label="Clear search" onClick={() => setSearch("")}><X size={15} /></button>}
              </label>
              <Dropdown
                className="filter-select"
                label="Module"
                value={moduleFilter}
                options={[
                  { value: "all", label: "Every module" },
                  ...modules.map((module) => ({ value: module, label: module })),
                ]}
                onChange={setModuleFilter}
              />
              <Dropdown
                className="filter-select"
                label="Release"
                value={releaseFilter}
                options={[
                  { value: "all", label: "Every release" },
                  ...releases.map((release) => ({ value: release, label: release })),
                ]}
                onChange={setReleaseFilter}
              />
              <Dropdown
                className="status-filter"
                label="Result"
                value={statusFilter}
                options={[
                  { value: "all", label: "Every result" },
                  { value: "not-run", label: "Not run" },
                  { value: "passed", label: "Passed" },
                  { value: "failed", label: "Failed" },
                ]}
                onChange={(value) => setStatusFilter(value as StatusFilter)}
              />
            </div>

            {quickAdd && (
              <QuickAddCase
                key={`${prefill.module}::${prefill.release}::${quickAdd ? "open" : "closed"}`}
                modules={modules}
                releases={releases}
                defaultModule={prefill.module}
                defaultRelease={prefill.release}
                onCancel={() => setQuickAdd(false)}
                onSave={async (input) => {
                  await saveCase(input);
                }}
              />
            )}

            {loading ? (
              <div className="list-loading">Gathering your test cases…</div>
            ) : filteredCases.length === 0 ? (
              <EmptyState
                hasCases={cases.length > 0}
                onAdd={() => openQuickAdd(moduleFilter !== "all" ? moduleFilter : "")}
                onClear={() => {
                  setSearch("");
                  setModuleFilter("all");
                  setReleaseFilter("all");
                  setStatusFilter("all");
                }}
              />
            ) : (
              <div className="case-list">
                {filteredCases.map((testCase) => (
                  <CaseCard
                    key={testCase.id}
                    testCase={testCase}
                    onStatusChange={(status) => void updateStatus(testCase, status)}
                    onEdit={() => setEditingCase(testCase)}
                    onDelete={() => void deleteCase(testCase)}
                  />
                ))}
              </div>
            )}
            </section>
            <button
              className="fab-add"
              aria-label={moduleFilter !== "all" ? `Add a test case to ${moduleFilter}` : "Add a test case"}
              title={moduleFilter !== "all" ? `Quick add to ${moduleFilter}` : "Quick add a test case"}
              onClick={() => {
                openQuickAdd(moduleFilter !== "all" ? moduleFilter : "");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <Plus size={20} strokeWidth={2.5} />
              <span>{moduleFilter !== "all" ? `Add to ${moduleFilter}` : "Add case"}</span>
            </button>
            <footer className="page-footer">
              Made for curious minds <span>✳</span> Your whole team, one nest.
            </footer>
          </div>
        )}
      </main>

      {(isAddingCase || editingCase) && (
        <CaseFormModal
          key={editingCase?.id ?? `new-${prefill.module}-${prefill.release}`}
          testCase={editingCase}
          prefill={prefill}
          modules={modules}
          releases={releases}
          onClose={() => {
            setIsAddingCase(false);
            setEditingCase(null);
          }}
          onSave={(input) => saveCase(input, editingCase?.id)}
        />
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: "violet" | "green" | "amber" | "rose";
}) {
  return (
    <div className="stat-card">
      <span className={`stat-icon ${tone}`}>{icon}</span>
      <div className="stat-copy"><span>{label}</span><strong>{value}</strong></div>
      <span className={`stat-mark ${tone}`} />
    </div>
  );
}

function Dropdown({
  className,
  label,
  value,
  options,
  onChange,
}: {
  className: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className={`${className} dropdown-wrap`} ref={wrapRef}>
      <button
        type="button"
        className={`dropdown-trigger ${open ? "open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Filter by ${label.toLowerCase()}`}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="truncate">{selected?.label ?? label}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="dropdown-menu" role="listbox" aria-label={label}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={`dropdown-option ${option.value === value ? "selected" : ""}`}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              <span className="truncate">{option.label}</span>
              {option.value === value && <Check size={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function EmptyState({
  hasCases,
  onAdd,
  onClear,
}: {
  hasCases: boolean;
  onAdd: () => void;
  onClear: () => void;
}) {
  return (
    <div className="empty-state">
      <div className="empty-illustration">
        <div className="empty-sun"><Sparkles size={19} /></div>
        <div className="empty-paper">
          <span /><span /><span />
          <div className="empty-check"><Check size={21} strokeWidth={3} /></div>
        </div>
        <span className="empty-orbit orbit-one" />
        <span className="empty-orbit orbit-two" />
      </div>
      {hasCases ? (
        <>
          <h3>No checks found</h3>
          <p>Try a different search or clear your filters to see all the checks.</p>
          <button className="quiet-button" onClick={onClear}>Clear filters</button>
        </>
      ) : (
        <>
          <h3>Your nest is ready!</h3>
          <p>Add your first check whenever you're ready.<br />Write it like you're explaining it to a friend.</p>
          <button className="primary-button empty-add-button" onClick={onAdd}>
            <Plus size={18} strokeWidth={2.5} /> Add your first test case
          </button>
        </>
      )}
      <div className="empty-hint"><Sparkles size={14} /> One simple check at a time.</div>
    </div>
  );
}

function CaseCard({
  testCase,
  onStatusChange,
  onEdit,
  onDelete,
}: {
  testCase: TestCase;
  onStatusChange: (status: CaseStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const steps = testCase.steps.split(/\r?\n/).map((step) => step.trim()).filter(Boolean);
  return (
    <article className="case-card">
      <div className="case-card-top">
        <div className="case-title-group">
          <span className={`case-check ${testCase.status}`}>
            {testCase.status === "passed" ? <Check size={15} /> : testCase.status === "failed" ? <X size={15} /> : <span />}
          </span>
          <div>
            <h3>{testCase.title}</h3>
            <div className="case-meta">
              <span className="module-pill">{testCase.module}</span>
              <span className="meta-dot">·</span>
              <span>{testCase.release}</span>
              <span className={`priority-tag ${testCase.priority}`}>{testCase.priority} priority</span>
            </div>
          </div>
        </div>
        <div className="case-actions">
          <Dropdown
            className={`result-select ${testCase.status}`}
            label={`Result for ${testCase.title}`}
            value={testCase.status}
            options={[
              { value: "not-run", label: "Not run" },
              { value: "passed", label: "Passed" },
              { value: "failed", label: "Failed" },
            ]}
            onChange={(value) => onStatusChange(value as CaseStatus)}
          />
          <button className="icon-button" aria-label={`Edit ${testCase.title}`} onClick={onEdit}><Pencil size={16} /></button>
          <button className="icon-button delete-button" aria-label={`Delete ${testCase.title}`} onClick={onDelete}><Trash2 size={16} /></button>
        </div>
      </div>
      <details className="case-details">
        <summary><span>See the steps</span><ChevronDown size={15} /></summary>
        <div className="case-detail-content">
          <div>
            <h4>What to do</h4>
            <ol>{steps.map((step, index) => <li key={`${index}-${step}`}>{step.replace(/^\d+[\s.)-]*/, "")}</li>)}</ol>
          </div>
          <div className="expected-box">
            <h4><CheckCircle2 size={15} /> What should happen</h4>
            <p>{testCase.expectedResult}</p>
          </div>
        </div>
      </details>
    </article>
  );
}

function QuickAddCase({
  modules,
  releases,
  defaultModule,
  defaultRelease,
  onCancel,
  onSave,
}: {
  modules: string[];
  releases: string[];
  defaultModule: string;
  defaultRelease: string;
  onCancel: () => void;
  onSave: (input: CaseInput) => Promise<void>;
}) {
  const [form, setForm] = useState<CaseInput>({
    title: "",
    module: defaultModule,
    release: defaultRelease,
    steps: "1. ",
    expectedResult: "",
    priority: "medium",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function update<K extends keyof CaseInput>(key: K, value: CaseInput[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(form);
      setForm((current) => ({ ...current, title: "", steps: "1. ", expectedResult: "" }));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save this test case.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="quick-add-card" onSubmit={(event) => void submit(event)}>
      <div className="quick-add-head">
        <div>
          <p className="quick-add-kicker">QUICK ADD</p>
          <h3>{form.module ? `Add a check to ${form.module}` : "Add a check fast"}</h3>
          <p>Just the basics. It saves to the selected module right away.</p>
        </div>
        <button type="button" className="icon-button" aria-label="Close quick add" onClick={onCancel}>
          <X size={17} />
        </button>
      </div>

      <div className="quick-add-grid">
        <label className="form-field quick-add-title">
          <span>What are we checking? <b>*</b></span>
          <input
            autoFocus
            maxLength={120}
            minLength={3}
            placeholder="Example: User can save profile changes"
            required
            value={form.title}
            onChange={(event) => update("title", event.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Module <b>*</b></span>
          <input
            list="quick-known-modules"
            maxLength={80}
            minLength={2}
            placeholder="Module name"
            required
            value={form.module}
            onChange={(event) => update("module", event.target.value)}
          />
          <datalist id="quick-known-modules">{modules.map((module) => <option key={module} value={module} />)}</datalist>
        </label>
        <label className="form-field">
          <span>Release <b>*</b></span>
          <input
            list="quick-known-releases"
            maxLength={40}
            placeholder="Release"
            required
            value={form.release}
            onChange={(event) => update("release", event.target.value)}
          />
          <datalist id="quick-known-releases">{releases.map((release) => <option key={release} value={release} />)}</datalist>
        </label>
      </div>

      <div className="quick-add-grid quick-add-grid-details">
        <label className="form-field">
          <span>Steps <b>*</b></span>
          <textarea
            maxLength={4000}
            minLength={3}
            placeholder={"1. Do this\n2. Check that"}
            required
            rows={2}
            value={form.steps}
            onChange={(event) => update("steps", event.target.value)}
          />
        </label>
        <label className="form-field">
          <span>What should happen? <b>*</b></span>
          <textarea
            maxLength={2000}
            minLength={3}
            placeholder="Expected result"
            required
            rows={2}
            value={form.expectedResult}
            onChange={(event) => update("expectedResult", event.target.value)}
          />
        </label>
      </div>

      {error && <div className="form-error" role="alert">{error}</div>}

      <div className="quick-add-footer">
        <span className="quick-add-note">Saved cases go straight into the list.</span>
        <div className="quick-add-actions">
          <button type="button" className="secondary-button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="primary-button" disabled={saving}>
            {saving ? "Saving..." : <><Plus size={16} /> Add case</>}
          </button>
        </div>
      </div>
    </form>
  );
}

function CaseFormModal({
  testCase,
  prefill,
  modules,
  releases,
  onClose,
  onSave,
}: {
  testCase: TestCase | null;
  prefill: { module: string; release: string };
  modules: string[];
  releases: string[];
  onClose: () => void;
  onSave: (input: CaseInput) => Promise<void>;
}) {
  const [form, setForm] = useState<CaseInput>(
    testCase
      ? {
          title: testCase.title,
          module: testCase.module,
          release: testCase.release,
          steps: testCase.steps,
          expectedResult: testCase.expectedResult,
          priority: testCase.priority,
        }
      : { ...emptyMessage, module: prefill.module, release: prefill.release },
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function update<K extends keyof CaseInput>(key: K, value: CaseInput[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(form);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save this test case.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="case-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-heading">
          <div className="modal-icon"><ClipboardCheck size={19} /></div>
          <div>
            <p className="modal-eyebrow">
              {testCase ? "MAKE IT JUST RIGHT" : prefill.module ? `ADD TO ${prefill.module.toUpperCase()}` : "ADD A NEW CHECK"}
            </p>
            <h2 id="modal-title">{testCase ? "Edit your test case" : "What should we check?"}</h2>
          </div>
          <button className="icon-button modal-close" aria-label="Close" onClick={onClose}><X size={19} /></button>
        </div>
        <p className="modal-intro">
          {prefill.module && !testCase
            ? `Adding to ${prefill.module} — module and release are already filled in for you.`
            : "Keep it simple. Imagine you're telling a teammate what to try."}
        </p>
        <form onSubmit={(event) => void submit(event)} className="case-form">
          <label className="form-field">
            <span>What are we checking? <b>*</b></span>
            <input
              autoFocus
              maxLength={120}
              minLength={3}
              placeholder="Example: A new user can sign in"
              required
              value={form.title}
              onChange={(event) => update("title", event.target.value)}
            />
            <small>Use a short sentence that says what should work.</small>
          </label>

          <div className="form-row">
            <label className="form-field">
              <span>Module <b>*</b></span>
              <input
                list="known-modules"
                maxLength={80}
                minLength={2}
                placeholder="Example: Sign in"
                required
                value={form.module}
                onChange={(event) => update("module", event.target.value)}
              />
              <datalist id="known-modules">{modules.map((module) => <option key={module} value={module} />)}</datalist>
            </label>
            <label className="form-field">
              <span>Release <b>*</b></span>
              <input
                list="known-releases"
                maxLength={40}
                placeholder="Example: 2.4.0"
                required
                value={form.release}
                onChange={(event) => update("release", event.target.value)}
              />
              <datalist id="known-releases">{releases.map((release) => <option key={release} value={release} />)}</datalist>
            </label>
          </div>

          <div className="form-row form-row-details">
            <label className="form-field">
              <span>What should I do? <b>*</b></span>
              <textarea
                maxLength={4000}
                minLength={3}
                placeholder={"1. Open the sign in page\n2. Enter a valid email and password\n3. Select Sign in"}
                required
                rows={3}
                value={form.steps}
                onChange={(event) => update("steps", event.target.value)}
              />
              <small>One step per line. Keep it simple.</small>
            </label>

            <label className="form-field">
              <span>What should happen? <b>*</b></span>
              <textarea
                maxLength={2000}
                minLength={3}
                placeholder="Example: The home page opens and shows the user's name."
                required
                rows={3}
                value={form.expectedResult}
                onChange={(event) => update("expectedResult", event.target.value)}
              />
              <small>Describe the result you expect to see.</small>
            </label>
          </div>

          <div className="form-field priority-field">
            <span>How important is this check?</span>
            <Dropdown
              className="form-dropdown"
              label="priority"
              value={form.priority}
              options={[
                { value: "low", label: "A nice-to-have" },
                { value: "medium", label: "Important" },
                { value: "high", label: "Super important" },
              ]}
              onChange={(value) => update("priority", value as CaseInput["priority"])}
            />
          </div>

          {error && <div className="form-error" role="alert">{error}</div>}
          <div className="modal-footer">
            <span><b>*</b> means we need this to save.</span>
            <div>
              <button className="secondary-button" type="button" onClick={onClose}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving}>
                {saving ? "Saving…" : testCase ? "Save changes" : <><Plus size={17} /> Save test case</>}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}

function LoginScreen({ error, onSignIn }: { error: string; onSignIn: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    await onSignIn(password);
    setLoading(false);
  }

  return (
    <main className="login-screen">
      <div className="login-decoration decoration-a" />
      <div className="login-decoration decoration-b" />
      <div className="login-card">
        <a className="brand login-brand" href="/">
          <span className="brand-mark"><Check size={20} strokeWidth={3} /></span>
          <span>TestNest<span className="brand-period">.</span></span>
        </a>
        <div className="login-art">
          <div className="login-art-circle"><ClipboardCheck size={39} strokeWidth={1.6} /></div>
          <span className="login-spark spark-a"><Sparkles size={18} /></span>
          <span className="login-spark spark-b"><Check size={15} /></span>
        </div>
        <p className="login-eyebrow">HELLO, BRITE TEAM!</p>
        <h1>Welcome to your nest.</h1>
        <p className="login-copy">Small checks. Big difference.</p>
        <form onSubmit={(event) => void submit(event)} className="login-form">
          <label htmlFor="team-password">Team password</label>
          <div className="password-field">
            <input
              autoComplete="current-password"
              id="team-password"
              minLength={1}
              placeholder="Enter your team's password"
              required
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="password-toggle"
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button className="primary-button login-submit" type="submit" disabled={loading}>
            {loading ? "Opening your nest…" : <>Come on in <span>→</span></>}
          </button>
        </form>
        <div className="login-security"><ShieldCheck size={15} /> A private space, just for your team.</div>
      </div>
      <p className="login-footer">Made for teams who care about the details <span>✳</span></p>
    </main>
  );
}

export default App;
