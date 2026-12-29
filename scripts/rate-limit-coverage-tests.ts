import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

/**
 * Every route a signed-in user can write through is rate limited, before it reads the request or touches the database.
 * Seven of them were not, and nothing said so (found 2026-12-28).
 */
const API = join(import.meta.dirname, "..", "src", "app", "api");

/** Routes with another gate: an administrator's check, or the sender's signature. */
const OTHERWISE_GUARDED = [/^admin\//, /^webhooks\//];

const routes = readdirSync(API, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith("route.ts") && !OTHERWISE_GUARDED.some((guarded) => guarded.test(file)));

const handlers = routes.flatMap((file) => {
  const source = readFileSync(join(API, file), "utf8");
  return source
    .split(/^export async function /m)
    .slice(1)
    .map((body) => ({ name: `${body.slice(0, body.indexOf("("))} ${relative(".", file)}`, body }))
    .filter(({ name }) => /^(POST|PUT|PATCH|DELETE) /.test(name));
});

test("the write routes are found", () => {
  assert.ok(handlers.length >= 13, `only ${handlers.length} found`);
});

for (const { name, body } of handlers) {
  test(`${name} is rate limited before it does any work`, () => {
    const limited = body.search(/await rateLimit\(/);
    assert.notEqual(limited, -1, "no rate limit");
    assert.match(body.slice(limited), /^[^\n]*\n\s*if \(!\w+\.success\) return \w+\.response;/, "its answer is not returned");
    const work = body.search(/\b(req|request)\.(json|formData|text)\(|\bdb\.|getOrCreateUser\(/);
    assert.ok(work === -1 || limited < work, "the limit comes after the work");
  });
}
