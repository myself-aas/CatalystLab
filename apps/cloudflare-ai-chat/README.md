# CatalystLab Cloudflare AI Chat

An optional, isolated React Router 8 chat app for Cloudflare Workers AI. It does not change the main CatalystLab React/Vite runtime. The Worker serves the Vite-built single-page app and streams model output from the `AI` binding.

The model picker offers GLM 4.7 Flash (`@cf/zai-org/glm-4.7-flash`) by default and Llama 4 Scout (`@cf/meta/llama-4-scout-17b-16e-instruct`). The API validates the selected model, request size, message count, and per-message length before calling Workers AI. The UI keeps the full visible transcript but sends only the newest valid context within the Worker limits.

## Theme boundary

The standalone UI keeps its mint/navy theme. It shares semantic surface and foreground names (`--color-bench`, `--color-bench-raise`, `--color-bench-line`, `--color-mist`, `--color-mist-dim`) with the root workbench but defines its own values and mint accent (`--color-accent`, `--color-on-accent`). It does not import the root CSS bundle or change Worker/model behavior.

## Local development

```sh
npm ci
npm run dev
```

`npm run dev` builds the static client and starts `wrangler dev`. Authenticate Wrangler and enable Workers AI for your Cloudflare account before making chat requests. Inference usage may be billed according to your Cloudflare plan. The chat endpoint is public and unauthenticated; configure Cloudflare rate limiting or Access before using it with a production account.

## Workers Builds

Connect this repository under **Workers & Pages → Create application → Import a repository**, then set:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Root directory | `/apps/cloudflare-ai-chat` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

`wrangler.jsonc` names the Worker `catalystlab-ai-chat`, binds Workers AI as `env.AI`, and publishes the generated `dist/` assets. Keep the Worker name in Cloudflare consistent with the `name` value in this config. Enable preview deployments in Workers Builds if you want preview URLs for other branches.

## Custom domain

After the first successful deployment, open the Worker in Cloudflare and choose **Settings → Domains & Routes → Add → Custom Domain**. The domain must be an active Cloudflare zone on your account. Cloudflare creates the DNS record and provisions the certificate; use the exact hostname you want served (for example, `chat.example.com`). A hostname with an existing CNAME must have that CNAME removed before it can be attached.

The custom domain is intentionally configured in the Cloudflare dashboard rather than checked into source, so no account-specific hostname is committed here.
