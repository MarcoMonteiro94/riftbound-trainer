/**
 * Mock local do Supabase Auth (GoTrue) para os E2E de conta sem rede/segredos
 * (#1003). O Next fala com ele via NEXT_PUBLIC_SUPABASE_URL em runtime. Mantém
 * usuários em memória; nunca é usado em produção.
 */
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const port = Number(process.env.MOCK_SUPABASE_PORT ?? 54399);

interface MockUser {
  readonly id: string;
  readonly email: string;
  readonly password: string;
  readonly confirmed: boolean;
  readonly metadata: Record<string, unknown>;
}

const seeded: MockUser[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    email: "player@riftbound.gg",
    password: "correcthorse",
    confirmed: true,
    metadata: { display_name: "Player One" },
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    email: "premium@riftbound.gg",
    password: "correcthorse",
    confirmed: true,
    metadata: { display_name: "Premium Patron" },
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    email: "pending@riftbound.gg",
    password: "correcthorse",
    confirmed: false,
    metadata: { display_name: "Pending Player" },
  },
];

const users = new Map(seeded.map((user) => [user.email.toLowerCase(), user]));
const accessTokens = new Map<string, MockUser>();
const refreshTokens = new Map<string, MockUser>();

function publicUser(user: MockUser) {
  const now = new Date().toISOString();
  return {
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: user.confirmed ? now : null,
    confirmed_at: user.confirmed ? now : null,
    phone: "",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: user.metadata,
    identities: [
      {
        identity_id: randomUUID(),
        id: user.id,
        user_id: user.id,
        identity_data: { email: user.email, sub: user.id },
        provider: "email",
        last_sign_in_at: now,
        created_at: now,
        updated_at: now,
        email: user.email,
      },
    ],
    created_at: now,
    updated_at: now,
    last_sign_in_at: now,
    is_anonymous: false,
  };
}

function session(user: MockUser) {
  const accessToken = `access-${randomUUID()}`;
  const refreshToken = `refresh-${randomUUID()}`;
  accessTokens.set(accessToken, user);
  refreshTokens.set(refreshToken, user);
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: refreshToken,
    user: publicUser(user),
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
  });
  res.end(payload);
}

function sendError(res: ServerResponse, status: number, code: string, msg: string) {
  sendJson(res, status, { code: status, error_code: code, msg, message: msg });
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function bearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim();
}

const server = createServer((req, res) => {
  void handle(req, res).catch((error: unknown) => {
    console.error("mock-supabase error", error);
    sendError(res, 500, "internal_error", "Mock error");
  });
});

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    });
    res.end();
    return;
  }
  if (url.pathname === "/health") {
    sendJson(res, 200, { ok: true });
    return;
  }
  if (url.pathname === "/auth/v1/logout") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (url.pathname === "/auth/v1/recover") {
    sendJson(res, 200, {});
    return;
  }
  if (url.pathname === "/auth/v1/user" && req.method === "GET") {
    const token = bearer(req);
    const user = token === null ? undefined : accessTokens.get(token);
    if (!user || !user.confirmed) {
      sendError(res, 401, "bad_jwt", "invalid JWT");
      return;
    }
    sendJson(res, 200, publicUser(user));
    return;
  }
  if (url.pathname === "/auth/v1/signup" && req.method === "POST") {
    const body = await readBody(req);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (email === "" || password === "") {
      sendError(res, 400, "validation_failed", "Email and password are required");
      return;
    }
    if (users.has(email)) {
      sendError(res, 422, "user_already_exists", "User already registered");
      return;
    }
    const metadata =
      typeof body.data === "object" && body.data !== null
        ? (body.data as Record<string, unknown>)
        : {};
    const user: MockUser = {
      id: randomUUID(),
      email,
      password,
      confirmed: !email.startsWith("confirm"),
      metadata,
    };
    users.set(email, user);
    if (!user.confirmed) {
      sendJson(res, 200, publicUser(user));
      return;
    }
    sendJson(res, 200, session(user));
    return;
  }
  if (url.pathname === "/auth/v1/token" && req.method === "POST") {
    const grant = url.searchParams.get("grant_type");
    const body = await readBody(req);
    if (grant === "refresh_token") {
      const refresh = typeof body.refresh_token === "string" ? body.refresh_token : "";
      const user = refreshTokens.get(refresh);
      if (!user) {
        sendError(res, 400, "refresh_token_not_found", "Invalid Refresh Token");
        return;
      }
      sendJson(res, 200, session(user));
      return;
    }
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const user = users.get(email);
    if (!user || user.password !== password) {
      sendError(res, 400, "invalid_credentials", "Invalid login credentials");
      return;
    }
    if (!user.confirmed) {
      sendError(res, 400, "email_not_confirmed", "Email not confirmed");
      return;
    }
    sendJson(res, 200, session(user));
    return;
  }
  sendError(res, 404, "not_found", "Not found");
}

server.listen(port, "127.0.0.1", () => {
  console.log(`mock-supabase listening on http://127.0.0.1:${port}`);
});
