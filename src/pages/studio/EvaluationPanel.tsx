import { useState, type FormEvent } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  AgentProfileSummary, AgentSummary, EvaluationCaseResponse, EvaluationCaseResultSummary,
  EvaluationCasesResponse, EvaluationComparisonResponse, EvaluationComparisonSummary,
  EvaluationDatasetResponse, EvaluationDatasetsResponse, EvaluationReviewDecision,
  EvaluationRunResponse, EvaluationRunSummary, EvaluationResultsResponse, EvaluationSuiteResponse,
  EvaluationSuitesResponse, ProfileListResponse, ProfileVersionSummary, ProfileVersionsResponse,
} from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';

interface AgentsResponse { ok: boolean; agents: AgentSummary[] }

const AGENTS_KEY = '/api/agents';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'This action could not be completed.';
}

function formatPassRate(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}

/**
 * Evaluation datasets, deterministic assertion runs against pinned
 * profile versions, and computed pass rates. Everything here is
 * simulation: metrics are computed server-side from stored run results
 * and labelled as such.
 */
export function EvaluationPanel() {
  const { mutate } = useSWRConfig();
  const { data: agentsData } = useSWR<AgentsResponse>(
    AGENTS_KEY, (url: string) => workspaceFetcher<AgentsResponse>(url),
  );
  const agents = agentsData?.agents ?? [];

  const [selectedAgentId, setSelectedAgentId] = useState('');
  const agentId = selectedAgentId || agents[0]?.id || '';
  const profilesKey = agentId ? `${AGENTS_KEY}/${encodeURIComponent(agentId)}/profiles` : null;
  const { data: profilesData } = useSWR<ProfileListResponse>(
    profilesKey, (url: string) => workspaceFetcher<ProfileListResponse>(url),
  );
  const profiles: AgentProfileSummary[] = profilesData?.profiles ?? [];

  const [selectedProfileId, setSelectedProfileId] = useState('');
  const profileId = selectedProfileId || profiles[0]?.id || '';
  const versionsKey = profileId
    ? `${AGENTS_KEY}/${encodeURIComponent(agentId)}/profiles/${encodeURIComponent(profileId)}/versions`
    : null;
  const { data: versionsData } = useSWR<ProfileVersionsResponse>(
    versionsKey, (url: string) => workspaceFetcher<ProfileVersionsResponse>(url),
  );
  const versions: ProfileVersionSummary[] = versionsData?.versions ?? [];

  const [selectedVersionId, setSelectedVersionId] = useState('');
  const profileVersionId = selectedVersionId || versions[0]?.id || '';

  const datasetsKey = agentId ? `${AGENTS_KEY}/${encodeURIComponent(agentId)}/evaluation-datasets` : null;
  const { data: datasetsData } = useSWR<EvaluationDatasetsResponse>(
    datasetsKey, (url: string) => workspaceFetcher<EvaluationDatasetsResponse>(url),
  );
  const datasets = datasetsData?.datasets ?? [];

  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const datasetId = selectedDatasetId || datasets[0]?.id || '';
  const casesKey = datasetId
    ? `${AGENTS_KEY}/${encodeURIComponent(agentId)}/evaluation-datasets/${encodeURIComponent(datasetId)}/cases`
    : null;
  const { data: casesData } = useSWR<EvaluationCasesResponse>(
    casesKey, (url: string) => workspaceFetcher<EvaluationCasesResponse>(url),
  );
  const cases = casesData?.cases ?? [];

  const [datasetName, setDatasetName] = useState('');
  const [caseName, setCaseName] = useState('');
  const [caseQuestion, setCaseQuestion] = useState('');
  const [caseContains, setCaseContains] = useState('');
  const [run, setRun] = useState<EvaluationRunSummary | null>(null);
  const [results, setResults] = useState<EvaluationCaseResultSummary[]>([]);

  // D10: suites bind datasets under one pass-rate threshold.
  const suitesKey = agentId ? `${AGENTS_KEY}/${encodeURIComponent(agentId)}/evaluation-suites` : null;
  const { data: suitesData } = useSWR<EvaluationSuitesResponse>(
    suitesKey, (url: string) => workspaceFetcher<EvaluationSuitesResponse>(url),
  );
  const suites = suitesData?.suites ?? [];
  const [suiteName, setSuiteName] = useState('');
  const [suiteThresholdPercent, setSuiteThresholdPercent] = useState('80');
  const [suiteDatasetIds, setSuiteDatasetIds] = useState<string[]>([]);
  const [selectedSuiteId, setSelectedSuiteId] = useState('');

  // D11: profile-version comparison + human review workflow.
  const [baselineVersionId, setBaselineVersionId] = useState('');
  const [candidateVersionId, setCandidateVersionId] = useState('');
  const [comparison, setComparison] = useState<EvaluationComparisonSummary | null>(null);
  const [reviewDecision, setReviewDecision] = useState<EvaluationReviewDecision>('accepted');
  const [reviewNote, setReviewNote] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function createDataset(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = datasetName.trim();
    if (!agentId || !trimmed) return;
    setBusyId('add-dataset');
    setError('');
    try {
      const created = await workspaceMutation<EvaluationDatasetResponse>(datasetsKey as string, 'POST', {
        name: trimmed,
      });
      setSelectedDatasetId(created.dataset.id);
      setDatasetName('');
      setRun(null);
      setResults([]);
      await mutate(datasetsKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function addCase(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmedName = caseName.trim();
    const trimmedQuestion = caseQuestion.trim();
    if (!casesKey || !trimmedName || !trimmedQuestion) return;
    setBusyId('add-case');
    setError('');
    try {
      const expectations: Record<string, unknown> = { statusIs: 'succeeded' };
      const contains = caseContains.trim();
      if (contains) expectations.outputContains = contains;
      await workspaceMutation<EvaluationCaseResponse>(casesKey, 'POST', {
        name: trimmedName,
        input: { question: trimmedQuestion },
        expectations,
      });
      setCaseName('');
      setCaseQuestion('');
      setCaseContains('');
      await mutate(casesKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  function toggleSuiteDataset(datasetRowId: string): void {
    setSuiteDatasetIds((current) => current.includes(datasetRowId)
      ? current.filter((rowId) => rowId !== datasetRowId)
      : [...current, datasetRowId]);
  }

  async function createSuite(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = suiteName.trim();
    const percent = Number(suiteThresholdPercent);
    if (!suitesKey || !trimmed || suiteDatasetIds.length === 0 || !Number.isFinite(percent)) return;
    setBusyId('add-suite');
    setError('');
    try {
      const created = await workspaceMutation<EvaluationSuiteResponse>(suitesKey, 'POST', {
        name: trimmed,
        passThreshold: Math.min(1, Math.max(0, percent / 100)),
        datasetIds: suiteDatasetIds,
      });
      setSelectedSuiteId(created.suite.id);
      setSuiteName('');
      setSuiteDatasetIds([]);
      await mutate(suitesKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteSuite(suiteId: string): Promise<void> {
    if (!suitesKey) return;
    setBusyId(`delete-suite-${suiteId}`);
    setError('');
    try {
      await workspaceMutation<EvaluationSuiteResponse>(
        `${suitesKey}/${encodeURIComponent(suiteId)}`, 'DELETE', {},
      );
      if (selectedSuiteId === suiteId) setSelectedSuiteId('');
      await mutate(suitesKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function runEvaluation(): Promise<void> {
    if (!agentId || !datasetId || !profileVersionId) return;
    setBusyId('run-evaluation');
    setError('');
    try {
      const response = await workspaceMutation<EvaluationRunResponse>(
        `${AGENTS_KEY}/${encodeURIComponent(agentId)}/evaluation-runs`, 'POST', {
          datasetId,
          profileVersionId,
          ...(selectedSuiteId ? { suiteId: selectedSuiteId } : {}),
        },
      );
      setRun(response.run);
      const resultsResponse = await workspaceFetcher<EvaluationResultsResponse>(
        `${AGENTS_KEY}/${encodeURIComponent(agentId)}/evaluation-runs/${encodeURIComponent(response.run.id)}/results`,
      );
      setResults(resultsResponse.results);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function compareVersions(): Promise<void> {
    if (!agentId || !datasetId || !baselineIdEffective || !candidateIdEffective) return;
    setBusyId('compare-evaluation');
    setError('');
    try {
      const response = await workspaceMutation<EvaluationComparisonResponse>(
        `${AGENTS_KEY}/${encodeURIComponent(agentId)}/evaluation-comparisons`, 'POST', {
          datasetId,
          baselineProfileVersionId: baselineIdEffective,
          candidateProfileVersionId: candidateIdEffective,
          ...(selectedSuiteId ? { suiteId: selectedSuiteId } : {}),
        },
      );
      setComparison(response.comparison);
      setReviewNote('');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function submitReview(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!agentId || !comparison) return;
    setBusyId('review-comparison');
    setError('');
    try {
      const response = await workspaceMutation<EvaluationComparisonResponse>(
        `${AGENTS_KEY}/${encodeURIComponent(agentId)}/evaluation-comparisons/${encodeURIComponent(comparison.id)}/review`,
        'POST',
        {
          decision: reviewDecision,
          ...(reviewNote.trim() ? { note: reviewNote.trim() } : {}),
        },
      );
      setComparison(response.comparison);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  const caseNameById = new Map(cases.map((evaluationCase) => [evaluationCase.id, evaluationCase.name]));
  const baselineIdEffective = baselineVersionId || versions[versions.length - 1]?.id || '';
  const candidateIdEffective = candidateVersionId || versions[versions.length - 2]?.id || baselineIdEffective;

  return (
    <section aria-label="Evaluation" className="studio-connections">
      <div className="studio-section-heading">
        <h2>Evaluation</h2>
        <p>
          <strong>Simulation runs against pinned profile versions.</strong>
          {' '}
          Datasets hold cases with deterministic expectations; pass rates are computed from the
          stored run results, never estimated. Publishing below a manifest pass-rate threshold is
          refused by the server gate.
        </p>
      </div>

      {error && <p className="studio-panel-error" role="alert">{error}</p>}

      {agents.length === 0 ? (
        <p className="studio-panel-note">No agents yet. Create an agent, publish it, and snapshot a profile version to evaluate.</p>
      ) : (
        <>
          <div className="studio-field">
            <label htmlFor="studio-eval-agent">Agent for evaluation</label>
            <select
              id="studio-eval-agent"
              value={agentId}
              onChange={(event) => {
                setSelectedAgentId(event.target.value);
                setSelectedProfileId('');
                setSelectedVersionId('');
                setSelectedDatasetId('');
                setRun(null);
                setResults([]);
                setSelectedSuiteId('');
                setComparison(null);
              }}
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name}</option>
              ))}
            </select>
          </div>

          <div className="studio-field">
            <label htmlFor="studio-eval-profile">Profile</label>
            <select
              id="studio-eval-profile"
              value={profileId}
              onChange={(event) => setSelectedProfileId(event.target.value)}
            >
              {profiles.length === 0 && <option value="">No profiles yet</option>}
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>{profile.name}</option>
              ))}
            </select>
          </div>

          <div className="studio-field">
            <label htmlFor="studio-eval-version">Profile version</label>
            <select
              id="studio-eval-version"
              value={profileVersionId}
              onChange={(event) => setSelectedVersionId(event.target.value)}
            >
              {versions.length === 0 && <option value="">No profile versions yet</option>}
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  {`v${version.version} · ${version.manifestDigest.slice(0, 8)}…`}
                </option>
              ))}
            </select>
          </div>

          <form className="studio-connections-form" onSubmit={(event) => { void createDataset(event); }}>
            <div className="studio-field">
              <label htmlFor="studio-eval-dataset-name">Dataset name</label>
              <input
                id="studio-eval-dataset-name"
                value={datasetName}
                onChange={(event) => setDatasetName(event.target.value)}
                placeholder="e.g. Regression suite"
              />
            </div>
            <button type="submit" disabled={busyId === 'add-dataset' || !datasetName.trim()}>
              Create dataset
            </button>
          </form>

          <div className="studio-field">
            <label htmlFor="studio-eval-dataset">Dataset</label>
            <select
              id="studio-eval-dataset"
              value={datasetId}
              onChange={(event) => { setSelectedDatasetId(event.target.value); setRun(null); setResults([]); }}
            >
              {datasets.length === 0 && <option value="">No datasets yet</option>}
              {datasets.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>{dataset.name}</option>
              ))}
            </select>
          </div>

          <form className="studio-connections-form" onSubmit={(event) => { void createSuite(event); }}>
            <div className="studio-field">
              <label htmlFor="studio-eval-suite-name">Suite name</label>
              <input
                id="studio-eval-suite-name"
                value={suiteName}
                onChange={(event) => setSuiteName(event.target.value)}
                placeholder="e.g. Release gate"
              />
            </div>
            <div className="studio-field">
              <label htmlFor="studio-eval-suite-threshold">Pass threshold (%)</label>
              <input
                id="studio-eval-suite-threshold"
                inputMode="decimal"
                value={suiteThresholdPercent}
                onChange={(event) => setSuiteThresholdPercent(event.target.value)}
              />
            </div>
            <fieldset className="studio-field">
              <legend>Datasets in suite</legend>
              {datasets.length === 0 && <p className="studio-panel-note">Create a dataset first.</p>}
              {datasets.map((dataset) => (
                <label key={dataset.id} className="studio-compare-toggle">
                  <input
                    type="checkbox"
                    checked={suiteDatasetIds.includes(dataset.id)}
                    onChange={() => toggleSuiteDataset(dataset.id)}
                  />
                  {dataset.name}
                </label>
              ))}
            </fieldset>
            <button
              type="submit"
              disabled={busyId === 'add-suite' || !suiteName.trim() || suiteDatasetIds.length === 0}
            >
              Create suite
            </button>
          </form>

          {suites.length > 0 && (
            <ul className="studio-connections-list">
              {suites.map((suite) => (
                <li key={suite.id} className="studio-connection-row">
                  <div className="studio-connection-main">
                    <p className="studio-connection-name">{suite.name}</p>
                    <p className="studio-connection-meta">
                      <span>{`Threshold ${formatPassRate(suite.passThreshold)} · ${suite.datasetIds.length} dataset${suite.datasetIds.length === 1 ? '' : 's'}`}</span>
                    </p>
                  </div>
                  <div className="studio-connection-actions">
                    <button
                      type="button"
                      disabled={busyId === `delete-suite-${suite.id}`}
                      onClick={() => { void deleteSuite(suite.id); }}
                    >
                      Delete suite
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="studio-field">
            <label htmlFor="studio-eval-suite">Active suite (optional)</label>
            <select
              id="studio-eval-suite"
              value={selectedSuiteId}
              onChange={(event) => { setSelectedSuiteId(event.target.value); setComparison(null); }}
            >
              <option value="">None — ad-hoc runs</option>
              {suites.map((suite) => (
                <option key={suite.id} value={suite.id}>
                  {`${suite.name} · ${formatPassRate(suite.passThreshold)}`}
                </option>
              ))}
            </select>
          </div>

          {datasetId && (
            <>
              {cases.length === 0 ? (
                <p className="studio-panel-note">No cases in this dataset yet.</p>
              ) : (
                <ul className="studio-connections-list">
                  {cases.map((evaluationCase) => (
                    <li key={evaluationCase.id} className="studio-connection-row">
                      <div className="studio-connection-main">
                        <p className="studio-connection-name">{evaluationCase.name}</p>
                        <p className="studio-connection-meta">
                          <span>{`input: ${Object.entries(evaluationCase.input).map(([k, v]) => `${k}=${v}`).join(', ')}`}</span>
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <form className="studio-connections-form" onSubmit={(event) => { void addCase(event); }}>
                <div className="studio-field">
                  <label htmlFor="studio-eval-case-name">Case name</label>
                  <input
                    id="studio-eval-case-name"
                    value={caseName}
                    onChange={(event) => setCaseName(event.target.value)}
                    placeholder="e.g. refund-question"
                  />
                </div>
                <div className="studio-field">
                  <label htmlFor="studio-eval-case-question">Case question</label>
                  <input
                    id="studio-eval-case-question"
                    value={caseQuestion}
                    onChange={(event) => setCaseQuestion(event.target.value)}
                    placeholder="e.g. How do refunds work?"
                  />
                </div>
                <div className="studio-field">
                  <label htmlFor="studio-eval-case-contains">Expected output contains</label>
                  <input
                    id="studio-eval-case-contains"
                    value={caseContains}
                    onChange={(event) => setCaseContains(event.target.value)}
                    placeholder="Optional expected substring"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyId === 'add-case' || !caseName.trim() || !caseQuestion.trim()}
                >
                  Add case
                </button>
              </form>

              <div className="studio-connection-actions">
                <button
                  type="button"
                  disabled={busyId === 'run-evaluation' || !profileVersionId}
                  onClick={() => { void runEvaluation(); }}
                >
                  Run evaluation
                </button>
              </div>

              {run && (
                <div aria-live="polite">
                  <p>
                    <strong>{`Pass rate: ${formatPassRate(run.passRate)}`}</strong>
                    {` (${run.passed} of ${run.total} passed)`}
                    {' · Simulation'}
                  </p>
                  {run.threshold !== null && (
                    <p>
                      {`Suite threshold: ${formatPassRate(run.threshold)} — `}
                      <strong>{run.thresholdMet ? 'met' : 'not met'}</strong>
                      {' (recorded at run time)'}
                    </p>
                  )}
                  {results.length > 0 && (
                    <ul className="studio-connections-list">
                      {results.map((result) => (
                        <li key={result.id} className="studio-connection-row">
                          <div className="studio-connection-main">
                            <p className="studio-connection-name">
                              {`${caseNameById.get(result.caseId) ?? result.caseId}: ${result.status}`}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="studio-field">
                <label htmlFor="studio-eval-baseline">Baseline version</label>
                <select
                  id="studio-eval-baseline"
                  value={baselineIdEffective}
                  onChange={(event) => setBaselineVersionId(event.target.value)}
                >
                  {versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      {`v${version.version} · ${version.manifestDigest.slice(0, 8)}…`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="studio-field">
                <label htmlFor="studio-eval-candidate">Candidate version</label>
                <select
                  id="studio-eval-candidate"
                  value={candidateIdEffective}
                  onChange={(event) => setCandidateVersionId(event.target.value)}
                >
                  {versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      {`v${version.version} · ${version.manifestDigest.slice(0, 8)}…`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="studio-connection-actions">
                <button
                  type="button"
                  disabled={busyId === 'compare-evaluation' || !baselineIdEffective || !candidateIdEffective}
                  onClick={() => { void compareVersions(); }}
                >
                  Compare versions
                </button>
              </div>

              {comparison && (
                <div aria-live="polite">
                  <p>
                    <strong>{`Verdict: ${comparison.verdict}`}</strong>
                    {` · baseline ${formatPassRate(comparison.metrics.baselinePassRate)} → candidate ${formatPassRate(comparison.metrics.candidatePassRate)} (${comparison.metrics.total} cases)`}
                  </p>
                  {comparison.metrics.threshold !== null && (
                    <p>
                      {`Suite threshold: ${formatPassRate(comparison.metrics.threshold)} — candidate `}
                      <strong>{comparison.metrics.candidateMeetsThreshold ? 'meets' : 'misses'} it</strong>
                    </p>
                  )}
                  {comparison.reviewDecision ? (
                    <p>
                      {`Reviewed: ${comparison.reviewDecision}`}
                      {comparison.reviewNote ? ` — ${comparison.reviewNote}` : ''}
                      {` · ${comparison.reviewedAt ? new Date(comparison.reviewedAt).toLocaleString() : ''}`}
                    </p>
                  ) : (
                    <p className="studio-panel-note">Not yet reviewed by a human.</p>
                  )}

                  <form className="studio-connections-form" onSubmit={(event) => { void submitReview(event); }}>
                    <div className="studio-field">
                      <label htmlFor="studio-eval-review-decision">Review decision</label>
                      <select
                        id="studio-eval-review-decision"
                        value={reviewDecision}
                        onChange={(event) => setReviewDecision(event.target.value as EvaluationReviewDecision)}
                      >
                        <option value="accepted">Accepted</option>
                        <option value="rejected">Rejected</option>
                        <option value="changes_requested">Changes requested</option>
                      </select>
                    </div>
                    <div className="studio-field">
                      <label htmlFor="studio-eval-review-note">Review note (optional)</label>
                      <input
                        id="studio-eval-review-note"
                        value={reviewNote}
                        onChange={(event) => setReviewNote(event.target.value)}
                        placeholder="Why this decision?"
                      />
                    </div>
                    <button type="submit" disabled={busyId === 'review-comparison'}>
                      Record review
                    </button>
                  </form>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
