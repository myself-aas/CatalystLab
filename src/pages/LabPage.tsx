import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import type { User as SupabaseUser } from '@supabase/auth-js';
import { LabIcon } from '../components/LabIcon';
import { usePageSEO } from '../components/common/SEOHead';
import { PUBLIC_ROUTES } from '../config/site';
import { isSupabaseConfigured } from '../lib/supabaseConfig';
import { BrandSplashMark } from '../components/BrandSplashMark';
import { LabAuthPanel } from './LabAuthPanel';
import { LabCapabilityOverview } from './LabCapabilityOverview';
import { labFetcher, labMutation } from './labApi';
import { isLabStarterTemplateId, LAB_STARTER_TEMPLATES, starterFilesForTemplate, type LabStarterTemplateId } from './labStarterTemplates';
import { exportProjectArchive, importProjectArchive, validateArchiveReferenceUrl } from './projectArchive';
import { remixProject } from './labGallery';
import { openedFromProjects, PROJECTS_ORIGIN_STATE } from './labNavigation';
import type { LabProject, LabProjectSummary } from './labTypes';
import { clearProjectDraft, useProjectAutosave } from './useProjectAutosave';
import './lab.css';

interface ProjectsResponse { projects: LabProjectSummary[] }
interface ProjectResponse { project: LabProject }

const LabWorkspace = lazy(() => import('./LabWorkspace').then((module) => ({ default: module.LabWorkspace })));

export function LabPage() {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const { projectId } = useParams();
  const returnToProjects = useCallback(() => {
    if (openedFromProjects(state)) navigate(-1);
    else navigate('/lab', { replace: true });
  }, [navigate, state]);
  const supabaseEnabled = isSupabaseConfigured();
  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [supabaseReady, setSupabaseReady] = useState(!supabaseEnabled);
  useEffect(() => {
    if (!supabaseEnabled) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('../lib/supabase')
      .then(({ subscribeSupabaseAuth }) => {
        let settled = false;
        const stop = subscribeSupabaseAuth((user) => {
          if (active) setSupabaseUser(user);
          // Mark ready only after the first auth state arrives, so a
          // restored session never flashes the sign-in panel.
          if (!settled && active) {
            settled = true;
            setSupabaseReady(true);
          }
        });
        if (active) {
          unsubscribe = stop;
        } else {
          stop();
        }
      })
      .catch(() => {
        if (active) setSupabaseReady(true);
      });
    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [supabaseEnabled]);
  const signedIn = supabaseUser !== null;
  const owner = supabaseUser?.id;
  const { data: projectList, error: listError, isLoading: listLoading, mutate: mutateList } = useSWR<ProjectsResponse>(
    owner ? ['/api/lab/projects', owner] as const : null,
    ([url]) => labFetcher<ProjectsResponse>(url),
  );
  const { data: selectedResponse, error: projectError, isLoading: projectLoading, mutate: mutateProject } = useSWR<ProjectResponse>(
    owner && projectId ? [`/api/lab/projects/${encodeURIComponent(projectId)}`, owner] as const : null,
    ([url]) => labFetcher<ProjectResponse>(url),
  );
  const publicHome = pathname === '/' && !signedIn;
  usePageSEO({
    title: publicHome ? PUBLIC_ROUTES[0].title : 'Workspace',
    pageTitle: publicHome ? PUBLIC_ROUTES[0].title : undefined,
    description: publicHome ? PUBLIC_ROUTES[0].description : 'Private account workspace for CatalystLab projects.',
    canonicalPath: publicHome ? '/' : '/lab',
    robots: publicHome ? 'index, follow' : 'noindex, nofollow',
  });

  const [pageError, setPageError] = useState('');
  const [creating, setCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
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
  const project = selectedResponse?.project;

  const createProject = useCallback(async (brief = '', templateId: LabStarterTemplateId = pendingTemplateId) => {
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
      navigate(`/lab/${encodeURIComponent(response.project.id)}`, { state: PROJECTS_ORIGIN_STATE });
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

  async function deleteProject(id: string) {
    setDeletingId(id);
    setPageError('');
    try {
      await labMutation<void>(`/api/lab/projects/${encodeURIComponent(id)}`, 'DELETE');
      if (owner) clearProjectDraft(owner, id);
      await mutateList();
      setConfirmDeleteId(null);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Project could not be deleted.');
    } finally {
      setDeletingId(null);
    }
  }

  async function importArchive(file: File | undefined) {
    if (!file) return;
    setCreating(true);
    setPageError('');
    try {
      const projectData = await importProjectArchive(file);
      const response = await labMutation<ProjectResponse>('/api/lab/projects', 'POST', { ...projectData, source: 'import' });
      await mutateList();
      navigate(`/lab/${encodeURIComponent(response.project.id)}`, { state: PROJECTS_ORIGIN_STATE });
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
      navigate(`/lab/${encodeURIComponent(remix.id)}`, { state: PROJECTS_ORIGIN_STATE });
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
    if (supabaseEnabled && supabaseUser) {
      void import('../lib/supabase')
        .then(({ signOutSupabase }) => signOutSupabase())
        .catch(() => undefined);
    }
  }

  if (!supabaseReady) {
    return <div className="lab-loading" role="status"><BrandSplashMark /><p>Opening your workspace…</p></div>;
  }

  if (!supabaseUser) return <LabAuthPanel returnTo={projectId ? `/lab/${encodeURIComponent(projectId)}` : '/lab'} />;

  if (projectId) {
    if (projectLoading) return <div className="lab-loading" role="status"><h1 className="sr-only">Project workspace</h1><BrandSplashMark /><p>Loading project…</p></div>;
    if (!project) {
      return (
        <div className="lab-loading lab-loading-error">
          <h1 className="sr-only">Project workspace</h1>
          <p role="alert">{projectError instanceof Error ? projectError.message : 'Project not found or unavailable.'}</p>
          <button type="button" className="lab-button-link" onClick={returnToProjects}>Back to projects</button>
        </div>
      );
    }
    return (
      <Suspense fallback={<div className="lab-loading" role="status"><p>Opening the editor…</p></div>}>
        <ProjectEditor
          key={`${owner}:${project.id}`}
          owner={supabaseUser.id}
          project={project}
          onSaved={() => void mutateList()}
          onReload={() => void mutateProject()}
          onClose={returnToProjects}
        />
      </Suspense>
    );
  }

  const projects = projectList?.projects ?? [];
  return (
    <div className="lab-home">
      <header className="lab-home-header">
        <Link className="lab-brand" to="/lab">
          <span className="lab-brand-mark"><img src="/brand/clab-logo-concept-3-icon-mono.svg" alt="" width={20} height={20} /></span>
          <span><strong>clab</strong>{' '}<small>BUILD SPACE</small></span>
        </Link>
        <div className="lab-home-user">
          <span>{[supabaseUser.user_metadata?.full_name, supabaseUser.user_metadata?.name, supabaseUser.user_metadata?.display_name, supabaseUser.email].find((value): value is string => typeof value === 'string' && value.trim().length > 0) ?? 'Signed in'}</span>
          <md-outlined-button onclick={handleSignOut}>Sign out</md-outlined-button>
        </div>
      </header>
      <section className="lab-home-content">
        <div className="lab-home-intro">
          <div>
            <p className="kicker kicker--amber">Your creative workbench</p>
            <h1 className="type-heading-1">Make something<br />worth keeping.</h1>
            <p className="lede">Start with a React canvas. Edit code, select elements in the preview, and your work saves as you go.</p>
            <a className="lab-projects-jump" href="#lab-projects">Jump to your projects <LabIcon name="arrow_forward" /></a>
          </div>
          <div className="lab-home-visual" aria-hidden="true"><span className="lab-visual-orbit lab-visual-orbit--one" /><span className="lab-visual-orbit lab-visual-orbit--two" /><span className="lab-visual-dot" /><span className="lab-visual-caption">IDEAS → INTERFACES</span></div>
        </div>

        <LabCapabilityOverview />

        <section className="lab-template-gallery" aria-label="Starter gallery">
          <div className="lab-template-gallery-heading"><div><h2 className="type-heading-2">Start from a starter</h2><p>Each choice opens a private, editable copy.</p></div></div>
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
          <div><h2 id="lab-projects" className="type-heading-2" tabIndex={-1}>Your projects</h2><span>{projects.length} saved</span></div>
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
              <article key={item.id} className="lab-project-card-shell lab-project-card-wrap">
                <Link className="lab-project-card" to={`/lab/${encodeURIComponent(item.id)}`} state={PROJECTS_ORIGIN_STATE}>
                  <span className="lab-project-card-art"><span className="lab-card-art-window"><span /><span /><span /><i /></span><span className="lab-project-card-framework">REACT / SANDPACK</span></span>
                  <span className="lab-project-card-info"><strong>{item.name}</strong><span>Edited {new Date(item.updatedAt).toLocaleDateString()}</span><LabIcon name="arrow_forward" /></span>
                </Link>
                <button type="button" className="lab-project-delete" aria-label={`Delete ${item.name}`} aria-expanded={confirmDeleteId === item.id} onClick={() => setConfirmDeleteId(item.id)}><LabIcon name="delete" /></button>
                <div className="lab-project-card-actions">
                  <button type="button" disabled={creating} onClick={() => void remixExistingProject(item.id)}><LabIcon name="copy" /> Remix</button>
                  <button type="button" disabled={creating} onClick={() => void exportExistingProject(item.id)}><LabIcon name="download" /> Export ZIP</button>
                </div>
                {confirmDeleteId === item.id && (
                  <div className="lab-project-delete-confirm" role="group" aria-label={`Confirm deletion of ${item.name}`}>
                    <span>Delete this project permanently?</span>
                    <div><button type="button" onClick={() => setConfirmDeleteId(null)}>Cancel</button><button type="button" disabled={deletingId === item.id} onClick={() => void deleteProject(item.id)}>{deletingId === item.id ? 'Deleting…' : 'Delete project'}</button></div>
                  </div>
                )}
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
          <div><span className="lab-roadmap-icon"><LabIcon name="hub" /></span><div><strong>One workbench. More frameworks ahead.</strong><p>React is live in Sandpack; Next.js and Angular adapters are planned next.</p></div></div>
          <span className="lab-roadmap-status">IN DEVELOPMENT</span>
        </section>
        <p className="lab-home-note">
          Private projects · Revisioned autosave · Sandboxed live preview · <Link to="/chat">Conversation demo</Link>
        </p>
        <p className="lab-home-legal"><Link to="/blog">Guides</Link><span aria-hidden="true">·</span><Link to="/about">About</Link><span aria-hidden="true">·</span><Link to="/contact">Contact</Link><span aria-hidden="true">·</span><Link to="/privacy">Privacy</Link><span aria-hidden="true">·</span><Link to="/terms">Terms</Link></p>
      </section>
    </div>
  );
}

function ProjectEditor({ owner, project, onSaved, onReload, onClose }: {
  owner: string;
  project: LabProject;
  onSaved: () => void;
  onReload: () => void;
  onClose: () => void;
}) {
  const autosave = useProjectAutosave(owner, project, onSaved);
  const [editorKey, setEditorKey] = useState(0);
  const [latestProject, setLatestProject] = useState<LabProject | null>(null);

  async function close() {
    if (await autosave.flush()) onClose();
  }

  async function discard() {
    const latest = await autosave.discard();
    if (!latest) return;
    setLatestProject(latest);
    setEditorKey((value) => value + 1);
    onReload();
  }

  return (
    <LabWorkspace
      key={editorKey}
      project={latestProject ?? project}
      initialSnapshot={editorKey ? null : autosave.initialSnapshot}
      saveStatus={autosave.status}
      saveError={autosave.error}
      conflict={autosave.conflict}
      onProjectChange={autosave.enqueue}
      beforeRestore={autosave.flush}
      getRevision={autosave.getRevision}
      onRetry={() => void autosave.retry()}
      onOverwrite={() => void autosave.overwrite()}
      onDiscard={() => void discard()}
      onLeave={onClose}
      onClose={() => void close()}
    />
  );
}
