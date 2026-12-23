# show.imeatsack.com — repository instructions

**Domain:** show.imeatsack.com

Greenfield Next.js App Router project. TypeScript, Tailwind, pnpm. Merge gates live in `.engineering/config.yaml`.

## Commands

```bash
pnpm env         # Write .env.local from the Development item
pnpm dev         # Dev server (reads .env.local)
pnpm dev:op      # Dev server with Development secrets in-process, nothing on disk
pnpm env:vercel preview|production  # Push that item to the matching Vercel env
pnpm typecheck   # TypeScript
pnpm lint        # ESLint
pnpm test        # Vitest
pnpm build       # Production build
```

1Password holds three items in the **Agents** vault (`mep374l3cpdtzwibf5fswsimbi`, override with `OP_VAULT`): `kurrh2l5nm5jd2ajqchctrls4q`, `iwuprml52wmzuvgq4eg37pzrly`, and `gzow46cckd6yenaplpsv3mre6y`. Same field names, different values. Local commands use the Development item only. Preview and Production are pushed to Vercel; they are not for a laptop. Redis is not in 1Password: Vercel’s Upstash integration sets `KV_REST_API_*` itself. Never copy those values into 1Password or push them with `env:vercel`; that replaces the ones Vercel manages. Leave Redis and Development R2 empty to stay on in-memory stores. `.env.development.tpl`, `.env.preview.tpl`, and `.env.production.tpl` hold `op://` references only. `.env.example` is the empty placeholder. Never print `.env` contents, never commit secrets.

On Vercel, each environment needs Redis (set by the Upstash integration) and its own R2 bucket (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`) so shares survive across instances. `BLOB_READ_WRITE_TOKEN` remains a fallback if R2 is unset.

## What this is

An agent posts HTML, markdown, or a small static-site zip, and gets a show.imeatsack.com view link to share. The same create call also returns a manage link to replace or delete that share. Anyone with the view link sees the page itself. Shares expire. Posting the view link to Slack or anywhere else is the calling agent’s job.

Always call the product **show.imeatsack.com** in user-facing copy. The agent tool is named `show.imeatsack.com`. View links are `https://s.imeatsack.com/s/…`. The product origin stays `https://show.imeatsack.com`. Add `s.imeatsack.com` on the Vercel project so that host reaches this app.

## Where things live

- `.engineering/config.yaml` is the contract calm-craft skills read — paths, gates, tickets. Re-run `engineering-setup` after the toolchain lands.
- Specs live in `specs/`. Format: `specs/README.md`. Start with `specs/sharing/pages/publishing.md` for the product, and `specs/site/discoverability.md` for SEO, Open Graph, sitemap, robots, and llms.txt.
- Conventions will live in `.engineering/conventions.yaml` once `conventions-decide` has been run. Do not invent a parallel rule list here.
- Calm Craft portable skills, references and assets come from the installed `calm-craft` tooling plugin. Invoke its `calm-craft:…` skills. Keep repository skills project-specific; repository settings live in `.engineering/config.yaml`.
- The showmeatsack skill is `skills/showmeatsack/SKILL.md` — **the single source of truth** (create → paste view link). Edit that file, then run `pnpm sync:skill`, which regenerates `.cursor/skills/showmeatsack/SKILL.md` and `src/lib/showmeatsack-skill.ts`. Never edit either generated file; `pnpm test` fails if they drift. The generated constant is what the site serves at `/skill.md` and what the MCP server sends as its `instructions`.
- Shared brand files (characters, voice, tokens, homepage shell) live in the `brand/` submodule ([meatsack-brand](https://github.com/garylesueur/meatsack-brand)). Run `pnpm sync:brand` after updating it. Never edit the generated copies; `pnpm test` fails if they drift.
- The repository root is an [Agent Plugin](https://agent-plugins.org/): `plugin.json`, `mcp.json`, and `skills/`. `.cursor-plugin/plugin.json` is the Cursor manifest so the clone can be added as an Open Plugin from this folder. `.mcp.json` is for [cursor.directory](https://cursor.directory/plugins/new) detection.
- Implementation plans and review reports go in `.plans/` and `.reports/` (gitignored).

## Secrets

If a `.env.example` exists, copy it to `.env.local`. Never print `.env` contents, never commit secrets, never paste secrets into a ticket or a spec.

## Repository operations

- Do not commit, push, create a branch, or open a pull request unless explicitly asked.
- Preserve unrelated user changes in a dirty worktree.
- Prefer non-destructive and non-interactive commands.
