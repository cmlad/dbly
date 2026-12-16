# DBly

A small VS Code query runner for PostgreSQL and BigQuery. Open a `.sql` file, pick a connection, put the cursor in a statement, press <kbd>Cmd</kbd>+<kbd>Enter</kbd>, and the results show up in a table.

DBly uses VS Code's built-in SQL language mode. It does not add syntax highlighting or autocomplete.

## Install

```sh
npm install
npx @vscode/vsce package --allow-missing-repository --skip-license
code --install-extension dbly-0.0.1.vsix --force
```

Then reload VS Code (**Developer: Reload Window**). Requires VS Code 1.101 or newer.

## Configuration

Connections live in `~/config/dbly.yaml` (note: `~/config`, not `~/.config`). The key under `connections` is the connection name:

```yaml
connections:
  local-app:
    type: postgres
    host: localhost
    port: 5432          # optional, default 5432
    sslmode: require    # optional: disable (default), require (encrypt, no cert check), verify-full
    user: app_user
    database: app_development
    schema: public      # initial search_path

  warehouse:
    type: bigquery
    project: my-gcp-project
    dataset: reporting  # default dataset for unqualified table names
    location: US        # optional

  warehouse-keyfile:
    type: bigquery
    project: my-gcp-project
    dataset: reporting
    auth:
      type: keyfile
      path: /absolute/path/to/service-account.json
```

The file is re-read on every command, so edits apply without restarting VS Code.

### Credentials

- **PostgreSQL:** passwords are never stored in the YAML file. Run **DBly: Set Connection Password** to store one in VS Code SecretStorage (encrypted; on macOS protected by the Keychain).
- **BigQuery:** uses Application Default Credentials unless `auth.type: keyfile` is set. For ADC run `gcloud auth application-default login`.

## Usage

| Command | What it does |
| --- | --- |
| **DBly: Select Connection** | Writes `-- dbly: <name>` on line 1 of the file. This comment is how a file remembers its connection. |
| **DBly: Run Current Statement** (<kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>Enter</kbd>) | Runs the selection if there is one, otherwise the paragraph (block of non-blank lines) under the cursor. |
| **DBly: Set Connection Password** | Stores a PostgreSQL password and closes sessions using that connection. |
| **DBly: Reconnect** | Kills the file's PostgreSQL session (see below). |

DBly does not parse SQL or split on semicolons. If a run contains several PostgreSQL statements, only the last result is shown.

### Sidebar explorer

Open the **DBly** Activity Bar tab to browse connections, schemas/datasets, and tables. Schemas and tables load lazily only when you expand their parent node. Right-click a table and choose **Copy full name** to copy `schema.table`.

### Results panel

- One results panel is reused for the latest run. It opens in the editor group below (adding a tab if a group already exists there, even when empty, or creating one below) without taking focus; if you move it elsewhere, it stays there.
- The header shows the connection name, green **Success** / red **Failure** status, row count and duration, and a **Show Query** button that toggles a textbox showing the executed SQL.
- Cells are single-line and truncated at 300px. Hover a cell to see the full value and a **Copy** button.
- Drag a header's right edge to resize a column; double-click the edge to fit the column to its content.
- **Copy CSV** and **Copy Markdown** copy the full result to the clipboard; **CSV to File** saves it to a file; **CSV to Editor** opens it as an unsaved CSV document; **Markdown to Editor** opens it as an unsaved Markdown table.
- All rows are loaded; there is no row limit or paging, so very large results use a lot of memory.
- Errors show the message plus full details (error type, driver fields such as PostgreSQL code/detail/hint, nested errors, stack). **Copy error** copies all of it; passwords, tokens, and HTTP auth headers are left out.

## PostgreSQL sessions and transactions

Each SQL file gets its own long-lived PostgreSQL session, opened on its first run. Runs in one file are queued and share that session, so you can execute `BEGIN`, then statements one by one, then `COMMIT` or `ROLLBACK`. Different files have independent sessions.

- The configured schema is set as `search_path` once when the session opens; your own `SET search_path` persists.
- Changing the file's connection, the connection's config, or its password replaces the session.
- Closing the file closes its session and rolls back any open transaction.
- If the connection drops, DBly warns that any open transaction was lost; the next run reconnects.

> **Warning:** an open transaction holds its locks until you commit, roll back, reconnect, or close the file.

**DBly: Reconnect** resets the file's session. If a query is running, DBly terminates the server backend (`pg_terminate_backend`) from a short-lived second connection before closing the session. A statement may still have finished just before it was killed, so check its effects before retrying. The next run opens a fresh session.

BigQuery has no session; each run is an independent query job.

## Development

```sh
npm install
npm run check   # type-check
npm test        # unit tests
npm run build   # bundle to dist/extension.js
```

Press F5 in VS Code to launch an Extension Development Host with the extension loaded.
