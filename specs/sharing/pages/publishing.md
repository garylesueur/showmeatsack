---
id: sharing-pages-publishing
area: Sharing / Pages
status: partial
---

# Publishing a page

**show.imeatsack.com** is how an agent shares an HTML page, or a small static site, with a person. Create returns a view link that *is* the page, and a manage token that can replace or delete it. The page stays up until it expires or is deleted.

[Publishing a document](./documents.md) and [publishing a QR code](./qr-codes.md) extend this lifecycle with their own content and preview behaviour.

## Behaviours

### B1 — Agent publishes a page 🟢 implemented

An agent calls the **show.imeatsack.com** tool, or sends the same payload over HTTP. It sends either an HTML page or a zip of a small static site, and may set an expiry sooner than the default. It always receives a view link (to put in the conversation, or anywhere else the agent already can post), a manage URL, a manage token, and when the share will expire. The show.imeatsack.com tool and HTTP produce the same share.

### B2 — The view link is the page itself 🟢 implemented

Anyone who opens the view link in a browser sees the uploaded page on the view origin. Scripts and styles in the page are not stripped. The page keeps its published layout, with a small floating show.imeatsack.com badge in the bottom right that hides after five seconds (B22) and a notice when a newer version is available (B23). The product origin (home, docs, MCP, and the manage API) does not serve that uploaded page.

### B3 — A zip is a small static site 🟢 implemented

A zip is served as a site. It must include `index.html` at the zip root, or inside a single wrapping folder. Files next to that page (styles, scripts, images, fonts, and so on) are available at paths under the same view link, using the relative names they had in the zip. Opening the view link shows `index.html`.

A view link that has lost its last slash opens the same page, by going to the link that has it.

### B4 — A single HTML body is the page 🟢 implemented

When the agent sends HTML rather than a zip, that HTML is the page. The view link shows it. There are no other files on that share.

### B5 — The two links have different powers 🟢 implemented

The view link can only show that share’s page and its own files. It cannot replace the share, delete it, or read the manage secret. The manage token can replace that share, delete it, and see that it is still live and when it will expire. The viewed page never shows the manage secret. Someone with only the view link cannot act as the manager.

### B6 — Manage can replace the page 🟢 implemented

Using the manage token, the agent can replace the whole share with new HTML or a new zip. The view link stays the same. After a successful replace, someone who opens the view link sees the new page, not the old one. A refused replace leaves the live page as it was.

### B7 — Manage can delete the page 🟢 implemented

Using the manage token, the agent can delete the share. After that, the view link no longer shows the page. Delete when already deleted still succeeds as gone.

### B8 — The share expires 🟢 implemented

If the agent does not set an expiry, the share lasts 30 days from create. The agent may choose a sooner expiry, never later than 30 days. After the expiry time, the view link no longer shows the uploaded page, without anyone acting. A new share is a new link. A share shown on a [custom domain](../domains/custom-domains.md) does not expire while the domain is attached (B15 there).

When expiry is known, the view link returns HTTP 410 with a branded “This share has expired” recovery page and an illustration of a meat sack beside an hourglass whose sand has run out. It tells the visitor to ask the sender to publish again and send a new link.

### B9 — A bad payload is refused 🟢 implemented

Create or replace is refused, and nothing is published or changed, when the payload is empty, larger than 5 MB, not HTML and not a zip, or a zip that does not contain `index.html`. The agent is told it was refused.

### B10 — A broken or unknown link does not leak another share 🟢 implemented

An unknown share, a link whose secret does not match, an expired share, or a deleted share does not show another share’s page and does not accept replace or delete for another share.

Unknown or deleted shares and missing or refused file paths return the same HTTP 404 recovery page: “This page has wandered off.” It explains that the page may no longer be available or the link may be incomplete, without claiming to know why, and shows the lost meat sack illustration. Both the 404 and 410 pages show a link to the product homepage and a product navigation section for show.imeatsack.com, ask.imeatsack.com and share.imeatsack.com. Homepage links use the full product origin so they work on the separate share host. Neither page contains share content or manage secrets, and both remain excluded from indexing.

### B11 — Tool and HTTP produce the same share 🟢 implemented

The show.imeatsack.com tool and HTTP take the same kind of payload and return the same view link, manage URL, manage token, expiry, and later the same replace, delete, and status result for that share.

### B12 — Publishing needs an account 🟡 partial

> Partial: a lanyard token is accepted but not yet required. With `LANYARD_URL` set, create (HTTP
> and the tool) verifies a Bearer token with lanyard and records the account on the new share; a
> refused token gets `401 unauthorized` and nothing is published. A create with no token still
> publishes anonymously, and nothing yet tells an agent where to authorise. With `LANYARD_URL`
> unset, create ignores any Bearer header exactly as before.

An agent must present a lanyard token to publish. A call without one is refused and told where
to authorise, so an agent that can complete that journey recovers on its own. The token
identifies the account the share belongs to. Opening a view link still needs nothing — a person
sent a link never signs in.

What ships today, on create only:

- The token is the `Authorization: Bearer` header — on `POST /api/v1/shares`, or on the MCP
  request for the tool's `create`. Replace, delete, and status never consult lanyard.
- A Bearer value shaped like a manage token (32 base64url characters) is not sent to lanyard;
  create treats it as anonymous, as it always has.
- lanyard briefly unreachable: a token this instance verified in the last five minutes is still
  accepted; any other token is refused. A create without a token is unaffected.
- The account reference is stored on the share record only. It is never returned, and nothing
  uses it to decide access.

### B13 — A path cannot leave the share 🟢 implemented

A visitor cannot use the view link to see files from another share, or files that were not in this share. A path that tries to leave the share is refused. Only that share’s files are shown.

### B14 — The viewed page is on its own origin 🟢 implemented

The view link is on a different origin from the product site. Opening an old product-origin view path is sent to the view origin. The view origin does not serve the product home, MCP, or manage API. When a separate view origin is not configured (local and preview), the view link stays on the product origin.

### B15 — A flood from one account is refused 🔵 future

Publishing far more pages than a person plausibly would, from one account, is refused for a
while. Nothing is published for the refused call and the agent is told to wait. Manage status,
replace, and delete are not limited this way. The limit counts against the account, not the
calling address, so it cannot be shaken off by changing address.

### B16 — The manage secret is not in the URL 🟡 partial
> A query-string token is still accepted; it should be refused.

Create and replace return a manage URL that names the share and a manage token that is not in that URL. Agents send the token as a bearer secret and nowhere else — a token in the query string is refused, so it cannot reach an access log or a `Referer` header. The viewed page never includes the token.

### B17 — A link preview shows the page 🟢 implemented

When the view link is pasted into Slack or another app that fetches a link preview, the preview image is a picture of that share’s uploaded page — not the show.imeatsack.com homepage, and not another share. A link to another page inside a zip share (`/s/<id>/kaur.html`, or a page in a folder) previews that page: its own title, description, address and picture. The front page keeps the share’s own address. If a picture cannot be taken, the preview still names that page (its title or visible text), never another share and never the product homepage. A person who opens the same link in a browser sees the uploaded page with the small viewer badge and update notice (B22–B23). Link-preview crawlers receive no viewer controls. Building that image is expensive, so it is built once and reused rather than rebuilt for every crawler that asks, and only so many can be built at once.

### B25 — An author’s own preview tags win 🟢 implemented

A page can carry its own `og:*` and `twitter:*` tags. Those are kept, and the service only
fills in the ones the page leaves out, so an app that reads the first tag it finds still sees
the author’s. If the page names its own `og:image`, the service adds no image of its own —
no image type, width, height or `twitter:image` beside it. An author cannot know the view
link before publishing, so a relative `og:image` or `og:url` in the page is resolved against
that page’s address in the share.

### B18 — Trying it on the home page needs no account 🔵 future

Anyone can publish a demo page from the home page without signing in, and gets back a real view
link they can open and send. The demo publishes a page this service already holds — a visitor
cannot supply their own content — so the worst a stranger can do is use capacity. Demo shares
are short-lived and limited by calling address.

### B19 — A share can be private 🔵 future

An agent that publishes with an account can mark a share private. A private view link
shows the page only to people the owner allows; anyone else is told they cannot see it,
and is not told what the page contains. A public share behaves exactly as it does today —
the link is the page, and nobody signs in. Private is a choice at publish time, and the
owner can make a live share private or public without the view link changing.

### B20 — The owner can keep a share alive 🔵 future

An agent that owns a share can push its expiry out, or bring it in, for as long as the
account exists. The view link does not change and the page does not change. A share
published without an account keeps the 30-day ceiling: the long life is a thing an
account gets, not a thing anyone can ask for.

### B21 — An agent can read a published page back 🟢 implemented

An agent given a view link can read that page's content back through the tool, using only
the share's id. It does not need the manage secret, because a public view link is already
readable by anyone holding it — reading through the tool is the same act as opening the
link, so it grants nothing extra. This is what lets one agent hand a share to another, or
to a person's other assistant, without either of them depending on general web access.

A share of several files can be read a file at a time; asking for nothing in particular
gives the homepage. Something that is not text — a picture, a font — reports what it is and
how big it is rather than returning its contents. An expired share reads as gone and an
unknown one as not found, in the same words a browser is given, so reading reveals no more
about a share than opening it would.

### B24 — Agent publishes a read-only workbook 🟢 implemented

An agent sends `table` instead of HTML, markdown or zip, through the same HTTP or
MCP create/replace call. It holds exactly one of `csv` (source text) or
`xlsxBase64` (.xlsx bytes), plus optional `filename`, `title`, and `headerRow`.
The header row is one-based and defaults to 1; 0 means no header row. For Excel,
this setting applies to every visible sheet. Hidden sheets are not shown in the
viewer, but the original workbook download contains the complete source file.

The view link opens a read-only workbook viewer. It has visible-sheet tabs,
sticky column headers and source row numbers, up to three frozen leading visible
columns, sorting, text filters, sheet search, column resizing/hiding, cell detail
and copying, and an original-file download. The active sheet can be linked by
name in the URL fragment. Loaded sheets preserve their view state while switching
tabs. Search/filter/sort apply to the entire active sheet, not just visible rows.
Rows and unpinned columns are virtualized, and sheets load independently on demand.
Newly published workbook pages include the sheet names and dimensions in the page,
so opening the selected sheet does not wait for a separate manifest request.
The viewer includes keyboard arrow navigation, focus indication, light/dark system
themes, responsive controls, and loading/empty/error states. Cell content is text;
it never runs as HTML. Duplicate headers remain separate columns. CSV identifiers
retain leading zeros, and Excel uses saved formatted values. Formula evaluation,
macros, Excel charts, merged-cell layout, and legacy/encrypted Excel are unsupported.

There is no row-count cap. Original uploads must be at most 5 MB and fit the
hosting platform's request-body limit (including JSON/base64 overhead). Excel
expansion and normalized sheet data each have a 32 MB processing budget. Sparse
sheet dimensions that exceed this budget even with empty cells are refused before
materializing them. A refused create publishes nothing; a refused replace leaves
the prior share intact. Viewer assets and sheet data live under the share, with
the same expiry, manage permissions, and deletion as existing shares. Reading
`manifest.json` or a sheet JSON through the read tool needs only the view id.

Large direct-to-storage uploads, background processing, server-side querying and
chunked loading within a sheet are future work. The current viewer loads each
active sheet in full, and does not promise unlimited browser memory or instant
sorting for arbitrarily large datasets.
### B22 — Shared pages carry a small brand badge 🟢 implemented

A person viewing a shared HTML or Markdown page sees a small floating badge in the
bottom right, showing only the meat sack icon facing left, with no visible text.
The badge links to **show.imeatsack.com** in a new tab and has an accessible name.
It hides after five seconds so it does not stay over
the page's content or controls. If the link has keyboard focus when the time is up,
it stays visible until focus leaves it. Update and availability notices still appear
after the badge has hidden. Its styles are isolated from the uploaded page, and it
fits on a phone without changing the page layout. It appears on all shares while
publishing has no account requirement. Assets, link-preview crawlers, and embedded
frames receive no visible badge. Viewer controls require JavaScript and permission
from any content security policy supplied by the uploaded page.

### B23 — An open page announces a replacement 🟢 implemented

While a shared page is open, the viewer checks its public version every 30 seconds
while visible, on initial load, and when the tab becomes visible or receives focus.
After a successful replacement, a notice in the bottom right says **New version available**
and offers **Refresh**. The page stays in place until the viewer chooses to refresh,
so the notice does not discard input or interrupt reading. Refresh reloads the same
URL and shows the latest page. A rejected replacement does not change the version.

The version check reads only public share metadata, needs no account or manage secret,
and never exposes the manage token. Temporary network failures leave the current
page readable and retry on the next check. Expiry or deletion shows an availability
notice instead of an update notice; refreshing then shows the usual gone page.
Shares published before version tracking was introduced are also checked for updates.

## Rules (Invariants)

- Reading a page back is exactly as powerful as opening its view link: no secret is needed,
  and none is granted. Whatever ever restricts who may open a share (B19) restricts reading
  it by the same rule, without a separate decision.
- The view link never grants replace or delete.
- The manage secret never appears in the viewed page, in the manage URL, or in anything the browser is given to run.
- An HTML, markdown or zip share is at most 5 MB. A workbook source is also at most 5 MB; generated viewer assets and normalized sheets are additional derived files bounded as described in B24. For a zip, the limit is enforced before a zip is expanded rather than after. A zip that would expand past it is refused without being unpacked. The submitted payload must also fit within what the platform will carry in one request, so the effective limit is the smaller of the two and the service states the one it actually applies.
- Default life is 30 days from create. Without an account the creator may ask for shorter, never more than 30 days. With an account, the owner may extend or shorten a live share for as long as the account exists (B20).
- Expired and deleted shares stay gone without anyone acting.
- The viewing origin has no account cookies, so a raw page is not sitting next to a sign-in. Whatever lets somebody open a private share must not break this.
- Tool and HTTP are equivalent: same payload in, same share, same view link and manage token out.
- The agent tool is named **show.imeatsack.com**. View links are on `https://s.imeatsack.com`. The product stays on `https://show.imeatsack.com`.
- User-facing copy calls the product **show.imeatsack.com**.
- A zip’s homepage is `index.html` at the zip root, or inside a single wrapping folder (the usual “zip a folder” case). Relative files in that zip are part of the same share.
- A person opening the view link receives the published page with the small viewer badge and availability notice (B22–B23). Open Graph tags are only added for link-preview crawlers, apart from a share with a stored preview image (a QR code), whose front page carries them for everyone; viewer controls are not added to crawler responses. Tags the page already has are never duplicated or overridden (B25).
- A link preview for one view link never shows another share’s page, and a link to one page of a share never previews a different page of it.
- Replace changes the files only. Expiry stays as it was at create.
- After a successful replace, the next open of the view link shows the new page.
- An expired view link shows a branded expiry recovery page. An unknown or deleted link shows the same generic missing-page recovery screen as a missing or refused file path. Both offer guidance, the homepage and the meatsack products. Neither reveals another share.
- Publishing needs a lanyard token (B12; not yet enforced). Manage still needs that share’s own manage secret, sent as a bearer token; a lanyard token does not replace it. Viewing a public share needs nothing; only a private share (B19) ever asks the person who opens it for anything.
- A share belongs to the account that published it. Deleting that account does not un-publish shares that are already live; they expire as they were going to.
- Create from one account is limited. A refused create does not publish a page.
- The home-page demo has no account, so it is limited by calling address instead, and it only
  ever publishes pages this service already holds.
- The manage secret is sent as a bearer token and nowhere else. It is never accepted from a query string.
- Shares are ephemeral. This product does not keep a long-term archive of pages. It does keep a record of what an account did — see [what was changed, and by whom](../history/versions.md) — which holds actions, never content.

## Decision Tables

### Payload

| What the agent sends | Outcome |
| --- | --- |
| HTML, not empty, at most 5 MB | Published (or replaced); view link shows that HTML |
| Zip containing `index.html`, at most 5 MB | Published (or replaced); view link is that site |
| Zip with no `index.html` | Refused; nothing published or changed |
| Empty HTML or empty zip | Refused; nothing published or changed |
| Larger than 5 MB | Refused; nothing published or changed |
| CSV or .xlsx via `table`, within B24 processing budgets | Published as a read-only workbook viewer |
| More than one payload kind, or an unsupported kind | Refused; nothing published or changed |
| Usable payload, but this caller has published too many pages | Refused; nothing published; agent is told to wait |

### Link preview

| Who fetches the view link | Outcome |
| --- | --- |
| A person in a browser | The uploaded page with a small viewer badge and, when needed, an update or availability notice |
| A link-preview crawler, share still live, picture taken | Preview image is a picture of that share’s page |
| A link-preview crawler, share still live, picture cannot be taken | Preview names that page from its title or visible text; not the product homepage; not another share |
| A link-preview crawler, expired, deleted, or unknown | No preview of another share |

### What each doorway may do

| Action | View link | Manage token (show.imeatsack.com tool or HTTP bearer) | lanyard token |
| --- | --- | --- | --- |
| Publish a new page | No | No | Yes (B12); optional today, and anonymous create still publishes |
| See this share’s page and its files, in a browser or read back by an agent | Yes, that share only | No | No |
| Replace this share | No | Yes, that share only | No |
| Delete this share | No | Yes, that share only | No |
| See that it is live and when it expires | No | Yes, that share only | No |
| See the manage secret | No | It *is* the secret | No |

### Reading a page back

| What the agent asks to read | Outcome |
| --- | --- |
| A live share, nothing in particular named | The homepage of that share, as text |
| A live share, naming a file it holds | That file, as text |
| A live share, naming a picture or font it holds | What it is and how big it is; not its contents |
| A live share, naming a file it does not hold | Not found; no other file and no other share |
| A path that would climb out of the share | Refused |
| An expired share | Gone, in the same words a browser is given |
| An unknown or deleted share | Not found; another share is not revealed |

### Who may open a view link

| Share | Who opens it | Outcome |
| --- | --- | --- |
| Public | Anyone with the link | The page, and no sign-in (today's behaviour) |
| Private | Somebody the owner allows | The page |
| Private | Anyone else | Refused, and not told what the page contains |
| Private | A link-preview crawler | No preview of the page's content |
| Either | A link that is unknown, expired or deleted | Another share is not revealed |

### Origins

| Host | View path `/s/…` | Product home, MCP, manage API |
| --- | --- | --- |
| View origin (`s.imeatsack.com`) | Shows that share’s page | Not served |
| Product origin (`show.imeatsack.com`) | Sent to the view origin | Served |
| Same origin (local or preview, no view host set) | Shows that share’s page | Served |

### Lifecycle

| State | View link | Manage replace or delete | Manage status |
| --- | --- | --- | --- |
| Just created, still within expiry | Shows the page | Allowed | Live, with expiry |
| Replaced, still within expiry | Shows the new page | Allowed | Live, with expiry |
| Expiry time has passed | Does not show the uploaded page | Refused | Gone |
| Deleted | Does not show the uploaded page | Delete still succeeds as gone; replace refused | Gone |
| Unknown, or secret does not match | Does not show another share | Refused | Does not reveal another share |

### Replace

| Situation | Outcome |
| --- | --- |
| Manage secret matches; payload would be accepted on create | Share replaced; view link unchanged; visitors see the new page |
| Manage secret matches; payload would be refused on create | Refused; live page unchanged |
| View link only, or secret does not match | Refused; live page unchanged |
| Share already expired or deleted | Refused |

### A page already open in a browser

| What happens | Outcome |
| --- | --- |
| A replacement succeeds | On the next visible check, the viewer offers Refresh; the current page and input stay in place |
| A replacement is refused | No update notice; the current version stays live |
| The viewer chooses Refresh | The same URL reloads with the latest content |
| A version check fails temporarily | No interruption; another check is attempted later |
| The share expires or is deleted | An availability notice appears; Refresh opens the usual gone page |

## User Flows

- **F1 — Publish and manage:** [contract](./publishing.flow.yaml) · [diagram](./publishing.flow.mmd) — covers B1, B5–B12, B15, B16
- **F2 — Visitor opens the view link:** [contract](./publishing.flow.yaml) · [diagram](./publishing.flow.mmd) — covers B2–B5, B8, B10, B13, B14, B17, B25

## Open Questions

- **Settled:** After a successful replace, the next open of the view link shows the new page. Recorded as B6 and the invariants.
- **Settled:** An expired view link shows a short “this share has expired” page. Unknown or deleted shows a generic not-found. Recorded as B8, B10, and the invariants.
- **Settled:** Replace does not change expiry. Life stays as it was at create. Recorded as B6 and the invariants.
- **Settled:** The product is **show.imeatsack.com**. The domain is live. The agent tool is named **show.imeatsack.com**. View links are on `https://s.imeatsack.com`. Recorded as B1, B14, and the invariants.
- **Settled:** A zip with `index.html` inside a single wrapping folder is accepted as that site. Recorded as B3 and the invariants.
- **Settled:** Untrusted HTML is isolated on a separate view origin. Recorded as B14.
- **Settled:** The manage secret is a bearer token, not a query string on the manage URL. Recorded as B16.
- **Settled:** Pasting the view link into Slack or similar should unfurl a picture of that uploaded page, not the product homepage. Recorded as B17.
- **Blocks B19:** How does somebody open a private share without putting a sign-in next to
  untrusted HTML? The view origin deliberately has no account cookies, and that is what
  stops a published page sitting beside a session it might reach. Unlocking a private share
  has to happen somewhere else and hand over something narrow and short-lived that is good
  for that share only. Until that is decided, B19 is a decision away from being buildable,
  not a scheduling away — and the visitor flow (F2) gains a refused-and-sign-in branch when
  it lands.
- **Blocks B19:** Who counts as allowed on a private share — only the owner, named people,
  anyone signed in, or anyone holding a link the owner handed out? Each is a different
  product, and the narrowest one (the owner only) is worth shipping first.

## Future Considerations

- Large binary files, or a FileSnare-style transfer product.
- An agent composing with ask.imeatsack.com to send the view link (no product hook required; the agent already has the URL).
- Listing every share an account has published, quotas, or custom slugs. Accounts themselves are no longer future — see B12, and private shares are B19.
- A per-share subdomain, so one uploaded page cannot read another share on the same view origin.

## Out of Scope

- Running our own sign-in. Accounts live in lanyard; this service only verifies its tokens.
- Dashboards, or listing all of an account’s shares.
- Asking the person who opens a **public** view link to sign in. They never do. A private share (B19) is the one exception, and it is opt-in by the owner.
- Email or Slack posting. The calling agent does that with the URL this service already returns.
- Server-side code, build pipelines, or deploying from git.
- Big-file transfer.
- A built-in ask.imeatsack.com or FileSnare integration.
