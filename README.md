# tsreport-editor

English | [日本語](./README.ja.md) | [简体中文](./README.zh-CN.md) | [繁體中文](./README.zh-TW.md) | [한국어](./README.ko.md) | [Tiếng Việt](./README.vi.md) | [ไทย](./README.th.md) | [Bahasa Indonesia](./README.id.md) | [Deutsch](./README.de.md) | [Français](./README.fr.md) | [Español](./README.es.md) | [Português](./README.pt.md) | [العربية](./README.ar.md) | [עברית](./README.he.md)

`tsreport-editor` is a browser-based report designer and report server that uses [`tsreport-core`](https://www.npmjs.com/package/tsreport-core) as its layout and rendering engine.

It's not just a screen for designing reports. A single server provides `.report` template and asset management, preview using real data, PDF import, an OAuth 2.0 print API for external systems, MCP for AI agents, an asynchronous report queue, and print audit trails.

- **Report designer** — edit bands, text, shapes, images, SVGs, tables, subreports, barcodes, formulas, and more in the browser.
- **Consistency between preview and PDF** — the Editor, print preview, and PDF output all use the same `tsreport-core` layout results and rendering implementation.
- **Multilingual and font operations** — per-account font management, embedded fonts, outlines, PDF-imported fonts, and typesetting for Japanese, Chinese, Korean, Arabic script, and more.
- **Report API server** — asynchronously prints templates pinned by published tags via OAuth 2.0 Client Credentials.
- **MCP server** — lets AI read, edit, and validate templates, check layout, render PNG/PDF, import original PDFs, and diff-compare results.
- **Operations and audit trail** — API print jobs are queued, and PDF output from the Editor, API, and MCP is recorded in per-account print history.

## Key design features

- Bands such as Title, Page Header, Column Header, Detail, Group Header/Footer, Summary, Page Footer, Last Page Footer, Background, and No Data
- Fixed text, expression fields, lines, rectangles, ellipses, vector paths, images, SVGs, frames, tables, subreports, barcodes, formulas, and page breaks
- Drawing attributes including RGB, CMYK, spot colors, gradients, transparency, clipping, and soft masks
- Visual and JSON editing of `.report` files, multiple tabs, undo/redo, layers, zoom, and print preview
- Verification of fields, parameters, expressions, and repeating detail rows using JSON test data
- High-fidelity import of PDF pages. Converts text, vectors, images, and embedded fonts into editable report elements or retained drawings
- Published tags for templates, separating content being edited from the pinned version used by external APIs

## System overview

```mermaid
flowchart LR
    browser["Browser report designer"]
    system["Business system / tsreport-sdk"]
    agent["MCP client / AI agent"]
    editor["tsreport-editor\nNext.js API, auth, workspace"]
    queue["Report queue / print history"]
    core["tsreport-core\nLayout, Canvas, SVG, PDF"]
    db[("PostgreSQL")]
    nfs[("Workspaces, fonts, PDFs")]

    browser --> editor
    system -->|"OAuth 2.0 print/preview API"| editor
    agent -->|"MCP"| editor
    editor --> queue
    editor --> core
    editor --> db
    editor --> nfs
    queue --> core
    core --> nfs
```

`tsreport-core` is a pure TypeScript report engine with zero runtime dependencies. `tsreport-editor` builds Next.js, PostgreSQL, authentication, file management, queuing, and an admin screen on top of it. Because the Editor side uses Argon2id for password hashing and `sharp` for MCP PNG generation, the Editor server as a whole is not positioned as having "zero native dependencies."

## Quick start

### Prerequisites

- Docker and Docker Compose

The published `tsreport-core` and `tsreport-react` packages are installed from npm by the Editor's lockfile. Sibling repository checkouts are not used by development, tests, or production builds.

Host-side npm commands in `src/` are supported for ordinary development and verification. Docker remains isolated: dependencies are installed from the lockfile when the Node.js image is built, container startup never runs `npm install` or `npm ci`, and Compose Watch synchronizes source files while excluding the host's `node_modules`.

### Startup

```sh
cd ../tsreport-editor/server
docker compose up --build --watch
```

To start the containers in the background without source synchronization:

```sh
cd ../tsreport-editor/server
docker compose up -d --build
docker compose ps
docker compose logs -f tsreport_editor_node
```

Run `docker compose watch --no-up` in another terminal when detached containers also need source synchronization.

The development `server/compose.yaml` pins the Compose project name to `tsreport-editor-dev`, keeping containers and networks isolated from other products on the same host and from the production `tsreport-editor` project.

#### Page layout and PDF analysis

For automatic PDF analysis, enable the optional agent service from the same server directory.

```sh
docker compose --profile composition up -d --build
```

The editor starts a separate Codex App Server session for each inference request through the agent's Unix socket. The inference service receives a page image, extracted text and mark coordinates, and related layout proposals. After pagination and image verification, a separate pass maps fields to visible source IDs in each detail cell. The editor sends at most 64 cells per request and retains accepted batches while resuming. Processing incurs API charges. Use only documents approved for external processing. An administrator registers the API key in Page layout → Import PDF → Import with AI analysis. The server reads it from SystemProperty. Editor data archives exclude this key. After a restore, register the key on the destination server. Keep credentials out of source control and Compose files.

- Start from a blank sheet, a row-first or column-first grid, a list, or a sequence of linked reports. A blank sheet can be edited and printed without JSON. Grid and list sections paginate after all continuation areas have been filled.
- Import PDF opens with **Import as underlay** selected. Choose a page range to create one editable sheet per PDF page at its original size. Underlays are processed locally, saved with the layout and excluded from printed output. This operation requires no AI key.
- Choose **Import with AI analysis** for editable extraction. After an interruption, choose Resume analysis in the same tab. The original file, proposals and verified sheets remain in memory. Unanswered requests can incur another charge. Reloading or closing the tab discards unfinished work.
- Create JSON or select an existing workspace file containing an array of objects or an object with a `rows` array. Double-click a cell and use the report tools to edit the shared design. Changes apply to every placement of the pattern, including later pages.
- The editor shows the pattern on one sheet. Use **Review and adjust pages** to inspect the actual page count and the preview to check the publication. Open **Review** to draw on the sheet or pin a comment. The first save records the page set and the issue together. Reviews are private by default. Choose a shared folder to work with other reviewers. Placement samples and data previews keep separate histories.
- Drag a numbered mark to move it with its ink. The eraser clears only the ink it passes over. You can draw over the cleared area, edit your own note in place and move a pin without posting a reply. Undo and redo apply to one gesture at a time. Select an issue to reply, compare the original with a revision, request review or verify a fix. **Back to layout** returns to the design. If you started in **Review and adjust pages**, choose **Back to page layout** to return to that view.
- Save the `.layout` file to retain the designs, data, underlays and compressed page resources. Linked reports require access to their source files, subreports and data. Use a frozen edition to retain the resolved resources.

To stop:

```sh
cd ../tsreport-editor/server
docker compose down
```

For normal operation where you stop while keeping data, do not run `down -v` or delete the NFS/DB directories.

### Development services and ports

| Service | Role | Host side |
| --- | --- | --- |
| `tsreport_editor_node` | Next.js Editor / REST API | `http://localhost:52005` |
| `tsreport_editor_node` | Dedicated MCP listener | `http://localhost:52006` |
| `tsreport_editor_node` | Workspace update notifications | `52007` |
| `tsreport_editor_db` | PostgreSQL | `localhost:52437` |
| `tsreport_editor_cron` | Triggers the report queue every 10 seconds | Internal only |
| `tsreport_editor_nginx` | HTTP / HTTPS reverse proxy | `52085` / `52448` |

Open `http://localhost:52005` in your browser, or `https://localhost:52448`, which uses a self-signed certificate.

## First login and required security setup

On first startup, the application creates schema initial data, accounts, workspaces, and regression templates exactly once under a DB lock.

| Purpose | Login ID | Initial password | Permission |
| --- | --- | --- | --- |
| Initial administrator | `admin` | `pass` | Administrator |
| Regression testing | `test` | `pass` | Regular user |

> **Important:** the initial passwords are publicly known initialization credentials. Be sure to change them before going into production. The current UI does not automatically force a change on first login, so the operator must confirm the change has been completed.

After first login, do the following from the hamburger menu.

1. Change the initial password for `admin` via "Change Password."
2. Delete `test` in environments where it's not used for regression testing. If you keep it, be sure to change its password.
3. Regenerate the MCP key in "MCP Settings" for any initial account you keep.
4. Delete the regression API client `test-report-client`, or reconfigure its Client Secret and access permissions.
5. Change the DB credentials and `REPORT_BATCH_TOKEN` in `server/node/.env` and the production `.env` from their defaults.
6. Before exposing the service externally, replace nginx's self-signed certificate with a proper certificate, and verify the exposed ports and firewall.

Local account passwords are hashed with Argon2id before being stored in the DB. At least one account must remain an administrator, including `admin`.

## Basic usage flow

1. Log in and open your account's workspace.
2. Register the fonts needed for your reports under "Font Management."
3. Create a new `.report`, or open an existing `.report` or PDF.
4. Place bands and elements, and specify test data JSON as needed.
5. Check multiple pages, detail overflow, and the last page in the Editor view and print preview.
6. Output a PDF. The output is recorded in your own account's print history.
7. If using it from an external system, create a published tag and configure an API client and access permissions.

A normal save updates the edited file in the workspace. A published tag pins the template JSON as of that point in time, so a subsequent normal save does not change the API print result of an existing tag. To publish changes externally, create a new tag or explicitly update the target tag.

## AI report design with MCP

These videos show AI designing a report through MCP and opening the completed preview. The English demo also demonstrates multilingual report support.

| English demo — multilingual report support | Japanese demo |
| --- | --- |
| [![English MCP AI report design demo](https://img.youtube.com/vi/CHsNew6yQr4/hqdefault.jpg)](https://youtu.be/CHsNew6yQr4) | [![Japanese MCP AI report design demo](https://img.youtube.com/vi/0I3ljxLUbys/hqdefault.jpg)](https://youtu.be/0I3ljxLUbys) |

## Automatic page layout

Use **Page layout** to combine reports you designed in the editor or repeat a single design for each row of a JSON list.

Osteria Selvara is a fictional restaurant with eight dishes on its spring menu. These five demos show how to arrange dishes, update a price, combine reports, control page breaks and insert a chef’s note between rows. The photos and prices are sample data. No AI key is required.

Choose **New layout** in an empty workspace or **Create or open a layout** in the report editor. Drag a pattern border to move it, drag its handles to resize it and double-click a cell to edit its report. Use **Add pattern** before or after binding JSON. Reuse a pattern to share edits across placements, or duplicate it for an independent grid.

If you already have a JSON file, open it in the workspace. With no layout tab open, save a nonempty list of objects or an object with a `rows` list, then choose **Create layout from this JSON**. **Across**, **Down** and **List** show the linked file before you create the layout. To update a linked price, select the dish, choose **Edit this row** under **Data fields**, edit the JSON and save. **Back to layout** shows the updated price.

**Preview** shows a placement sample before data is bound. With data, use **Review and adjust pages** to check page breaks, **Preview** to inspect the complete layout and **Review** to annotate it.

### Arrange a photo menu across or down

The demo starts with eight dishes in a three-column grid. Choose **Edit layout pattern** in the left panel, change **Order** from **Across** to **Down**, then choose **Apply**.

**Across** fills each row from left to right. **Down** fills each column from top to bottom. Watch the risotto **02** move from the right of the burrata **01** to just below it, together with its description and price.

![A six-dish grid changes from row order to column order. The two desserts fill the first column on page two.](./docs/demos/grid.gif)

### Update a price in a list

The demo starts with a **List** layout set to five rows per page and data embedded in the layout. Select the tagliatelle in row **03**, change **price** from `$28` to `$26` under **Data fields**, then click outside the field. Choose **Review and adjust pages** to check the updated menu. The other prices stay the same, and the last three dishes appear on page two.

![Editing the tagliatelle price in the selected row updates the printed menu. Dishes 06 to 08 start on the next page.](./docs/demos/list.gif)

### Combine a cover and a tasting menu

Design the cover and the tasting menu in the report editor and save each as a `.report` file. From the report editor, choose **Create or open a layout** → **New layout**. Enter a name and select **Reports**. Choose the cover first, then the tasting menu, and click **Create**. The pages stay linked to the two reports. The tasting menu numbers its three courses separately from the eight-dish menu.

![The cover opens in the report editor. Selecting Cover.report and Tasting menu.report creates one publication with a cover followed by three courses.](./docs/demos/reports.gif)

### Place three dishes above two centered dishes

Use one list for both rows. Dishes **01–03** fill the top row, **04–05** sit together in the center below it, and the ravioli **06** starts a new page.

1. Start with three columns and two rows. In the left panel, open **Edit layout pattern** and choose **Add next area** to split the sheet into an upper area **A** and a lower area **B**.
2. The editor selects **B** automatically. Check that **Data flow** shows **Continue** and **Source area** shows **A**. B starts with the first dish that did not fit in A.
3. Set **Columns** to `2` for B. On the 180.62 mm sheet in the demo, set **Width** to `112.89` mm and **X** to `33.87` mm to center the pair.
4. Choose **Apply** and inspect **Review and adjust pages**. The page breaks only after both rows have filled.

![The first three dishes fill the upper row, followed by two centered dishes from the same list. Ravioli and two desserts appear on page two.](./docs/demos/flow.gif)

### Switch from three columns to two around a chef’s note

Three large photos open the menu. A full-width note from the chef separates them from two wider cards with the photos beside the descriptions. Both rows draw from one list of dishes. The notes come from a second list, so each page can carry a different message.

![Dishes 01–03 appear above the chef’s note. Linking the upper row to the lower row places 04 and 05 below the note. Page two shows 06–08 and a dessert pairing.](./docs/demos/feature.gif)

1. Download [the starter layout](./docs/demos/feature-start.layout) and open it with **Create or open a layout** → **Open layout**. The three areas, photos and both lists are included. Switch from **Edit** to **Review and adjust pages**. The GIF starts here. The bottom row is empty. **10 shown** counts eight dishes and two notes across three pages.
2. In the left panel, click **Edit layout pattern**. Both **B** and **C** start with **Separate data**. The starter file links the two chef’s notes to **B** and leaves **C** empty. Select the top row **A**, click the arrow in its lower-right corner, then click **C** below the strip.
3. Check that **C** shows **Continue** with **A** as its **Source area**. Choose **Apply**. In **Review and adjust pages**, the branzino **04** and filetto **05** now fit below the note. The whole menu fits on two pages.

### Filter dishes and give featured dishes a full row

For a menu with numeric `price`, `stock` and `featured` fields, open **Rules**.

1. In **Values supplied at print time**, add a number named `min_price` and enter `800`.
2. In **Filter, sort and group**, add a filter with `field.stock > 0 && field.price >= param.min_price`. The **?** beside the expression shows examples using your fields and values.
3. In **Item width, page breaks and reports**, add a rule with `field.featured === 1` and choose **Full width (all columns)**. A fixed span of two columns stays at two when the grid grows to three. Check the matching items and choose **Apply**.
4. Open **Preview** and change **Print values**. If the threshold excludes every dish, lower it in the same view. The first page appears when dishes match again.

## Versioning report templates with published tags

A published tag is not simply a flag that switches the `.report` being edited to an externally published state. It is **a mechanism that saves report template content as a version, and lets that version be referenced by name from an external API.**

For example, even after publishing the current content of an invoice template as `v1`, you can continue editing `invoice.report` in the workspace. Changes from normal saves are not automatically reflected in `v1`. If you publish the updated content as `v2`, external systems can explicitly choose which version to use in the API URL.

```text
invoice.report (working copy being edited)
  ├─ v1 (published template JSON)
  └─ v2 (template JSON published after the changes)

POST /api/report/print/{workspaceKey}/invoice.report/v1
POST /api/report/print/{workspaceKey}/invoice.report/v2
```

This separation enables the following operations:

- The business system continues using the existing `v1` while a new report layout is being edited and verified
- Callers switch from `v1` to `v2` on their own schedule
- Multiple versions coexist, with different partners using different versions
- If a problem is found, the API reference can be rolled back to a previous tag without writing back the template file

Creating a new tag saves the template JSON as of that point. You can also explicitly update the same tag, but doing so changes the content referenced by the same API URL. For operations that prioritize reproducibility or staged migration, create new tags such as `v1`, `v2`, or `2026-07` rather than overwriting an existing tag.

What a published tag pins is the template JSON. The `rows` and `parameters` in an API call are not part of the version and are specified per print request. Also, "published" here does not mean publicly exposed to the internet anonymously. To actually use it from the API, the OAuth 2.0 scopes, the API client's access permissions, and the owning user's workspace permissions must all be satisfied.

## Users, workspaces, and sharing

### User management

- Each account has one workspace.
- A workspace is identified by an immutable UUID `workspaceKey`.
- Administrators can create users, manage display names, login IDs, permissions, MCP availability, and passwords, and configure system settings.
- Even administrators cannot unconditionally view another account's workspace. Report data is tenant-isolated.
- Deleting a user is a physical delete. Related data including the workspace, fonts, shares, API clients, tokens, and print history is deleted and cannot be restored.

### Folder sharing

Rather than sharing an entire workspace, you can share only the folders you need with another account.

- The share target is specified by the other account's `workspaceKey`.
- Read and write can be permitted separately.
- Read sharing allows referencing templates and assets; write sharing allows collaborative editing.
- The recipient can revoke a share they've received.
- The same effective access scope applies to the API and MCP as well.

When the Editor or MCP updates a workspace, an update event is notified to other Editor tabs. If there are no unsaved changes, it reloads; if there are unsaved changes, it protects local edits and warns instead.

Sharing, API permissions, and published tags serve different purposes.

| Concept | Scope | Role |
| --- | --- | --- |
| Folder sharing | Between accounts | Grants read/write to a human's Editor operations and to MCP acting as that account |
| API access permission | API client | Restricts which `workspaceKey` and folders an external system can reference |
| Published tag | `.report` version | Pins the template content used for API printing |

Adding only an API access permission is not usable unless the owning user themselves has access to the target folder. Conversely, folder sharing alone does not expose anything to the external API.

## Adding and managing fonts

"Font Management" in the hamburger menu is available to all users. Fonts are stored per account under `/var/nfs/fonts/{accountId}/` and are not visible to other accounts.

### Font management

The font manager supports downloading Google Fonts and uploading your own font files.

[![Font management: download Google Fonts and upload font files](https://img.youtube.com/vi/fAUjfFqaVtY/hqdefault.jpg)](https://youtube.com/shorts/fAUjfFqaVtY)

### Uploading

1. Open "Font Management."
2. Add fonts via file selection, or by drag and drop.
3. Select the font ID shown in the list in a text element's `fontFamily`.

Supported formats are TTF, OTF, TTC, OTC, WOFF, and WOFF2. The application limit for a single file is 256MiB. You can select and register multiple system fonts at once, such as from macOS's `/System/Library/Fonts`. Fonts on the host OS are never implicitly read, and fonts are never installed onto the OS.

Duplicates are judged as follows:

- Same font ID, identical binary: treated as a success, as a retry of a bulk upload
- Same font ID, different binary: rejected as an ID collision
- Different font ID, identical binary: rejected as a duplicate, indicating the existing ID
- Only metadata such as the family name or PostScript name matches: registerable as an independent font if the binary differs

Content matching is determined not just by metadata or a hash, but by a full byte comparison after confirming the file sizes match.

### Google Fonts and PDF-imported fonts

"Download Google Fonts" lets you choose a language and download candidates into the account's storage area. This assumes external network connectivity is available.

PDF import registers reusable embedded fonts as application fonts within the account. If there is no font program, it matches candidates against account fonts by name and style, and displays candidates and warnings.

## Using the external print API

The external API uses an OAuth 2.0 Client Credentials Bearer Token rather than the screen login cookie. You need the following three things to get started:

1. **Published tag** — create a pinned version of the `.report` to use via the API.
2. **API client** — create a Client ID, Client Secret, and scopes under "API Clients" in the hamburger menu.
3. **Access permission** — register the `workspaceKey` and folders the client can use.

The available scopes are `report:print`, `report:status`, `report:download`, and `report:preview`. The effective scope of an API client is the intersection of "the client's access permissions" and "the workspaces/shared folders the owning user themselves can access."

### REST API flow

```text
POST /api/oauth/token
  grant_type=client_credentials
  -> access_token

POST /api/report/print/{workspaceKey}/{templatePath}/{tag}
  -> { key }

GET /api/report/status/{key}
  -> queued | processing | completed | error

GET /api/report/download/{key}
  -> application/pdf
```

Example:

```sh
BASE_URL=http://localhost:52005
CLIENT_ID=test-report-client
CLIENT_SECRET=test-report-secret

TOKEN=$(curl -sS -u "$CLIENT_ID:$CLIENT_SECRET" \
  -d grant_type=client_credentials \
  -d 'scope=report:print report:status report:download' \
  "$BASE_URL/api/oauth/token" | jq -r .access_token)

curl -sS \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"rows":[{"item":"seed"}],"parameters":{}}' \
  "$BASE_URL/api/report/print/00000000-0000-0000-0000-000000000002/invoice.report/v1"
```

Even if `templatePath` contains a `/`, the last segment after it is resolved as the tag. Status and download can only be referenced by the same API client that created the print request.

### tsreport-sdk

Using [`tsreport-sdk`](../tsreport-sdk), you can handle token acquisition, queuing, polling, and PDF retrieval through a single TypeScript API.

```ts
import { TsreportClient } from 'tsreport-sdk'

const client = new TsreportClient({
    baseUrl: 'https://reports.example.com',
    clientId: process.env.REPORT_CLIENT_ID!,
    clientSecret: process.env.REPORT_CLIENT_SECRET!
})

const pdf = await client.printAndDownload(
    '00000000-0000-0000-0000-000000000002',
    'orders/invoice.report',
    'v1',
    { rows: [{ orderId: 42 }], parameters: {} }
)
```

Do not embed the Client Secret in a browser. When using this from a browser app, route it through your own authenticated backend. `createPreviewEndpoint` in `tsreport-sdk/server` can be used to safely relay the preview asset API.

## Report queue and print audit trail

Print requests from the API are registered in the DB's `PrintRequest` as `queued`. `tsreport_editor_cron` triggers an authenticated batch endpoint every 10 seconds, transitioning state from `queued` → `processing` → `completed` or `error`. Concurrent execution is serialized via DB locking.

Generated PDFs are stored under `/var/nfs/report-pdf`. On the print history screen, you can check the following for your own account:

- Execution date/time
- Execution path: `editor` / `api` / `mcp`
- Workspace, template, and format
- Completed/error status and error reason
- Re-download of completed PDFs

PDFs generated in the Editor are recorded to the history API from the browser. MCP's `render_report(format="pdf")` is also recorded in the history. History is account-isolated; even administrators cannot view another account's history.

In operation, back up the DB and `server/nfs` as the same recovery point. Restoring only history rows, or only PDF files, will leave the audit trail and the actual output out of sync. Retention period and disk monitoring appropriate to output volume should also be decided by operations.

## Using MCP

MCP is independent of the OAuth client used for the external print API. It authenticates with each user's login ID and MCP key, and operates with the same workspace/sharing permissions as that user.

### Enabling and credentials

1. Open "MCP Settings" from the hamburger menu.
2. Turn on MCP for your own account.
3. Copy the MCP key. Regenerate the initial key before going into production.
4. Administrators can configure MCP on/off overall and the dedicated port on the same screen.

Normally you use `http://localhost:52005/api/mcp`, the same as Next.js. In the development environment, the dedicated listener `http://localhost:52006` is also available. Configure the MCP client with the Streamable HTTP URL and one of the following authentication methods:

- `x-mcp-account: <login ID>` and `x-mcp-key: <MCP key>`
- `Authorization: Bearer <login ID>:<MCP key>`

The setup guide can be retrieved without authentication.

```sh
curl http://localhost:52005/api/mcp
```

Example of checking the tool list:

```sh
curl -sS http://localhost:52005/api/mcp \
  -H 'Content-Type: application/json' \
  -H 'x-mcp-account: admin' \
  -H 'x-mcp-key: <regenerated MCP key>' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

### MCP tools

| Category | Tools |
| --- | --- |
| Introduction | `get_started` |
| Discovery | `list_workspaces`, `list_templates`, `list_workspace_files`, `list_fonts` |
| Templates | `get_template`, `get_template_schema`, `validate_template`, `save_template`, `update_template_elements` |
| Assets | `save_workspace_file`, `delete_workspace_file` |
| Validation/output | `layout_report`, `render_report`, `compare_reports` |
| Original import | `import_pdf` |

The recommended work loop is as follows:

1. Read `get_started` and `get_template_schema`.
2. Check available resources with `list_workspaces`, `list_templates`, `list_workspace_files`, and `list_fonts`.
3. Generate a template, or retrieve one with `get_template`.
4. Validate the structure and expressions with `validate_template`.
5. Numerically confirm absolute coordinates, page count, and out-of-bounds elements with `layout_report`.
6. Visually confirm with `render_report(format="png")`.
7. Save with `save_template` or `update_template_elements`.
8. Compare before and after the change with `compare_reports` to confirm there is no unintended movement.

If an original PDF exists, proceed in the order `save_workspace_file` → `import_pdf` → adjusting expressions and bands → `layout_report` / `render_report`, rather than recreating it visually.

### Large PDF imports

Use the workspace upload action for large originals. It streams a raw PDF up to 2 GiB via `POST /api/pdf-upload?workspace=…&path=…` with the session cookie and CSRF header. The regular multipart and MCP request limits still apply to those transports. An upload that loses a concurrent update returns HTTP 409.

Call `import_pdf` with `workspace`, `pdfPath`, `templatePath` and `allPages: true` to create a new directory. For example, `plans/book.report` selects `plans/book_pages/`, containing one editable `page-000001.report` per page and shared images in `assets/`. The result contains `directory` and `pageCount`. Existing directories are rejected. Omit `page` and `bandRegions` in this mode. Single-page import still returns the converted elements or bands.

All servers must use the same database, workspace volume and budgets. The volume must support hard links and atomic renames. Reserve 1,536 MiB of memory and 4,096 MiB of temporary disk per operation. Set `PDF_JOB_MEMORY_MIB` and `PDF_JOB_DISK_MIB` to the total budgets after reserving space for normal traffic. Defaults of 3,072 and 8,192 allow two concurrent operations. These are admission estimates. Worker old space is limited to 512 MiB and external allocations are checked after each page. Large images and returned results can raise peak memory. A new slot owner removes abandoned staging directories before reuse.

The worker requires a Core release with `PdfByteSource` and `PdfImporter.close()`. The build includes `build/pdf-import.cjs` in the standalone server. Rerun `npm run build:pdf-worker` after changing worker code during development.

## Language and optional external integrations

The Editor UI can be switched between Japanese, English, Simplified Chinese, Korean, Traditional Chinese, Vietnamese, Thai, Indonesian, German, French, Spanish, Portuguese, Arabic, and Hebrew. For Arabic and Hebrew, the UI also becomes RTL. This does not restrict which scripts can be used within a report itself.

Administrators can configure external Google/Microsoft login. If external login is not enabled, the system can be operated using only local accounts protected by Argon2id.

To use AI assistance features, register an API key and model in the DB's system settings. No valid external API key is included by default. Do not store secret values in source, `.report` files, workspaces, or the README.

## Initial data and regression environment

On first startup, the following are created:

- `admin` and `test` accounts, and fixed `workspaceKey` values
- A regression API client `test-report-client` owned by `test`
- `invoice.report`, `sub.report`, and `assets/logo.png` in the `test` workspace
- The published tag `v1` for `invoice.report`
- A read/write share of the `assets` folder from `test` to `admin`

Fixed keys:

- `admin`: `00000000-0000-0000-0000-000000000001`
- `test`: `00000000-0000-0000-0000-000000000002`

These are used for real-server regression testing of `tsreport-editor`, `tsreport-sdk`, and `tsreport-react`. In production, be sure to change or delete the initial credentials described above.

### Resetting the development DB to its initial state

To fully recreate PostgreSQL in the development environment, stop the containers, delete `server/db/pgdata/data`, and restart.

```sh
cd ../tsreport-editor/server
docker compose down
rm -rf db/pgdata/data
docker compose up --build --watch
```

On restart, PostgreSQL's DDL is applied, and initial DB data such as initial accounts, API clients, and published tags is recreated when the application starts. Regression workspace files are only replenished if missing. Do not delete `pgdata` while the DB container is running.

This operation only resets PostgreSQL. Workspaces, fonts, generated PDFs, and other data stored in `server/nfs` are not deleted. If you need to reset both the DB and NFS to their initial state, use "Factory Reset" in the administrator menu.

"Factory Reset" deletes all DB tables, workspaces, and report output, and recreates the first-run state. This cannot be undone. Fonts, certificates, and dotfiles such as `.gitignore` are not deleted.

## Data storage locations

| Data | Inside container | Development host side |
| --- | --- | --- |
| PostgreSQL | `/var/pgdata/data` | `server/db/pgdata` |
| Workspaces | `/var/nfs/workspaces/{workspaceKey}` | `server/nfs/workspaces` |
| Account fonts | `/var/nfs/fonts/{accountId}` | `server/nfs/fonts` |
| Generated PDFs | `/var/nfs/report-pdf` | `server/nfs/report-pdf` |
| nginx logs | `/var/log/nginx` | `logs/nginx` |

Application data export/import can be run from the administrator menu. For whole-environment disaster recovery, do not rely on this feature alone — also maintain consistent backups of PostgreSQL and NFS.

## Production build and startup

Production build and startup also assume Docker Compose. `build.sh`, `build_boot.sh`, `boot.sh`, `boot_db.sh`, `boot_web.sh`, and `build_boot_web.sh` are thin wrappers that invoke Docker Compose. They are not a procedure for installing Node.js dependencies on the host and running `server.js` directly as a resident process.

### 1. Preparation

`tsreport-core` and `tsreport-react` are restored from npm at the versions pinned by `src/package-lock.json`.

```sh
cd ../tsreport-editor/server
```

Edit the production configuration.

- `boot/web/.env`: DB connection information and `REPORT_BATCH_TOKEN`
- `boot/compose.yaml`: PostgreSQL settings for the single-server configuration
- `boot/db/compose.yaml`: PostgreSQL settings for the DB/Web-separated configuration
- `nginx/cert`: proper TLS certificate
- `nginx/conf`: public hostname, forwarding destination, and required access control

Make sure `DB_PASS` in `boot/web/.env` matches `DB_PASS` in the Compose file for the configuration you adopt. The Web and cron services use the same `REPORT_BATCH_TOKEN` from `boot/web/.env`. The values in the repository are for local startup; always change them in production.

### 2. Production build

```sh
cd ../tsreport-editor/server
./build.sh
```

`build.sh` does not restore Node.js dependencies on the host. It syncs `src` to `server/build/src`, runs the Next.js production build in an isolated Docker build environment, and places the standalone output as follows:

```text
server/boot/web/dist/standalone/
  ├─ server.js
  ├─ .next/
  ├─ node_modules/
  ├─ public/
  └─ seed/
```

The build includes TypeScript checking and Next.js production compilation. Confirm the command exits successfully and that `boot/web/dist/standalone/server.js` exists before starting the server.

### 3. Starting a built server (without rebuilding)

If `./build.sh` has already succeeded and `boot/web/dist/standalone/server.js` exists, you can start the production server without repeating the Next.js production build.

To run DB and Web on the same server:

```sh
cd ../tsreport-editor/server
./boot.sh
```

To separate the DB server and the Web server, run the respective commands on the DB host and the Web host.

```sh
# DB host
cd ../tsreport-editor/server
./boot_db.sh

# Web host
cd ../tsreport-editor/server
./boot_web.sh
```

`boot.sh` and `boot_web.sh` mount the existing `boot/web/dist/standalone` into the Node.js container and start it with PM2. Compose may update the Docker runtime image as needed, but it does not run the Next.js production build. To reflect source changes, first re-run `./build.sh`.

### 4-A. Single-server configuration

A configuration where DB, Node.js, the report queue cron, and nginx all run on the same server instance. From build to resident startup, run the following single command.

```sh
cd ../tsreport-editor/server
./build_boot.sh
```

If already built and you only need to start it, run `./boot.sh`. `boot.sh` uses `boot/compose.yaml` and starts all of the following services in the background as the `tsreport-editor` project, which does not conflict with other products' Compose projects:

| Service | Role | Published port |
| --- | --- | --- |
| `tsreport_editor_db` | PostgreSQL | `52437` |
| `tsreport_editor_node` | Built Next.js standalone, MCP, update notifications | `52005`, `52006`, `52007` |
| `tsreport_editor_cron` | Triggers the asynchronous report queue every 10 seconds | None |
| `tsreport_editor_nginx` | HTTP/HTTPS reverse proxy | `52085`, `52448` |

The Web container mounts only `boot/web/dist/standalone`, not the source tree, into `/var/node`, and runs `server.js` in PM2 cluster mode. Changes to `src` while running are not reflected in the production server. To reflect changes, run `./build.sh` again and then restart the Web service.

Confirm startup:

```sh
docker compose --project-name tsreport-editor -f boot/compose.yaml ps
docker compose --project-name tsreport-editor -f boot/compose.yaml logs -f tsreport_editor_node
```

Stop:

```sh
docker compose --project-name tsreport-editor -f boot/compose.yaml down
```

### 4-B. Separated DB server and Web server configuration

A configuration where PostgreSQL runs on a dedicated DB server, and Node.js, the report queue cron, and nginx run on a Web server. Place this repository on both hosts, and run one command on each of the DB host and the Web host.

On the DB host, start only `boot/db/compose.yaml`.

```sh
cd ../tsreport-editor/server
./boot_db.sh
```

Change `boot/web/.env` on the Web host to point to the DB host's private DNS name or IP address and the port the DB host exposes.

```dotenv
DB_HOST=db.internal.example
DB_PORT=52437
DB_NAME=TSREPORT_EDITOR_DB
DB_USER=postgres
DB_PASS=production DB password
REPORT_BATCH_TOKEN=shared secret for production
```

On the Web host, run the production build and start the Web-side services in a resident state with a single command.

```sh
cd ../tsreport-editor/server
./build_boot_web.sh
```

If already built and you only need to start the Web side, run `./boot_web.sh`. The Web side's `boot/web/compose.yaml` starts only Node.js, cron, and nginx, and does not create a PostgreSQL container.

Confirm startup for the separated configuration:

```sh
# DB host
docker compose --project-name tsreport-editor-db -f boot/db/compose.yaml ps
docker compose --project-name tsreport-editor-db -f boot/db/compose.yaml logs -f tsreport_editor_db

# Web host
docker compose --project-name tsreport-editor-web -f boot/web/compose.yaml ps
docker compose --project-name tsreport-editor-web -f boot/web/compose.yaml logs -f tsreport_editor_node
```

Stopping the separated configuration:

```sh
# Web host
docker compose --project-name tsreport-editor-web -f boot/web/compose.yaml down

# DB host
docker compose --project-name tsreport-editor-db -f boot/db/compose.yaml down
```

Do not expose the DB's `52437` directly to the internet — allow it only within a private network reachable from the Web host. The `DB_PASS` in `boot/db/compose.yaml` on the DB host side and the `DB_PASS` in `boot/web/.env` on the Web side must be the same value. Workspaces, fonts, and generated PDFs are stored in `server/nfs` on the Web host side; no shared filesystem with the DB host is required.

### 5. Common operational check

Open `https://<Web host>:52448` or `http://<Web host>:52005` in a browser. If you use the external print API, also confirm that `tsreport_editor_cron` is `Up`.

For a normal stop/restart, `server/db/pgdata` and `server/nfs` on the Web host are preserved. Only when a DB reset is needed, follow the initialization procedure described above and delete `db/pgdata/data` after stopping the DB service.

Before going into production, confirm at least the following:

- The initial users, MCP keys, and regression API client have been changed or deleted
- The DB password and `REPORT_BATCH_TOKEN` have been changed
- A proper TLS certificate has been configured
- `/api/report/batch/process` is not exposed externally without authentication
- There is backup and capacity monitoring for the DB, workspaces, fonts, and generated PDFs
- The required fonts and published tags are registered for the target accounts
- The Editor, preview, and API printing have been verified with a multi-page report comparable to real data

## Environment variables

Application settings are placed in `server/node/.env` for development, and `server/boot/web/.env` for production.

| Variable | Description | Development default |
| --- | --- | --- |
| `DB_HOST` | PostgreSQL host | `172.31.0.30` |
| `DB_PORT` | PostgreSQL port | `15432` |
| `DB_NAME` | DB name | `TSREPORT_EDITOR_DB` |
| `DB_USER` | DB user | `postgres` |
| `DB_PASS` | DB password | `postgres1234` |
| `REPORT_BATCH_TOKEN` | Shared secret for triggering the batch | `tsreport-report-batch-local` |
| `WORKSPACES_ROOT` | Workspace root | `/var/nfs/workspaces` |
| `NEXT_TELEMETRY_DISABLED` | Disables Next.js telemetry | `1` |

The overall MCP enabled state and dedicated port are managed as DB system settings from the admin screen. OAuth settings for external login and optional AI assistance settings are also managed via the admin screen/SystemProperty — do not write secret values into the README or source.

## Development and verification

Host-side npm commands are independent of Docker and can be used normally:

```sh
cd ../tsreport-editor/src
npm ci
npx tsc --noEmit
npm test
npm run build
```

The Docker development server uses the dependencies captured in its image. Rebuild the image after changing `package.json` or `package-lock.json`; Compose Watch performs that rebuild automatically while the following command is running.

```sh
cd ../tsreport-editor

docker compose -f server/compose.yaml exec tsreport_editor_node npx tsc --noEmit
docker compose -f server/compose.yaml exec tsreport_editor_node npm test
docker compose -f server/compose.yaml exec \
  -e TSREPORT_EDITOR_LIVE_BASE=http://localhost:3000 \
  tsreport_editor_node npm run test:live

cd server
./build.sh
```

Development, tests, and production builds restore both `tsreport-core` and `tsreport-react` from npm. No sibling repository checkout is required.

## Repository structure

| Path | Contents |
| --- | --- |
| `src/` | Next.js Editor, REST API, MCP, server logic |
| `tests/` | Unit, integration, and real-server regression tests |
| `server/` | Docker development, build, and production startup configuration |
| `cli/` | Auxiliary scripts |

Related repositories:

| Repository | Contents |
| --- | --- |
| [`tsreport-core`](https://github.com/pontasan/tsreport-core) | A pure TypeScript report layout, rendering, PDF, and font engine |
| [`tsreport-editor`](https://github.com/pontasan/tsreport-editor) | This browser-based report designer and report server |
| [`tsreport-sdk`](https://github.com/pontasan/tsreport-sdk) | A zero-dependency TypeScript SDK for the print/preview API |
| [`tsreport-react`](https://github.com/pontasan/tsreport-react) | A React preview UI that uses `tsreport-core` |

## License

tsreport-editor is available under either the [MIT License](./LICENSE-MIT) or the [Apache License 2.0](./LICENSE-APACHE), at the user's option (SPDX: `MIT OR Apache-2.0`).
