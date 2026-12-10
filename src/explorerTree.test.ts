import assert from "node:assert/strict";
import test from "node:test";
import type { ConnectionConfig } from "./config";
import {
  getExplorerChildren,
  type ConnectionNode,
  type ExplorerDataLoader,
  type SchemaNode,
} from "./explorerTree";

const CONNECTIONS: Record<string, ConnectionConfig> = {
  warehouse: {
    type: "bigquery",
    project: "my-project",
    dataset: "reporting",
    auth: { type: "adc" },
  },
  app: {
    type: "postgres",
    host: "localhost",
    port: 5432,
    user: "dbly",
    database: "app_dev",
    schema: "public",
    sslmode: "disable",
  },
};

test("root loads only connections without querying schemas or tables", async () => {
  let schemaCalls = 0;
  let tableCalls = 0;
  const loader: ExplorerDataLoader = {
    loadConnections: async () => CONNECTIONS,
    listSchemas: async () => {
      schemaCalls += 1;
      return [];
    },
    listTables: async () => {
      tableCalls += 1;
      return [];
    },
  };

  const nodes = await getExplorerChildren(loader);

  assert.deepEqual(
    nodes.map((node) => (node.kind === "connection" ? node.connectionName : "")),
    ["app", "warehouse"],
  );
  assert.equal(schemaCalls, 0);
  assert.equal(tableCalls, 0);
});

test("expanding a connection loads only its schemas with default first", async () => {
  let tableCalls = 0;
  const seenConnections: string[] = [];
  const loader: ExplorerDataLoader = {
    loadConnections: async () => CONNECTIONS,
    listSchemas: async (connectionName) => {
      seenConnections.push(connectionName);
      return ["raw", "reporting", "analytics"];
    },
    listTables: async () => {
      tableCalls += 1;
      return [];
    },
  };

  const connectionNode: ConnectionNode = {
    kind: "connection",
    connectionName: "warehouse",
    connection: CONNECTIONS.warehouse,
  };
  const nodes = await getExplorerChildren(loader, connectionNode);

  assert.deepEqual(seenConnections, ["warehouse"]);
  assert.equal(tableCalls, 0);
  assert.deepEqual(
    nodes.map((node) =>
      node.kind === "schema"
        ? { schema: node.schema, isDefault: node.isDefault }
        : null,
    ),
    [
      { schema: "reporting", isDefault: true },
      { schema: "analytics", isDefault: false },
      { schema: "raw", isDefault: false },
    ],
  );
});

test("expanding a schema loads sorted tables with schema-qualified fullName", async () => {
  const seenSchemas: string[] = [];
  const loader: ExplorerDataLoader = {
    loadConnections: async () => CONNECTIONS,
    listSchemas: async () => [],
    listTables: async (_connectionName, _connection, schema) => {
      seenSchemas.push(schema);
      return ["orders", "customers", "orders"];
    },
  };

  const schemaNode: SchemaNode = {
    kind: "schema",
    connectionName: "warehouse",
    connection: CONNECTIONS.warehouse,
    schema: "reporting",
    isDefault: true,
  };
  const nodes = await getExplorerChildren(loader, schemaNode);

  assert.deepEqual(seenSchemas, ["reporting"]);
  assert.deepEqual(nodes, [
    {
      kind: "table",
      connectionName: "warehouse",
      schema: "reporting",
      table: "customers",
      fullName: "reporting.customers",
    },
    {
      kind: "table",
      connectionName: "warehouse",
      schema: "reporting",
      table: "orders",
      fullName: "reporting.orders",
    },
  ]);

  assert.deepEqual(await getExplorerChildren(loader, nodes[0]), []);
});
