/**
 * Mock local do Supabase Auth (GoTrue) para os E2E de conta sem rede/segredos
 * (#1003). O Next fala com ele via NEXT_PUBLIC_SUPABASE_URL em runtime. Mantém
 * usuários em memória; nunca é usado em produção.
 */
import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const port = Number(process.env.MOCK_SUPABASE_PORT ?? 54399);
const adminSecret = process.env.SUPABASE_SECRET_KEY?.trim() ?? "";

interface MockUser {
  readonly id: string;
  email: string;
  readonly password: string;
  confirmed: boolean;
  metadata: Record<string, unknown>;
  provider?: "email" | "google";
  /** `auth.users.created_at` (#1209): contas antigas são beta; novas ficam de fora. */
  readonly createdAt?: string;
  /** `auth.users.last_sign_in_at`: null ao criar via admin, preenchido no 1º login (#1320). */
  lastSignInAt?: string | null;
}

const BETA_CREATED_AT = "2026-06-01T00:00:00.000Z";
const NEW_CREATED_AT = "2026-12-15T00:00:00.000Z";

interface PendingOAuthCode {
  readonly challenge: string;
  readonly method: string;
  readonly user: MockUser;
}

const GOOGLE_USER: MockUser = {
  id: "44444444-4444-4444-8444-444444444444",
  email: "google@riftbound.gg",
  password: "",
  confirmed: true,
  provider: "google",
  createdAt: BETA_CREATED_AT,
  metadata: {
    email: "google@riftbound.gg",
    email_verified: true,
    full_name: "Google Player",
    name: "Google Player",
    avatar_url: "https://lh3.googleusercontent.com/a/mock-google-avatar",
    provider_id: "mock-google-sub",
    sub: "mock-google-sub",
  },
};

const extraPlayers: MockUser[] = Array.from({ length: 24 }, (_, index) => ({
  id: `100000${String(index + 2).padStart(2, "0")}-0000-4000-8000-000000000000`,
  email: `e2e${index + 1}@riftbound.gg`,
  password: "correcthorse",
  confirmed: true,
  metadata: { display_name: `E2E Player ${index + 1}` },
  createdAt: BETA_CREATED_AT,
}));

const seeded: MockUser[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    email: "player@riftbound.gg",
    password: "correcthorse",
    confirmed: true,
    metadata: { display_name: "Player One" },
    createdAt: BETA_CREATED_AT,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    email: "premium@riftbound.gg",
    password: "correcthorse",
    confirmed: true,
    metadata: { display_name: "Premium Patron" },
    createdAt: BETA_CREATED_AT,
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    email: "pending@riftbound.gg",
    password: "correcthorse",
    confirmed: false,
    metadata: { display_name: "Pending Player" },
    createdAt: BETA_CREATED_AT,
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    email: "new@riftbound.gg",
    password: "correcthorse",
    confirmed: true,
    metadata: { display_name: "New Player" },
    createdAt: NEW_CREATED_AT,
  },
  {
    id: "66666666-6666-4666-8666-666666666666",
    email: "allowlisted@riftbound.gg",
    password: "correcthorse",
    confirmed: true,
    metadata: { display_name: "Allowlisted Player" },
    createdAt: NEW_CREATED_AT,
  },
  ...extraPlayers,
];

const users = new Map(seeded.map((user) => [user.email.toLowerCase(), user]));
const accessTokens = new Map<string, MockUser>();
const refreshTokens = new Map<string, MockUser>();
const pendingOAuthCodes = new Map<string, PendingOAuthCode>();
let nextGithubIssueNumber = 1000;
let signupCalls = 0;

/** Autoriza só com a `SUPABASE_SECRET_KEY` configurada no processo do mock (#1320). */
function requireAdminSecret(req: IncomingMessage, res: ServerResponse): boolean {
  const header = req.headers.authorization;
  const token =
    typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (adminSecret === "" || token !== adminSecret) {
    sendError(res, 401, "bad_jwt", "Invalid API key");
    return false;
  }
  return true;
}

function findUserById(id: string): MockUser | undefined {
  for (const user of users.values()) if (user.id === id) return user;
  return undefined;
}

function googleMetadataFor(user: MockUser): Record<string, unknown> {
  if (user.email.toLowerCase() === GOOGLE_USER.email.toLowerCase()) {
    return { ...GOOGLE_USER.metadata };
  }
  const local = user.email.split("@")[0] ?? "player";
  const name =
    local
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => (part[0]?.toUpperCase() ?? "") + part.slice(1))
      .join(" ") || "Google Player";
  return {
    email: user.email,
    email_verified: true,
    full_name: name,
    name,
    avatar_url: `https://lh3.googleusercontent.com/a/mock-${user.id}`,
    provider_id: `mock-google-${user.id}`,
    sub: `mock-google-${user.id}`,
  };
}

const FEEDBACK_BUCKET = "feedback-screenshots";
const storageObjects = new Map<string, { readonly bytes: Buffer; readonly contentType: string }>();

function publicUser(user: MockUser) {
  const now = new Date().toISOString();
  const provider = user.provider ?? "email";
  const identityData: Record<string, unknown> = { email: user.email, sub: user.id };
  if (provider === "google") {
    identityData.email_verified = true;
    identityData.full_name = user.metadata.full_name;
    identityData.name = user.metadata.name;
    identityData.avatar_url = user.metadata.avatar_url;
  }
  return {
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: user.confirmed ? now : null,
    confirmed_at: user.confirmed ? now : null,
    phone: "",
    app_metadata: { provider, providers: [provider] },
    user_metadata: user.metadata,
    identities: [
      {
        identity_id: randomUUID(),
        id: user.id,
        user_id: user.id,
        identity_data: identityData,
        provider,
        last_sign_in_at: now,
        created_at: user.createdAt ?? now,
        updated_at: now,
        email: user.email,
      },
    ],
    created_at: user.createdAt ?? now,
    updated_at: now,
    last_sign_in_at: user.lastSignInAt === undefined ? now : user.lastSignInAt,
    is_anonymous: false,
  };
}

function session(user: MockUser) {
  user.lastSignInAt = new Date().toISOString();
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

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = (await readRawBody(req)).toString("utf8");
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
  if (url.pathname === "/test/state" && req.method === "GET") {
    sendJson(res, 200, { signupCalls });
    return;
  }
  // Mock mínimo da API do GitHub para os E2E do feedback (#1210): o app aponta
  // GITHUB_API_URL para este servidor; nunca toca o GitHub real.
  if (
    req.method === "POST" &&
    url.pathname.startsWith("/github/repos/") &&
    url.pathname.endsWith("/issues")
  ) {
    const auth = req.headers.authorization;
    if (auth !== "Bearer test-github-token") {
      sendJson(res, 401, { message: "Bad credentials" });
      return;
    }
    const body = await readBody(req);
    const title = typeof body.title === "string" ? body.title : "";
    if (title.trim() === "" || title.includes("[fail]")) {
      sendJson(res, 422, { message: "Validation Failed" });
      return;
    }
    nextGithubIssueNumber += 1;
    const number = nextGithubIssueNumber;
    sendJson(res, 201, {
      html_url: `https://github.com/test/repo/issues/${number}`,
      number,
    });
    return;
  }
  // Mock mínimo do Supabase Storage para os screenshots (#1232): o upload
  // exige access token válido e o caminho na pasta do próprio usuário (RLS).
  // Bucket privado (#1465): sem rota pública; a leitura exige a chave secreta.
  const objectPrefix = `/storage/v1/object/${FEEDBACK_BUCKET}/`;
  if (url.pathname.startsWith(objectPrefix) && req.method === "GET") {
    if (!requireAdminSecret(req, res)) return;
    const stored = storageObjects.get(decodeURIComponent(url.pathname.slice(objectPrefix.length)));
    if (!stored) {
      sendError(res, 404, "not_found", "Object not found");
      return;
    }
    res.writeHead(200, {
      "content-type": stored.contentType,
      "content-length": stored.bytes.length,
    });
    res.end(stored.bytes);
    return;
  }
  const uploadPrefix = `/storage/v1/object/${FEEDBACK_BUCKET}/`;
  if (url.pathname.startsWith(uploadPrefix) && (req.method === "POST" || req.method === "PUT")) {
    const token = bearer(req);
    const user = token === null ? undefined : accessTokens.get(token);
    if (!user || !user.confirmed) {
      sendError(res, 401, "bad_jwt", "invalid JWT");
      return;
    }
    const objectPath = decodeURIComponent(url.pathname.slice(uploadPrefix.length));
    if (!objectPath.startsWith(`${user.id}/`)) {
      sendError(res, 403, "forbidden", "Object path must be inside the user's folder");
      return;
    }
    const bytes = await readRawBody(req);
    const rawType = req.headers["content-type"];
    const contentType =
      typeof rawType === "string" && rawType.trim() !== ""
        ? rawType.split(";")[0]!.trim()
        : "application/octet-stream";
    storageObjects.set(objectPath, { bytes, contentType });
    sendJson(res, 200, {
      Id: randomUUID(),
      Key: `${FEEDBACK_BUCKET}/${objectPath}`,
    });
    return;
  }
  // Rotas admin do GoTrue usadas pelos convites (#1320): criar, buscar,
  // atualizar (e-mail) e apagar usuário. Exigem a SUPABASE_SECRET_KEY; chave
  // errada/ausente recebe 401. Nada aqui é usado em produção.
  if (url.pathname === "/auth/v1/admin/users" && req.method === "POST") {
    if (!requireAdminSecret(req, res)) return;
    const body = await readBody(req);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email === "" || !email.includes("@")) {
      sendError(res, 400, "validation_failed", "A valid email is required");
      return;
    }
    if (users.has(email)) {
      sendError(
        res,
        422,
        "email_exists",
        "A user with this email address has already been registered",
      );
      return;
    }
    const user: MockUser = {
      id: randomUUID(),
      email,
      password: "",
      confirmed: body.email_confirm === true,
      metadata:
        typeof body.user_metadata === "object" && body.user_metadata !== null
          ? { ...(body.user_metadata as Record<string, unknown>) }
          : {},
      createdAt: new Date().toISOString(),
      lastSignInAt: null,
    };
    users.set(email, user);
    sendJson(res, 200, publicUser(user));
    return;
  }
  const adminUserMatch = /^\/auth\/v1\/admin\/users\/([0-9a-fA-F-]+)$/.exec(url.pathname);
  if (adminUserMatch) {
    if (!requireAdminSecret(req, res)) return;
    const userId = adminUserMatch[1]!;
    const user = findUserById(userId);
    if (req.method === "GET") {
      if (!user) {
        sendError(res, 404, "user_not_found", "User not found");
        return;
      }
      sendJson(res, 200, publicUser(user));
      return;
    }
    if (req.method === "PUT") {
      if (!user) {
        sendError(res, 404, "user_not_found", "User not found");
        return;
      }
      const body = await readBody(req);
      if (typeof body.email === "string") {
        const nextEmail = body.email.trim().toLowerCase();
        if (nextEmail !== user.email) {
          if (users.has(nextEmail)) {
            sendError(
              res,
              422,
              "email_exists",
              "A user with this email address has already been registered",
            );
            return;
          }
          users.delete(user.email);
          user.email = nextEmail;
          users.set(nextEmail, user);
        }
      }
      if (body.email_confirm === true) user.confirmed = true;
      if (typeof body.user_metadata === "object" && body.user_metadata !== null) {
        user.metadata = {
          ...user.metadata,
          ...(body.user_metadata as Record<string, unknown>),
        };
      }
      sendJson(res, 200, publicUser(user));
      return;
    }
    if (req.method === "DELETE") {
      if (!user) {
        sendError(res, 404, "user_not_found", "User not found");
        return;
      }
      users.delete(user.email);
      for (const [token, owner] of accessTokens)
        if (owner.id === user.id) accessTokens.delete(token);
      for (const [token, owner] of refreshTokens)
        if (owner.id === user.id) refreshTokens.delete(token);
      sendJson(res, 200, {});
      return;
    }
    sendError(res, 405, "method_not_allowed", "Method not allowed");
    return;
  }
  if (url.pathname === "/auth/v1/settings" && req.method === "GET") {
    sendJson(res, 200, {
      external: { email: true, phone: false, google: true, anonymous_users: false },
      disable_signup: true,
      mailer_autoconfirm: false,
    });
    return;
  }
  if (url.pathname === "/auth/v1/authorize" && req.method === "GET") {
    const provider = url.searchParams.get("provider");
    if (provider !== "google") {
      sendError(res, 400, "validation_failed", "Unsupported provider: provider is not enabled");
      return;
    }
    const redirectTo = url.searchParams.get("redirect_to") ?? "";
    let target: URL;
    try {
      target = new URL(redirectTo);
    } catch {
      sendError(res, 400, "validation_failed", "Invalid redirect_to");
      return;
    }
    // #1307: o teste pode simular o modo cadastro desligado para o Google
    // (visitante não convidado) com o cookie `mock_google_mode=signup_disabled`.
    if (/mock_google_mode=signup_disabled/.test(req.headers.cookie ?? "")) {
      target.searchParams.set("error", "access_denied");
      target.searchParams.set("error_code", "signup_disabled");
      target.searchParams.set("error_description", "Signups not allowed for this instance");
      res.writeHead(302, { location: target.toString() });
      res.end();
      return;
    }
    const loginHint = (url.searchParams.get("login_hint") ?? "").trim().toLowerCase();
    let oauthUser: MockUser | undefined;
    if (loginHint !== "") {
      // #1320: o convite pré-preenche o Google com o e-mail; o GoTrue liga a
      // identidade Google ao usuário criado pelo servidor com esse e-mail.
      const found = users.get(loginHint);
      if (!found || !found.confirmed) {
        target.searchParams.set("error", "access_denied");
        target.searchParams.set("error_code", "signup_disabled");
        target.searchParams.set("error_description", "Signups not allowed for this instance");
        res.writeHead(302, { location: target.toString() });
        res.end();
        return;
      }
      const linked: MockUser = {
        ...found,
        provider: "google",
        metadata: googleMetadataFor(found),
      };
      users.set(loginHint, linked);
      oauthUser = linked;
    } else {
      oauthUser = users.get(GOOGLE_USER.email.toLowerCase()) ?? GOOGLE_USER;
    }
    const code = `authcode-${randomUUID()}`;
    pendingOAuthCodes.set(code, {
      challenge: url.searchParams.get("code_challenge") ?? "",
      method: url.searchParams.get("code_challenge_method") ?? "",
      user: oauthUser,
    });
    target.searchParams.set("code", code);
    res.writeHead(302, { location: target.toString() });
    res.end();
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
    if (token === "supabase-down-token") {
      // #1307: simula Supabase fora do ar para uma sessão só deste teste.
      sendError(res, 503, "unavailable", "Service unavailable");
      return;
    }
    const user = token === null ? undefined : accessTokens.get(token);
    if (!user || !user.confirmed) {
      sendError(res, 401, "bad_jwt", "invalid JWT");
      return;
    }
    sendJson(res, 200, publicUser(user));
    return;
  }
  if (url.pathname === "/auth/v1/signup" && req.method === "POST") {
    // #1307: cadastro desligado (disable_signup=true), como em produção.
    signupCalls += 1;
    sendError(res, 422, "signup_disabled", "Signups not allowed for this instance");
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
    if (grant === "pkce") {
      const authCode = typeof body.auth_code === "string" ? body.auth_code : "";
      const codeVerifier = typeof body.code_verifier === "string" ? body.code_verifier : "";
      const pending = pendingOAuthCodes.get(authCode);
      if (!pending) {
        sendError(res, 400, "flow_state_not_found", "invalid flow state: auth code not found");
        return;
      }
      pendingOAuthCodes.delete(authCode);
      const expected = createHash("sha256").update(codeVerifier).digest("base64url");
      if (
        pending.method.toLowerCase() !== "s256" ||
        pending.challenge === "" ||
        pending.challenge !== expected
      ) {
        sendError(
          res,
          400,
          "flow_state_code_verifier_mismatch",
          "code challenge does not match code verifier",
        );
        return;
      }
      sendJson(res, 200, session(pending.user));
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
