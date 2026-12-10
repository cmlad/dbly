import type { CellValue } from "./database";

export function toMarkdown(columns: string[], rows: CellValue[][]): string {
  if (columns.length === 0) {
    return "";
  }

  const header = formatRow(columns);
  const separator = `| ${columns.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) =>
    formatRow(columns.map((_, index) => row[index] ?? null)),
  );
  return `${[header, separator, ...body].join("\n")}\n`;
}

function formatRow(cells: CellValue[]): string {
  return `| ${cells.map(formatCell).join(" | ")} |`;
}

function formatCell(value: CellValue): string {
  if (value === null) {
    return "";
  }

  return String(value)
    .replaceAll(/(\\*)\|/g, (_, slashes: string) => `${slashes}${slashes}\\|`)
    .replaceAll(/\r\n|\r|\n/g, "<br>");
}
