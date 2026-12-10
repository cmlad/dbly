import assert from "node:assert/strict";
import test from "node:test";
import { toMarkdown } from "./markdown";

test("formats headers, separator, and rows as a markdown table", () => {
  assert.equal(
    toMarkdown(
      ["id", "name", "active", "note"],
      [
        [1, "Alice", true, null],
        [2, "Bob", false, "ok"],
      ],
    ),
    [
      "| id | name | active | note |",
      "| --- | --- | --- | --- |",
      "| 1 | Alice | true |  |",
      "| 2 | Bob | false | ok |",
      "",
    ].join("\n"),
  );
});

test("escapes pipes, preceding backslashes, and newlines in headers and cells", () => {
  assert.equal(
    toMarkdown(
      ["a|b", "multi\nline"],
      [["x|y", "1\\|2"], ["r1\r\nr2\rr3", "C:\\path"]],
    ),
    [
      "| a\\|b | multi<br>line |",
      "| --- | --- |",
      "| x\\|y | 1\\\\\\|2 |",
      "| r1<br>r2<br>r3 | C:\\path |",
      "",
    ].join("\n"),
  );
});

test("returns empty string when there are no columns and header-only when there are no rows", () => {
  assert.equal(toMarkdown([], []), "");
  assert.equal(toMarkdown(["a", "b"], []), "| a | b |\n| --- | --- |\n");
});
