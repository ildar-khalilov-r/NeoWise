import { createServer } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const topics = new Set(["delivery", "pricing", "other"]);

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function handleTriage(request, response) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);

  let input;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return json(response, 400, { status: "invalid_input" });
  }
  const text = input?.text;
  if (typeof text !== "string" || !text.trim()) {
    return json(response, 400, { status: "invalid_input" });
  }

  let result;
  try {
    result = JSON.parse(await classify(text, { signal: AbortSignal.timeout(300) }));
  } catch {
    result = null;
  }

  const { topic, draft } = result ?? {};
  if (!topics.has(topic) || typeof draft !== "string" || !draft.trim()) {
    return json(response, 200, { status: "manual_review", topic: null, draft: null });
  }
  return json(response, 200, { status: "ready", topic, draft });
}

export function createAppServer() {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      await handleTriage(request, response);
    } catch {
      json(response, 500, { status: "server_error" });
    }
  });
}

const entryPath = process.argv[1];
if (entryPath) {
  // Node can keep the junction path in argv while resolving the module URL to the real path.
  const resolvedEntryPath = await realpath(entryPath).catch(() => entryPath);
  if ([entryPath, resolvedEntryPath].some((path) => import.meta.url === pathToFileURL(path).href)) {
    createAppServer().listen(Number(process.env.PORT || 3000), "127.0.0.1");
  }
}
