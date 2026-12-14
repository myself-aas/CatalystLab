import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import type { User as FirebaseUser } from 'firebase/auth';
import { authClient } from '../lib/authClient';
import { LabIcon } from '../components/LabIcon';
import { LabAuthPanel } from './LabAuthPanel';
import { labFetcher, labMutation } from './labApi';
import { starterFilesFor } from './labFrameworks';
import type { LabFiles } from './labTemplates';
import type { LabProject, LabProjectSummary } from './labTypes';
import './lab.css';

interface ProjectsResponse { projects: LabProjectSummary[] }
interface ProjectResponse { project: LabProject }

type SaveStatus = 'saved' | 'saving' | 'error';

const LabWorkspace = lazy(() => import('./LabWorkspace').then((module) => ({ default: module.LabWorkspace })));

export function LabPage() {
  const navigate = useNavigate();
  const { projectId } = useParams();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const firebaseEnabled = Boolean(import.meta.env.VITE_FIREBASE_API_KEY);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseReady, setFirebaseReady] = useState(!firebaseEnabled);
  useEffect(() => {
    if (!firebaseEnabled) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('../lib/firebase')
      .then(({ subscribeFirebaseAuth }) => {
        const stop = subscribeFirebaseAuth(setFirebaseUser);
        if (active) {
          unsubscribe = stop;
          setFirebaseReady(true);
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
  const signedIn = Boolean(session?.user) || firebaseUser !== null;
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
  const revisionRef = useRef(0);
  const pendingSave = useRef<{ files: LabFiles; name: string } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const project = selectedResponse?.project;

  useEffect(() => {
    if (project) revisionRef.current = project.revision;
  }, [project?.id, project?.revision]);

  const persistChanges = useCallback((files: LabFiles, name: string) => {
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

  async function createProject() {
    setCreating(true);
    setPageError('');
    try {
      const starterFiles = starterFilesFor('react-vite');
      if (!starterFiles) throw new Error('The React starter is not available.');
      const response = await labMutation<ProjectResponse>('/api/lab/projects', 'POST', {
        name: 'Untitled React app',
        framework: 'react-vite',
        files: starterFiles,
      });
      await mutateList();
      navigate(`/lab/${response.project.id}`);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Project could not be created.');
    } finally {
      setCreating(false);
    }
  }

  function handleSignOut() {
    if (session?.user) void authClient.signOut();
    // The literal env guard lets builds without Firebase configuration drop
    // this import (and the Firebase chunk) entirely.
    if (import.meta.env.VITE_FIREBASE_API_KEY && firebaseUser) {
      void import('../lib/firebase')
        .then(({ signOutFirebase }) => signOutFirebase())
        .catch(() => undefined);
    }
  }

  if (sessionPending || !firebaseReady) {
    return <main className="lab-loading"><span className="lab-loading-mark"><LabIcon name="terminal" /></span><p>Opening your workspace…</p></main>;
  }

  if (!session?.user && !firebaseUser) return <LabAuthPanel />;

  if (projectId) {
    if (projectLoading) return <main className="lab-loading"><span className="lab-loading-mark"><LabIcon name="terminal" /></span><p>Loading project…</p></main>;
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
          <span>{session?.user?.name || session?.user?.email || firebaseUser?.displayName || firebaseUser?.email || 'Signed in'}</span>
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

        <div className="lab-projects-heading">
          <div><h2 className="h-2">Your projects</h2><span>{projects.length} saved</span></div>
          <md-filled-button disabled={creating} onclick={() => void createProject()}>
            <LabIcon name="add" slot="icon" />{creating ? 'Creating…' : 'New React project'}
          </md-filled-button>
        </div>

        {pageError && <p className="lab-home-error" role="alert">{pageError}</p>}
        {listLoading ? (
          <div className="lab-project-grid" aria-label="Loading projects"><div className="lab-project-skeleton" /><div className="lab-project-skeleton" /></div>
        ) : listError ? (
          <div className="lab-empty-state"><LabIcon name="cloud_off" /><h3>Projects aren&apos;t available yet</h3><p>{listError.message}</p></div>
        ) : projects.length ? (
          <div className="lab-project-grid">
            {projects.map((item) => (
              <button key={item.id} className="lab-project-card" type="button" onClick={() => navigate(`/lab/${item.id}`)}>
                <span className="lab-project-card-art"><span className="lab-card-art-window"><span /><span /><span /><i /></span><span className="lab-project-card-framework">REACT / VITE</span></span>
                <span className="lab-project-card-info"><strong>{item.name}</strong><span>Edited {new Date(item.updatedAt).toLocaleDateString()}</span><LabIcon name="arrow_forward" /></span>
              </button>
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
