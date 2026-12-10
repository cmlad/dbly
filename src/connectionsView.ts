import * as vscode from "vscode";
import {
  getExplorerChildren,
  type ExplorerDataLoader,
  type ExplorerNode,
} from "./explorerTree";

export class ConnectionsTreeProvider
  implements vscode.TreeDataProvider<ExplorerNode>, vscode.Disposable
{
  private readonly changeEmitter = new vscode.EventEmitter<
    ExplorerNode | undefined | void
  >();

  public readonly onDidChangeTreeData = this.changeEmitter.event;

  public constructor(
    private readonly loader: ExplorerDataLoader,
    private readonly formatError: (error: unknown) => string,
  ) {}

  public refresh(node?: ExplorerNode): void {
    this.changeEmitter.fire(node);
  }

  public dispose(): void {
    this.changeEmitter.dispose();
  }

  public getTreeItem(node: ExplorerNode): vscode.TreeItem {
    if (node.kind === "connection") {
      const item = new vscode.TreeItem(
        node.connectionName,
        vscode.TreeItemCollapsibleState.Collapsed,
      );
      item.id = JSON.stringify(["connection", node.connectionName]);
      item.description = node.connection.type;
      item.tooltip =
        node.connection.type === "bigquery"
          ? `${node.connection.project}.${node.connection.dataset}`
          : `${node.connection.host}:${node.connection.port}/${node.connection.database}`;
      item.iconPath = new vscode.ThemeIcon("database");
      item.contextValue = "dblyConnection";
      return item;
    }

    if (node.kind === "schema") {
      const item = new vscode.TreeItem(
        node.schema,
        vscode.TreeItemCollapsibleState.Collapsed,
      );
      item.id = JSON.stringify(["schema", node.connectionName, node.schema]);
      item.description = node.isDefault ? "default" : undefined;
      item.tooltip = `${node.connectionName} · ${node.schema}`;
      item.iconPath = new vscode.ThemeIcon("symbol-namespace");
      item.contextValue = "dblySchema";
      return item;
    }

    const item = new vscode.TreeItem(
      node.table,
      vscode.TreeItemCollapsibleState.None,
    );
    item.id = JSON.stringify([
      "table",
      node.connectionName,
      node.schema,
      node.table,
    ]);
    item.tooltip = node.fullName;
    item.iconPath = new vscode.ThemeIcon("table");
    item.contextValue = "dblyTable";
    return item;
  }

  public async getChildren(node?: ExplorerNode): Promise<ExplorerNode[]> {
    try {
      return await getExplorerChildren(this.loader, node);
    } catch (error) {
      void vscode.window.showErrorMessage(this.formatError(error));
      return [];
    }
  }
}
