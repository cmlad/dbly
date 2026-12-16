import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { DriverResult } from "./database";
import {
  copyResultAsCsv,
  copyResultAsMarkdown,
  openResultAsCsv,
  openResultAsMarkdown,
  saveResultAsCsv,
} from "./resultsExport";

export interface RunSuccess extends DriverResult {
  status: "success";
  connectionName: string;
  sql: string;
  durationMs: number;
}

export interface RunFailure {
  status: "error";
  connectionName: string;
  sql: string;
  durationMs: number;
  message: string;
  /** Full error dump (type, driver fields, nested errors, stack) for display and copy. */
  detail: string;
}

interface RunRunning {
  status: "running";
  connectionName: string;
  sql: string;
}

type PanelState = RunRunning | RunSuccess | RunFailure;

export class ResultsPanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private panelDisposables: vscode.Disposable[] = [];
  private creatingPanel: Promise<void> | undefined;
  private nextRunId = 0;
  private currentRunId = 0;
  private currentState: PanelState | undefined;
  private exportResult: DriverResult | undefined;
  private webviewReady = false;
  private disposed = false;

  public reserveRun(): number {
    this.nextRunId += 1;
    return this.nextRunId;
  }

  public beginRun(runId: number): void {
    if (runId > this.currentRunId) {
      this.currentRunId = runId;
      this.exportResult = undefined;
    }
  }

  public async showRunning(
    runId: number,
    connectionName: string,
    sql: string,
  ): Promise<void> {
    if (!this.isCurrentRun(runId)) {
      return;
    }
    await this.ensurePanel();
    if (!this.isCurrentRun(runId) || this.panel === undefined) {
      return;
    }
    this.currentState = { status: "running", connectionName, sql };
    this.postCurrentState();
  }

  public showResult(runId: number, success: RunSuccess): void {
    if (!this.isCurrentRun(runId) || this.panel === undefined) {
      return;
    }
    this.currentState = success;
    this.exportResult = {
      columns: success.columns,
      rows: success.rows,
      rowCount: success.rowCount,
    };
    this.postCurrentState();
  }

  public showFailure(runId: number, failure: RunFailure): void {
    if (!this.isCurrentRun(runId) || this.panel === undefined) {
      return;
    }
    this.currentState = failure;
    this.exportResult = undefined;
    this.postCurrentState();
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.panel?.dispose();
    this.clearPanel();
  }

  private async ensurePanel(): Promise<void> {
    if (this.disposed) {
      return;
    }
    if (this.creatingPanel !== undefined) {
      await this.creatingPanel;
    }
    if (this.disposed) {
      return;
    }
    if (this.panel !== undefined) {
      // Keep the panel wherever the user moved it.
      this.panel.reveal(undefined, true);
      return;
    }

    const create = this.createPanelBelow();
    this.creatingPanel = create;
    try {
      await create;
    } finally {
      if (this.creatingPanel === create) {
        this.creatingPanel = undefined;
      }
    }
  }

  private async createPanelBelow(): Promise<void> {
    const sourceEditor = vscode.window.activeTextEditor;
    const sourceColumn = sourceEditor?.viewColumn;
    const sourceSelection = sourceEditor?.selection;

    const panel = vscode.window.createWebviewPanel(
      "dblyResults",
      "DBly Results",
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
      { enableScripts: true, localResourceRoots: [] },
    );

    let panelDisposed = false;
    this.panel = panel;
    this.webviewReady = false;
    this.panelDisposables = [
      panel.onDidDispose(() => {
        panelDisposed = true;
        if (this.panel === panel) {
          this.clearPanel();
        }
      }),
      panel.webview.onDidReceiveMessage((message: unknown) => {
        void this.handleMessage(message);
      }),
    ];

    const becameActive = await waitUntilPanelActive(panel);
    if (this.disposed || panelDisposed || this.panel !== panel) {
      panel.dispose();
      return;
    }

    if (becameActive) {
      try {
        // Moves into an existing group below (even if empty), or creates one below.
        await vscode.commands.executeCommand(
          "workbench.action.moveEditorToBelowGroup",
        );
      } catch {
        // Keep the panel where VS Code opened it if moving fails.
      }
    }

    if (this.disposed || panelDisposed || this.panel !== panel) {
      panel.dispose();
      return;
    }

    panel.webview.html = this.getHtml(panel.webview);

    if (sourceEditor !== undefined && !sourceEditor.document.isClosed) {
      try {
        await vscode.window.showTextDocument(sourceEditor.document, {
          ...(sourceColumn === undefined ? {} : { viewColumn: sourceColumn }),
          ...(sourceSelection === undefined ? {} : { selection: sourceSelection }),
          preserveFocus: false,
        });
      } catch {
        // Restoring focus is best effort.
      }
    }
  }

  private isCurrentRun(runId: number): boolean {
    return runId === this.currentRunId;
  }

  private postCurrentState(): void {
    if (
      this.panel === undefined ||
      !this.webviewReady ||
      this.currentState === undefined
    ) {
      return;
    }
    void this.panel.webview.postMessage(this.currentState);
  }

  private async handleMessage(message: unknown): Promise<void> {
    if (
      message !== null &&
      typeof message === "object" &&
      "type" in message &&
      message.type === "ready"
    ) {
      this.webviewReady = true;
      this.postCurrentState();
      return;
    }

    if (
      message !== null &&
      typeof message === "object" &&
      "type" in message &&
      message.type === "copy" &&
      "text" in message &&
      typeof message.text === "string"
    ) {
      await vscode.env.clipboard.writeText(message.text);
      return;
    }

    if (this.exportResult === undefined) {
      return;
    }

    try {
      if (
        message !== null &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "exportCsv"
      ) {
        await saveResultAsCsv(this.exportResult);
      } else if (
        message !== null &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "openCsv"
      ) {
        await openResultAsCsv(this.exportResult);
      } else if (
        message !== null &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "openMarkdown"
      ) {
        await openResultAsMarkdown(this.exportResult);
      } else if (
        message !== null &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "copyCsv"
      ) {
        await copyResultAsCsv(this.exportResult);
      } else if (
        message !== null &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "copyMarkdown"
      ) {
        await copyResultAsMarkdown(this.exportResult);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await vscode.window.showErrorMessage(`DBly export failed: ${detail}`);
    }
  }

  private clearPanel(): void {
    for (const disposable of this.panelDisposables) {
      disposable.dispose();
    }
    this.panelDisposables = [];
    this.panel = undefined;
    this.currentState = undefined;
    this.exportResult = undefined;
    this.webviewReady = false;
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString("base64");
    const csp = [
      "default-src 'none'",
      `style-src 'nonce-${nonce}'`,
      `script-src 'nonce-${nonce}'`,
      `img-src ${webview.cspSource}`,
    ].join("; ");

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DBly Results</title>
  <style nonce="${nonce}">
    html, body { height: 100%; }
    body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); margin: 0; padding: 8px 12px 0; box-sizing: border-box; display: flex; flex-direction: column; }
    header { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 8px; flex: none; }
    #meta { white-space: pre-wrap; }
    #connection { font-weight: 600; }
    #status, #status-sep, #summary-sep { display: none; }
    #status { font-weight: 600; }
    #status.status-success { display: inline; color: var(--vscode-testing-iconPassed, #2ea043); }
    #status.status-failure { display: inline; color: var(--vscode-testing-iconFailed, var(--vscode-errorForeground, #f14c4c)); }
    #error { white-space: pre-wrap; }
    #toggle-query { display: none; }
    #query-box { display: none; flex: none; margin-bottom: 8px; }
    #query-text { display: block; width: 100%; box-sizing: border-box; max-height: 40vh; resize: vertical; padding: 6px 8px; font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); }
    #error { color: var(--vscode-errorForeground); font-weight: 600; }
    #error-box { display: none; flex: 1; min-height: 0; overflow: auto; padding-bottom: 8px; }
    #error-box button { margin: 8px 0; }
    #error-detail { margin: 0; white-space: pre-wrap; font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); color: var(--vscode-descriptionForeground); }
    #actions { display: none; gap: 8px; }
    button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; padding: 5px 10px; cursor: pointer; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button[aria-expanded="true"] { outline: 1px solid var(--vscode-focusBorder); }
    .table-wrap { overflow: auto; flex: 1; min-height: 0; }
    table { border-collapse: collapse; }
    th, td { border: 1px solid var(--vscode-panel-border); padding: 4px 8px; text-align: left; white-space: nowrap; vertical-align: top; position: relative; }
    .value { display: block; max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .copy { display: none; position: absolute; top: 1px; right: 1px; padding: 1px 6px; font-size: 11px; }
    td:hover .copy { display: block; }
    th { position: sticky; top: 0; z-index: 2; background: var(--vscode-editorGroupHeader-tabsBackground, var(--vscode-sideBar-background, var(--vscode-editor-background))); box-shadow: inset 0 -1px 0 var(--vscode-panel-border); }
    .rownum { color: var(--vscode-descriptionForeground); text-align: right; user-select: none; }
    .resizer { position: absolute; top: 0; right: -3px; bottom: 0; width: 6px; cursor: col-resize; z-index: 1; }
    .resizer:hover, body.resizing .resizer { background: var(--vscode-focusBorder); }
    body.resizing { cursor: col-resize; user-select: none; }
  </style>
  <style id="columns" nonce="${nonce}"></style>
</head>
<body>
  <header>
    <span id="meta"><span id="connection"></span><span id="status-sep"> · </span><span id="status"></span><span id="summary-sep"> · </span><span id="summary"></span></span>
    <button id="toggle-query" type="button" aria-expanded="false">Show Query</button>
    <span id="actions">
      <button id="copy-csv" type="button">Copy CSV</button>
      <button id="copy-markdown" type="button">Copy Markdown</button>
      <button id="export" type="button">CSV to File</button>
      <button id="open-csv" type="button">CSV to Editor</button>
      <button id="open-markdown" type="button">Markdown to Editor</button>
    </span>
  </header>
  <div id="query-box">
    <textarea id="query-text" readonly spellcheck="false"></textarea>
  </div>
  <div id="error-box">
    <div id="error"></div>
    <button id="copy-error" type="button">Copy error</button>
    <pre id="error-detail"></pre>
  </div>
  <div class="table-wrap"><table id="table"></table></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const connection = document.getElementById('connection');
    const statusSep = document.getElementById('status-sep');
    const status = document.getElementById('status');
    const summarySep = document.getElementById('summary-sep');
    const summary = document.getElementById('summary');
    const toggleQuery = document.getElementById('toggle-query');
    const queryBox = document.getElementById('query-box');
    const queryText = document.getElementById('query-text');
    const actions = document.getElementById('actions');
    const error = document.getElementById('error');
    const errorBox = document.getElementById('error-box');
    const errorDetail = document.getElementById('error-detail');
    const copyError = document.getElementById('copy-error');
    const table = document.getElementById('table');
    const tableWrap = table.parentElement;

    toggleQuery.addEventListener('click', () => {
      const expanded = queryBox.style.display === 'block';
      queryBox.style.display = expanded ? 'none' : 'block';
      toggleQuery.setAttribute('aria-expanded', String(!expanded));
    });
    const copyCsv = document.getElementById('copy-csv');
    const copyMarkdown = document.getElementById('copy-markdown');
    let copyCsvTimer = null;
    let copyMarkdownTimer = null;
    copyCsv.addEventListener('click', () => {
      vscode.postMessage({ type: 'copyCsv' });
      copyCsv.textContent = 'Copied CSV';
      clearTimeout(copyCsvTimer);
      copyCsvTimer = setTimeout(() => { copyCsv.textContent = 'Copy CSV'; }, 1500);
    });
    copyMarkdown.addEventListener('click', () => {
      vscode.postMessage({ type: 'copyMarkdown' });
      copyMarkdown.textContent = 'Copied Markdown';
      clearTimeout(copyMarkdownTimer);
      copyMarkdownTimer = setTimeout(() => { copyMarkdown.textContent = 'Copy Markdown'; }, 1500);
    });
    document.getElementById('export').addEventListener('click', () => vscode.postMessage({ type: 'exportCsv' }));
    document.getElementById('open-csv').addEventListener('click', () => vscode.postMessage({ type: 'openCsv' }));
    document.getElementById('open-markdown').addEventListener('click', () => vscode.postMessage({ type: 'openMarkdown' }));
    copyError.addEventListener('click', () => {
      vscode.postMessage({ type: 'copy', text: error.textContent + '\\n\\n' + errorDetail.textContent });
      copyError.textContent = 'Copied';
    });

    // One shared copy button, moved into whichever cell is hovered.
    const copyButton = document.createElement('button');
    copyButton.className = 'copy';
    copyButton.type = 'button';
    copyButton.textContent = 'Copy';
    table.addEventListener('mouseover', (event) => {
      const cell = event.target instanceof Element ? event.target.closest('td:not(.rownum)') : null;
      if (cell !== null && copyButton.parentElement !== cell) {
        copyButton.textContent = 'Copy';
        cell.appendChild(copyButton);
      }
    });
    copyButton.addEventListener('click', () => {
      const value = copyButton.parentElement?.querySelector('.value');
      vscode.postMessage({ type: 'copy', text: value ? value.textContent : '' });
      copyButton.textContent = 'Copied';
    });

    // Column widths live in one CSS rule per column so dragging touches no cells.
    const columnSheet = document.getElementById('columns').sheet;
    let drag = null;
    table.addEventListener('mousedown', (event) => {
      if (!(event.target instanceof Element) || !event.target.classList.contains('resizer')) {
        return;
      }
      event.preventDefault();
      const header = event.target.parentElement;
      drag = {
        rule: columnSheet.cssRules[Number(header.dataset.column)],
        startX: event.clientX,
        startWidth: header.querySelector('.value').getBoundingClientRect().width,
      };
      document.body.classList.add('resizing');
    });
    document.addEventListener('mousemove', (event) => {
      if (drag === null) {
        return;
      }
      const width = Math.max(30, drag.startWidth + event.clientX - drag.startX) + 'px';
      drag.rule.style.width = width;
      drag.rule.style.maxWidth = width;
    });
    document.addEventListener('mouseup', () => {
      drag = null;
      document.body.classList.remove('resizing');
    });
    // Double-click a header edge to fit the column to its longest value.
    table.addEventListener('dblclick', (event) => {
      if (!(event.target instanceof Element) || !event.target.classList.contains('resizer')) {
        return;
      }
      const header = event.target.parentElement;
      const rule = columnSheet.cssRules[Number(header.dataset.column)];
      rule.style.width = '';
      rule.style.maxWidth = 'none';
    });

    window.addEventListener('message', (event) => {
      const state = event.data;
      connection.textContent = state.connectionName;
      statusSep.style.display = 'none';
      status.textContent = '';
      status.className = '';
      summarySep.style.display = 'none';
      summary.textContent = '';
      const sql = (state.sql || '').trimEnd();
      queryText.value = sql;
      queryText.rows = Math.min(12, Math.max(1, sql ? sql.split(/\\r?\\n/).length : 1));
      toggleQuery.style.display = sql ? 'inline-block' : 'none';
      error.textContent = '';
      errorDetail.textContent = '';
      errorBox.style.display = 'none';
      tableWrap.style.display = 'none';
      actions.style.display = 'none';
      clearTimeout(copyCsvTimer);
      clearTimeout(copyMarkdownTimer);
      copyCsv.textContent = 'Copy CSV';
      copyMarkdown.textContent = 'Copy Markdown';
      table.replaceChildren();

      if (state.status === 'running') {
        summarySep.style.display = 'inline';
        summary.textContent = 'Running…';
        return;
      }
      if (state.status === 'error') {
        statusSep.style.display = 'inline';
        status.textContent = 'Failure';
        status.className = 'status-failure';
        summarySep.style.display = 'inline';
        summary.textContent = Math.round(state.durationMs) + ' ms';
        error.textContent = state.message;
        errorDetail.textContent = state.detail;
        errorBox.style.display = 'block';
        copyError.textContent = 'Copy error';
        return;
      }
      statusSep.style.display = 'inline';
      status.textContent = 'Success';
      status.className = 'status-success';
      summarySep.style.display = 'inline';
      summary.textContent = state.rowCount + ' rows · ' + Math.round(state.durationMs) + ' ms';

      actions.style.display = 'flex';
      if (state.rows.length === 0) {
        return;
      }
      tableWrap.style.display = 'block';
      const headRow = document.createElement('tr');
      const numberHeader = document.createElement('th');
      numberHeader.className = 'rownum';
      numberHeader.textContent = '#';
      headRow.appendChild(numberHeader);
      while (columnSheet.cssRules.length > 0) {
        columnSheet.deleteRule(0);
      }
      state.columns.forEach((column, index) => {
        // +2: nth-child is 1-based and the row-number column comes first.
        columnSheet.insertRule('tr > :nth-child(' + (index + 2) + ') > .value {}', index);
        const cell = document.createElement('th');
        cell.dataset.column = String(index);
        const value = document.createElement('span');
        value.className = 'value';
        value.textContent = column;
        value.title = column;
        const resizer = document.createElement('div');
        resizer.className = 'resizer';
        cell.append(value, resizer);
        headRow.appendChild(cell);
      });
      const head = document.createElement('thead');
      head.appendChild(headRow);
      table.appendChild(head);

      const body = document.createElement('tbody');
      state.rows.forEach((row, rowIndex) => {
        const tableRow = document.createElement('tr');
        const number = document.createElement('td');
        number.className = 'rownum';
        number.textContent = String(rowIndex + 1);
        tableRow.appendChild(number);
        for (const raw of row) {
          const text = raw === null ? '' : String(raw);
          const cell = document.createElement('td');
          const value = document.createElement('span');
          value.className = 'value';
          value.textContent = text;
          value.title = text;
          cell.appendChild(value);
          tableRow.appendChild(cell);
        }
        body.appendChild(tableRow);
      });
      table.appendChild(body);
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}

function waitUntilPanelActive(
  panel: vscode.WebviewPanel,
  timeoutMs = 1_000,
): Promise<boolean> {
  if (panel.active) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (active: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      viewStateListener.dispose();
      disposeListener.dispose();
      resolve(active);
    };
    const timer = setTimeout(() => finish(panel.active), timeoutMs);
    const viewStateListener = panel.onDidChangeViewState((event) => {
      if (event.webviewPanel.active) {
        finish(true);
      }
    });
    const disposeListener = panel.onDidDispose(() => finish(false));
  });
}
