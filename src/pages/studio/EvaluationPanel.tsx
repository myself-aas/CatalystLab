import { useState, type FormEvent } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  AgentProfileSummary, AgentSummary, EvaluationCaseResponse, EvaluationCaseResultSummary,
  EvaluationCasesResponse, EvaluationDatasetResponse, EvaluationDatasetsResponse,
  EvaluationRunResponse, EvaluationRunSummary, EvaluationResultsResponse,
  ProfileListResponse, ProfileVersionSummary, ProfileVersionsResponse,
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

  async function runEvaluation(): Promise<void> {
    if (!agentId || !datasetId || !profileVersionId) return;
    setBusyId('run-evaluation');
    setError('');
    try {
      const response = await workspaceMutation<EvaluationRunResponse>(
        `${AGENTS_KEY}/${encodeURIComponent(agentId)}/evaluation-runs`, 'POST', {
          datasetId,
          profileVersionId,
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

  const caseNameById = new Map(cases.map((evaluationCase) => [evaluationCase.id, evaluationCase.name]));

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
            </>
          )}
        </>
      )}
    </section>
  );
}
