import type { ConnectionConfig } from "./config";
import { buildSchemaPickItems } from "./tables";

export interface ConnectionNode {
  kind: "connection";
  connectionName: string;
  connection: ConnectionConfig;
}

export interface SchemaNode {
  kind: "schema";
  connectionName: string;
  connection: ConnectionConfig;
  schema: string;
  isDefault: boolean;
}

export interface TableNode {
  kind: "table";
  connectionName: string;
  schema: string;
  table: string;
  fullName: string;
}

export type ExplorerNode = ConnectionNode | SchemaNode | TableNode;

export interface ExplorerDataLoader {
  loadConnections(): Promise<Record<string, ConnectionConfig>>;
  listSchemas(
    connectionName: string,
    connection: ConnectionConfig,
  ): Promise<string[]>;
  listTables(
    connectionName: string,
    connection: ConnectionConfig,
    schema: string,
  ): Promise<string[]>;
}

export async function getExplorerChildren(
  loader: ExplorerDataLoader,
  node?: ExplorerNode,
): Promise<ExplorerNode[]> {
  if (node === undefined) {
    const connections = await loader.loadConnections();
    return Object.keys(connections)
      .sort((left, right) => left.localeCompare(right))
      .map((connectionName) => ({
        kind: "connection",
        connectionName,
        connection: connections[connectionName],
      }));
  }

  if (node.kind === "connection") {
    const schemas = await loader.listSchemas(
      node.connectionName,
      node.connection,
    );
    const defaultSchema =
      node.connection.type === "bigquery"
        ? node.connection.dataset
        : node.connection.schema;
    return buildSchemaPickItems(schemas, defaultSchema).map((item) => ({
      kind: "schema",
      connectionName: node.connectionName,
      connection: node.connection,
      schema: item.label,
      isDefault: item.description === "default",
    }));
  }

  if (node.kind === "schema") {
    const tables = await loader.listTables(
      node.connectionName,
      node.connection,
      node.schema,
    );
    return [...new Set(tables)]
      .sort((left, right) => left.localeCompare(right))
      .map((table) => ({
        kind: "table",
        connectionName: node.connectionName,
        schema: node.schema,
        table,
        fullName: `${node.schema}.${table}`,
      }));
  }

  return [];
}
