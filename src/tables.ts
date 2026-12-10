import { Client, type ClientConfig } from "pg";
import type { PostgresConnectionConfig } from "./config";
import { buildPostgresClientConfig } from "./postgresSessions";

export interface SchemaPickItem {
  label: string;
  description?: string;
}

type ClientFactory = (config: ClientConfig) => Client;

export function buildSchemaPickItems(
  schemas: readonly string[],
  defaultSchema?: string,
): SchemaPickItem[] {
  const unique = [...new Set(schemas)].sort((left, right) =>
    left.localeCompare(right),
  );
  if (defaultSchema === undefined || !unique.includes(defaultSchema)) {
    return unique.map((label) => ({ label }));
  }
  return [
    { label: defaultSchema, description: "default" },
    ...unique
      .filter((label) => label !== defaultSchema)
      .map((label) => ({ label })),
  ];
}

export async function listPostgresSchemas(
  config: PostgresConnectionConfig,
  password: string | undefined,
  createClient: ClientFactory = (clientConfig) => new Client(clientConfig),
): Promise<string[]> {
  return withPostgresClient(config, password, createClient, async (client) => {
    const result = await client.query<{ schema_name: string }>({
      text: `SELECT nspname AS schema_name
FROM pg_catalog.pg_namespace
WHERE LEFT(nspname, 3) <> 'pg_'
  AND nspname <> 'information_schema'
ORDER BY nspname`,
    });
    return result.rows.map((row) => row.schema_name);
  });
}

export async function listPostgresTables(
  config: PostgresConnectionConfig,
  password: string | undefined,
  schema: string,
  createClient: ClientFactory = (clientConfig) => new Client(clientConfig),
): Promise<string[]> {
  return withPostgresClient(config, password, createClient, async (client) => {
    const result = await client.query<{ table_name: string }>({
      text: `SELECT c.relname AS table_name
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = $1
  AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
ORDER BY c.relname`,
      values: [schema],
    });
    return result.rows.map((row) => row.table_name);
  });
}

async function withPostgresClient<T>(
  config: PostgresConnectionConfig,
  password: string | undefined,
  createClient: ClientFactory,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const client = createClient(buildPostgresClientConfig(config, password));
  client.on("error", () => undefined);
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}
