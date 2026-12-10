import assert from "node:assert/strict";
import test from "node:test";
import type { Client, ClientConfig } from "pg";
import type { PostgresConnectionConfig } from "./config";
import {
  buildSchemaPickItems,
  listPostgresSchemas,
  listPostgresTables,
} from "./tables";

const CONNECTION: PostgresConnectionConfig = {
  type: "postgres",
  host: "localhost",
  port: 5432,
  user: "dbly",
  database: "dbly_test",
  schema: "public",
  sslmode: "require",
};

test("orders default schema first and sorts remaining schemas", () => {
  assert.deepEqual(
    buildSchemaPickItems(["zebra", "analytics", "public", "analytics"], "public"),
    [
      { label: "public", description: "default" },
      { label: "analytics" },
      { label: "zebra" },
    ],
  );
});

test("sorts all schemas when default schema is absent", () => {
  assert.deepEqual(buildSchemaPickItems(["b", "a"], "missing"), [
    { label: "a" },
    { label: "b" },
  ]);
});

test("lists postgres schemas and closes client", async () => {
  let seenConfig: ClientConfig | undefined;
  let ended = false;
  const fakeClient = {
    on: () => fakeClient,
    connect: async () => undefined,
    query: async () => ({
      rows: [{ schema_name: "analytics" }, { schema_name: "public" }],
    }),
    end: async () => {
      ended = true;
    },
  };

  const schemas = await listPostgresSchemas(CONNECTION, "secret", (config) => {
    seenConfig = config;
    return fakeClient as unknown as Client;
  });

  assert.deepEqual(schemas, ["analytics", "public"]);
  assert.equal(ended, true);
  assert.equal(seenConfig?.password, "secret");
  assert.deepEqual(seenConfig?.ssl, { rejectUnauthorized: false });
});

test("lists postgres tables with parameterized schema and closes on error", async () => {
  let seenValues: unknown[] | undefined;
  let ended = false;
  const fakeClient = {
    on: () => fakeClient,
    connect: async () => undefined,
    query: async (arg: { values?: unknown[] }) => {
      seenValues = arg.values;
      return {
        rows: [{ table_name: "events" }, { table_name: "users" }],
      };
    },
    end: async () => {
      ended = true;
    },
  };

  const tables = await listPostgresTables(
    CONNECTION,
    undefined,
    "analytics",
    () => fakeClient as unknown as Client,
  );

  assert.deepEqual(tables, ["events", "users"]);
  assert.deepEqual(seenValues, ["analytics"]);
  assert.equal(ended, true);

  let errorEnded = false;
  const failingClient = {
    on: () => failingClient,
    connect: async () => undefined,
    query: async () => {
      throw new Error("boom");
    },
    end: async () => {
      errorEnded = true;
    },
  };

  await assert.rejects(
    listPostgresTables(
      CONNECTION,
      undefined,
      "analytics",
      () => failingClient as unknown as Client,
    ),
    /boom/,
  );
  assert.equal(errorEnded, true);
});
