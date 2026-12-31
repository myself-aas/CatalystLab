# Glossary

- **Build Space** — the authenticated CatalystLab workspace at `/` and `/lab`.
- **Framework adapter** — the boundary that describes a framework's starter files, runtime and preview capabilities. React + Vite is live; Next.js and Angular are planned.
- **Sandpack preview** — the isolated CodeSandbox runtime used to render React project code outside the CatalystLab origin and server.
- **Inspector** — the in-preview selection and property controls for marked starter elements. Supported changes patch CSS source.
- **Project revision** — the monotonically increasing version used to detect conflicting autosaves.
- **Owner scope** — the server-side rule that derives `userId` from the verified session and filters every project operation by that ID.
- **Agent** — a versioned workflow definition (an `AgentManifest`) owned by a workspace, created from a template or from scratch in the agent studio.
- **Manifest** — the single Zod-validated `AgentManifest` document that is the only source of truth for an agent; every edit is a `ManifestOp` applied to it.
- **Version** — an immutable published snapshot of a manifest (`agent_versions`); drafts stay editable, published versions never change.
- **Run** — one durable execution of a manifest (draft or published version) against the runtime; in Plan 01 every run is a simulation with mock tools and a stub model.
- **Approval** — a pending human decision recorded server-side before a consequential tool call or approval node proceeds; the runtime, not the graph, enforces it.
- **Workspace** — the tenancy boundary an agent belongs to; access is granted by a membership row (`owner`, `editor`, or `viewer`) for the verified user.
