import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import type { User as FirebaseUser } from 'firebase/auth';
import { LabIcon } from '../components/LabIcon';
import { isFirebaseConfigured } from '../lib/firebaseConfig';
import { BrandSplashMark } from '../components/BrandSplashMark';
import { LabAuthPanel } from './LabAuthPanel';
import { LabCapabilityOverview } from './LabCapabilityOverview';
import { labFetcher, labMutation } from './labApi';
import type { LabFiles } from './labTemplates';
import { isLabStarterTemplateId, LAB_STARTER_TEMPLATES, starterFilesForTemplate, type LabStarterTemplateId } from './labStarterTemplates';
import { exportProjectArchive, importProjectArchive, validateArchiveReferenceUrl } from './projectArchive';
import { remixProject } from './labGallery';
import type { LabProject, LabProjectSummary } from './labTypes';
import './lab.css';

interface ProjectsResponse { projects: LabProjectSummary[] }
interface ProjectResponse { project: LabProject }

type SaveStatus = 'saved' | 'saving' | 'error';

const LabWorkspace = lazy(() => import('./LabWorkspace').then((module) => ({ default: module.LabWorkspace })));

export function LabPage() {
  const navigate = useNavigate();
  const { projectId } = useParams();
  const firebaseEnabled = isFirebaseConfigured();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseReady, setFirebaseReady] = useState(!firebaseEnabled);
  useEffect(() => {
    if (!firebaseEnabled) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('../lib/firebase')
      .then(({ subscribeFirebaseAuth }) => {
        let settled = false;
        const stop = subscribeFirebaseAuth((user) => {
          setFirebaseUser(user);
          // Mark ready only after the first auth state arrives, so a
          // restored session never flashes the sign-in panel.
          if (!settled && active) {
            settled = true;
            setFirebaseReady(true);
          }
        });
        if (active) {
          unsubscribe = stop;
        } else {
          stop();
        }
      })
      .catch(() => {
        if (active) setFirebaseReady(true);
      });
    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [firebaseEnabled]);
  const signedIn = firebaseUser !== null;
  const { data: projectList, error: listError, isLoading: listLoading, mutate: mutateList } = useSWR<ProjectsResponse>(
    signedIn ? '/api/lab/projects' : null,
    labFetcher,
  );
  const { data: selectedResponse, error: projectError, isLoading: projectLoading } = useSWR<ProjectResponse>(
    signedIn && projectId ? `/api/lab/projects/${encodeURIComponent(projectId)}` : null,
    labFetcher,
  );
  useEffect(() => {
    const previousTitle = document.title;
    const robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const previousRobots = robotsMeta?.content;
    document.title = 'clab Lab — Build Space';
    if (robotsMeta) robotsMeta.content = 'noindex, nofollow';
    return () => {
      document.title = previousTitle;
      if (robotsMeta && previousRobots) robotsMeta.content = previousRobots;
    };
  }, []);

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [saveError, setSaveError] = useState('');
  const [pageError, setPageError] = useState('');
  const [creating, setCreating] = useState(false);
  const [pendingBrief, setPendingBrief] = useState(() => {
    try {
      return window.sessionStorage.getItem('clab.pendingBrief')?.trim() ?? '';
    } catch {
      return '';
    }
  });
  const [referenceDraft, setReferenceDraft] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [ownsReference, setOwnsReference] = useState(false);
  const [pendingTemplateId, setPendingTemplateId] = useState<LabStarterTemplateId>(() => {
    try {
      const stored = window.sessionStorage.getItem('clab.pendingTemplateId');
      return isLabStarterTemplateId(stored) ? stored : 'designer-portfolio';
    } catch {
      return 'designer-portfolio';
    }
  });
  const pendingBriefAutoStarted = useRef(false);
  const revisionRef = useRef(0);
  const pendingSave = useRef<{ files: LabFiles; name: string } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const project = selectedResponse?.project;

  useEffect(() => {
    if (project) revisionRef.current = project.revision;
  }, [project?.id, project?.revision]);

  const persistChanges = useCallback((files: LabFiles, name: string, restoredRevision?: number) => {
    if (restoredRevision !== undefined) {
      revisionRef.current = restoredRevision;
      setSaveStatus('saved');
      setSaveError('');
      void mutateList();
      return;
    }
    if (!projectId) return;
    pendingSave.current = { files, name };
    setSaveStatus('saving');
    setSaveError('');
    if (saveTimer.current) clearTimeout(saveTimer.current);

    saveTimer.current = setTimeout(async () => {
      if (saving.current) return;
      const snapshot = pendingSave.current;
      if (!snapshot) return;
      pendingSave.current = null;
      saving.current = true;

      try {
        const result = await labMutation<ProjectResponse>(`/api/lab/projects/${encodeURIComponent(projectId)}`, 'PUT', {
          ...snapshot,
          revision: revisionRef.current,
        });
        revisionRef.current = result.project.revision;
        setSaveStatus('saved');
        void mutateList();
      } catch (error) {
        setSaveStatus('error');
        setSaveError(error instanceof Error ? error.message : 'Changes could not be saved.');
      } finally {
        saving.current = false;
        if (pendingSave.current) {
          saveTimer.current = setTimeout(() => {
            const next = pendingSave.current;
            if (next) persistChanges(next.files, next.name);
          }, 0);
        }
      }
    }, 700);
  }, [mutateList, projectId]);

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
  }, []);

  const createProject = useCallback(async (brief = '', templateId = pendingTemplateId) => {
    setCreating(true);
    setPageError('');
    try {
      const starterFiles = starterFilesForTemplate(templateId);
      const normalizedBrief = brief.trim().slice(0, 1200);
      const template = LAB_STARTER_TEMPLATES.find((item) => item.id === templateId);
      const projectName = normalizedBrief
        ? normalizedBrief.split(/\s+/).slice(0, 5).join(' ').replace(/[.!?,;:]+$/, '').slice(0, 48)
        : template?.title ?? 'Untitled React app';
      const files = normalizedBrief
        ? { ...starterFiles, '/README.md': `# ${projectName}\n\n${normalizedBrief}\n\nThis ready-to-use starter is yours to edit and preview.` }
        : starterFiles;
      const response = await labMutation<ProjectResponse>('/api/lab/projects', 'POST', {
        name: projectName || 'Untitled React app',
        framework: 'react-vite',
        files,
      });
      try {
        window.sessionStorage.removeItem('clab.pendingBrief');
        window.sessionStorage.removeItem('clab.pendingTemplateId');
      } catch {
        // The project is already saved; storage cleanup is best-effort.
      }
      setPendingBrief('');
      await mutateList();
      navigate(`/lab/${response.project.id}`);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Project could not be created.');
    } finally {
      setCreating(false);
    }
  }, [mutateList, navigate, pendingTemplateId]);

  useEffect(() => {
    if (!signedIn || projectId || !pendingBrief || creating || pendingBriefAutoStarted.current) return;
    pendingBriefAutoStarted.current = true;
    void createProject(pendingBrief);
  }, [creating, createProject, pendingBrief, projectId, signedIn]);

  async function importArchive(file: File | undefined) {
    if (!file) return;
    setCreating(true);
    setPageError('');
    try {
      const projectData = await importProjectArchive(file);
      const response = await labMutation<ProjectResponse>('/api/lab/projects', 'POST', { ...projectData, source: 'import' });
      await mutateList();
      navigate(`/lab/${response.project.id}`);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Archive could not be imported.');
    } finally {
      setCreating(false);
    }
  }

  async function remixExistingProject(projectId: string) {
    setCreating(true);
    setPageError('');
    try {
      const remix = await remixProject(projectId);
      await mutateList();
      navigate(`/lab/${remix.id}`);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Project could not be remixed.');
    } finally {
      setCreating(false);
    }
  }

  async function exportExistingProject(projectId: string) {
    setPageError('');
    try {
      const response = await labFetcher<ProjectResponse>(`/api/lab/projects/${encodeURIComponent(projectId)}`);
      const archive = await exportProjectArchive(response.project);
      const objectUrl = URL.createObjectURL(archive);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${response.project.name.replace(/[^a-z0-9-_]+/gi, '-').slice(0, 48) || 'catalystlab-project'}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Project export failed.');
    }
  }

  function addReferenceLink() {
    setPageError('');
    if (!ownsReference) {
      setPageError('Confirm that you own or have permission to use this reference.');
      return;
    }
    try {
      setReferenceUrl(validateArchiveReferenceUrl(referenceDraft));
      setReferenceDraft('');
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Reference link is not allowed.');
    }
  }

  function handleSignOut() {
    // Keep Firebase unloaded when the deployment lacks required config.
    if (firebaseEnabled && firebaseUser) {
      void import('../lib/firebase')
        .then(({ signOutFirebase }) => signOutFirebase())
        .catch(() => undefined);
    }
  }

  if (!firebaseReady) {
    return <main className="lab-loading"><BrandSplashMark /><p>Opening your workspace…</p></main>;
  }

  if (!firebaseUser) return <LabAuthPanel />;

  if (projectId) {
    if (projectLoading) return <main className="lab-loading"><BrandSplashMark /><p>Loading project…</p></main>;
    if (!project) {
      return (
        <main className="lab-loading lab-loading-error">
          <p>{projectError instanceof Error ? projectError.message : 'Project not found or unavailable.'}</p>
          <button type="button" className="lab-button-link" onClick={() => navigate('/lab')}>Back to projects</button>
        </main>
      );
    }
    return (
      <Suspense fallback={<main className="lab-loading"><p>Opening the editor…</p></main>}>
        <LabWorkspace
          project={project}
          saveStatus={saveStatus}
          saveError={saveError}
          onProjectChange={persistChanges}
          onClose={() => navigate('/lab')}
        />
      </Suspense>
    );
  }

  const projects = projectList?.projects ?? [];
  return (
    <main className="lab-home">
      <header className="lab-home-header">
        <a className="lab-brand" href="/lab" aria-label="clab Lab home">
          <span className="lab-brand-mark"><img src="/brand/clab-logo-concept-3-icon-mono.svg" alt="" width={20} height={20} /></span>
          <span><strong>clab</strong><small>BUILD SPACE</small></span>
        </a>
        <div className="lab-home-user">
          <span>{firebaseUser?.displayName || firebaseUser?.email || 'Signed in'}</span>
          <md-outlined-button onclick={handleSignOut}>Sign out</md-outlined-button>
        </div>
      </header>
      <section className="lab-home-content">
        <div className="lab-home-intro">
          <div>
            <p className="kicker kicker--amber">Your creative workbench</p>
            <h1 className="h-1">Make something<br />worth keeping.</h1>
            <p className="lede">Start with a React canvas. Edit code, select elements in the preview, and your work saves as you go.</p>
          </div>
          <div className="lab-home-visual" aria-hidden="true"><span className="lab-visual-orbit lab-visual-orbit--one" /><span className="lab-visual-orbit lab-visual-orbit--two" /><span className="lab-visual-dot" /><span className="lab-visual-caption">IDEAS → INTERFACES</span></div>
        </div>

        <LabCapabilityOverview />

        <section className="lab-template-gallery" aria-label="Starter gallery">
          <div className="lab-template-gallery-heading"><div><h2 className="h-2">Start from a starter</h2><p>Each choice opens a private, editable copy.</p></div></div>
          <div className="lab-template-gallery-grid">
            {LAB_STARTER_TEMPLATES.map((template) => (
              <article key={template.id} className="lab-template-card">
                <span className="lab-template-card-kicker">REACT + VITE STARTER</span>
                <h3>{template.title}</h3><p>{template.description}</p>
                <button type="button" disabled={creating} onClick={() => { setPendingTemplateId(template.id); void createProject('', template.id); }}>Use this starter</button>
              </article>
            ))}
          </div>
        </section>

        <section className="lab-reference-section" aria-label="Website reference link">
          <div><h2>Use a website as a reference</h2><p>For designs you own or have permission to use. CatalystLab will not fetch or scrape it.</p></div>
          <div className="lab-reference-controls">
            <input type="url" aria-label="Reference website URL" placeholder="https://example.com" value={referenceDraft} onChange={(event) => setReferenceDraft(event.target.value)} />
            <label><input type="checkbox" checked={ownsReference} onChange={(event) => setOwnsReference(event.target.checked)} /> I own or have permission to use this reference</label>
            <button type="button" disabled={!referenceDraft.trim()} onClick={addReferenceLink}>Add reference</button>
          </div>
          {referenceUrl && <p className="lab-reference-confirmation">Reference ready for manual review: <a href={referenceUrl} target="_blank" rel="noreferrer noopener">{referenceUrl}</a> · read-only, not fetched</p>}
        </section>

        <div className="lab-projects-heading">
          <div><h2 className="h-2">Your projects</h2><span>{projects.length} saved</span></div>
          <div className="lab-project-actions">
            <label className={`lab-archive-import-button ${creating ? 'is-disabled' : ''}`}>
              Import ZIP
              <input type="file" accept=".zip,application/zip" disabled={creating} onChange={(event) => { void importArchive(event.target.files?.[0]); event.currentTarget.value = ''; }} />
            </label>
            <md-filled-button disabled={creating} onclick={() => void createProject()}>
              <LabIcon name="add" slot="icon" />{creating ? 'Creating…' : 'New React project'}
            </md-filled-button>
          </div>
        </div>

        {pageError && <p className="lab-home-error" role="alert">{pageError}</p>}
        {listLoading ? (
          <div className="lab-project-grid" aria-label="Loading projects"><div className="lab-project-skeleton" /><div className="lab-project-skeleton" /></div>
        ) : listError ? (
          <div className="lab-empty-state"><LabIcon name="cloud_off" /><h3>Projects aren&apos;t available yet</h3><p>{listError.message}</p></div>
        ) : projects.length ? (
          <div className="lab-project-grid">
            {projects.map((item) => (
              <article key={item.id} className="lab-project-card-shell">
                <button className="lab-project-card" type="button" onClick={() => navigate(`/lab/${item.id}`)}>
                  <span className="lab-project-card-art"><span className="lab-card-art-window"><span /><span /><span /><i /></span><span className="lab-project-card-framework">REACT / VITE</span></span>
                  <span className="lab-project-card-info"><strong>{item.name}</strong><span>Edited {new Date(item.updatedAt).toLocaleDateString()}</span><LabIcon name="arrow_forward" /></span>
                </button>
                <div className="lab-project-card-actions">
                  <button type="button" disabled={creating} onClick={() => void remixExistingProject(item.id)}><LabIcon name="copy" /> Remix</button>
                  <button type="button" disabled={creating} onClick={() => void exportExistingProject(item.id)}><LabIcon name="download" /> Export ZIP</button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="lab-empty-state">
            <span className="lab-empty-icon"><LabIcon name="deployed_code" /></span>
            <h3>A clean canvas is waiting.</h3>
            <p>Create your first React project to open the live editor and preview.</p>
            <md-filled-button disabled={creating} onclick={() => void createProject()}><LabIcon name="add" slot="icon" />Create your first project</md-filled-button>
          </div>
        )}

        <section className="lab-roadmap" aria-label="Framework support">
          <div><span className="lab-roadmap-icon"><LabIcon name="hub" /></span><div><strong>One workbench. More frameworks ahead.</strong><p>React + Vite is live first; Next.js and Angular adapters are planned next.</p></div></div>
          <span className="lab-roadmap-status">IN DEVELOPMENT</span>
        </section>
        <p className="lab-home-note">
          Private projects · Revisioned autosave · Sandboxed live preview · <Link to="/chat">Conversation view</Link>
        </p>
        <p className="lab-home-legal"><Link to="/privacy">Privacy</Link><span aria-hidden="true">·</span><Link to="/terms">Terms</Link></p>
      </section>
    </main>
  );
}
