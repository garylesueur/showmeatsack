---
id: site-discoverability
area: Site / Discoverability
status: implemented
---

# Site discoverability

Public pages tell search engines, answer engines, and agents what show.imeatsack.com is. View links stay private.

## Behaviours

### B1 — Home carries ordinary share metadata 🟢 implemented

The home page has a title, description, canonical URL, Open Graph tags, a large share image, and structured data naming show.imeatsack.com. Sharing the home URL in chat or on social media shows that card.

Browser tabs and phone home-screen bookmarks use the product’s Meatsack
character icon and its ask, show, or share badge. `public/plugin-icon.png` owns
the artwork; `pnpm sync:icons` exports the multi-size favicon, 32px PNG icon,
and 180px Apple touch icon. Builds regenerate these exports and tests check
that they match the source. Next.js supplies their metadata links.

### B2 — Crawlers get a sitemap and robots file 🟢 implemented

Crawlers can fetch a sitemap of the public documents (home, MCP page, markdown guide, skill, llms.txt). Robots allow those and steer crawlers away from the manage API. View links are handled by B6: kept out of search, still readable by anyone given one.

### B3 — Answer engines get a plain-text index 🟢 implemented

`/llms.txt` describes the product in short and lists the skill and the MCP/HTTP guide. Agents that look for that file can find the rest from it.

### B4 — Pasting the MCP URL yields a guide 🟢 implemented

Opening `https://show.imeatsack.com/mcp` in a browser shows a short HTML page with the MCP URL and links to the markdown guide and skill. Fetching that same URL as markdown (or with no HTML Accept), or fetching `/mcp.md`, returns a markdown API guide: what the product does, how to connect, the tool actions, curl, and the skill.

### B5 — The skill is on the site 🟢 implemented

`/skill.md` is the show.imeatsack.com skill: create, put the view link where the person will open it (this conversation, email, Slack, or anywhere else the agent can already send), replace or delete with the manage token. It matches the skill shipped for Cursor. An agent does not wait for the words "showmeatsack"; a bot acting on its own still publishes, then delivers `viewUrl` itself.

### B6 — View links are not for search, but are not hidden from agents 🟢 implemented

A view URL tells crawlers not to index it, and the sitemap does not list shares, so a share
never turns up in a search result. Nobody stumbles onto one: the only way to a share is
being given its link.

Being kept out of search is not the same as being unreadable. A share link somebody
deliberately hands to an agent can be fetched and read by that agent. Keeping shares out of
search is done with the instruction that means "do not index" — never by refusing the fetch,
which would break the ordinary act of passing someone a link. The viewed page is still the
uploaded HTML with the small viewer badge and update notice described in
[publishing a page](../sharing/pages/publishing.md), B22–B23.

### B7 — The repository is an Agent Plugin 🟢 implemented

The repository root is an Agent Plugin: a client that understands [Agent Plugins](https://agent-plugins.org/) can install it and get the hosted show.imeatsack.com MCP server plus the skill. `.cursor-plugin/plugin.json` is present so Cursor can add this clone as an Open Plugin from the local folder. The plugin skill instructions match `/skill.md`.

### B8 — Plugins share a Meatsack marketplace 🟢 implemented

The Meatsack marketplace lists ask.imeatsack.com, show.imeatsack.com, and
share.imeatsack.com as independently installable plugins. This product's plugin
ID is `showmeatsack`; its listing name and tool name remain **show.imeatsack.com**.
The product repository owns its manifest, skill, hosted MCP configuration, and
logo. The marketplace sync copies a minimal package from those sources.

The portable manifest carries OpenAI listing metadata and logo paths. Claude
Code and Cursor compatibility manifests use the same plugin ID and version.
The homepage leads with an **Install plugin** action to `/install`. The guide
shows this product’s character icon, app-specific steps and copyable commands for
Codex, Claude Code, and Cursor. Add the marketplace once per app, then choose
one or more plugins. Direct MCP setup remains available as a secondary option.
The install guide is linked from the footer and sitemap;
`/llms.txt`, `/mcp.md`, and the HTML MCP guide link to the marketplace. Each
plugin includes both the MCP connection and the same skill served at `/skill.md`.

Publication of `garylesueur/meatsack-marketplace` must precede deployment of the
website links. Public ChatGPT/Codex and Cursor directory submissions are a
separate release step.

### B20 — The I, Meatsack family is discoverable in text and metadata 🟢 implemented

The homepage advertises `/index.md` as its Markdown equivalent and `/llms.txt`
as its documentation index. `/llms-full.txt` combines the product overview and
current installation, skill and API documentation. These two text equivalents
have `noindex, follow` headers and a canonical link to the HTML homepage; they
are excluded from the sitemap. Public JSON-LD connects the product to the
I, Meatsack website and application suite. The social card names I, Meatsack,
the product and its canonical subdomain. Private session and share URLs stay
outside public discovery indexes.

## Rules (Invariants)

- Public copy always calls the product **show.imeatsack.com**. The tool is named `show.imeatsack.com`.
- View URLs (`/s/…`) are not in the sitemap and are not offered for indexing. A page on a
  [custom domain](../sharing/domains/custom-domains.md) may be indexed at that domain (B16 there).
- Keeping shares out of search never costs an agent the ability to read a link it was given.
  A share is kept unindexed, not unfetchable; secrecy comes from the link being unguessable,
  never from asking well-behaved fetchers to look away.
- POST to `/mcp` remains the MCP protocol. A documentation GET must not replace a request that is clearly the protocol (MCP version header, JSON, or event-stream Accept).
- The Agent Plugin skill body matches the published `/skill.md` skill.

## Decision Tables

| GET `/mcp` looks like | Response |
| --- | --- |
| Browser HTML Accept | Short HTML guide |
| `text/markdown`, `text/plain`, missing Accept, or `*/*` only | Markdown API guide |
| `mcp-protocol-version`, `application/json` without HTML, or `text/event-stream` | MCP protocol |

## User Flows

_None._

## Open Questions

_None._

## Future Considerations

- Per-share Open Graph cards if sharing a view link in Slack becomes common. A raw uploaded page is the page; a product card would be a different choice.
- A plain-text reading of a share, offered from the view link the way the MCP guide offers
  one. Considered and deliberately not built: an agent handed a link fetches that link and
  does not go looking for other formats, and the capable ones already reduce a page to text
  themselves, so a second format would mostly duplicate work the reader has already done.
  The cases that would genuinely benefit are a page whose content arrives by script, and a
  page so large that its styling crowds out its content. If it is built, it has to be
  announced in the skill and the guide and linked from the page itself — an alternative
  nobody is told about is an alternative nobody uses.

## Out of Scope

- Indexing or listing live shares.
- A marketing blog or docs site beyond these public files.
- Changing how create, view, replace, or delete work.
