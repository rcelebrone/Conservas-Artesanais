import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/password";
import {
  ADMIN_OTP_TTL_MS,
  generateNumericOtpCode,
  getAdminSessionSecret,
  hashOtpCode,
  signAdminSessionToken,
  verifyAdminSessionToken,
  verifyOtpHash,
} from "@/lib/admin-auth";
import {
  extractTrustedClientIp,
  parseHttpsPublicOrigin,
  readJsonBodyWithLimit,
  resolveAppPublicBaseUrl,
  sanitizeProviderLogText,
} from "@/lib/http";
import { checkRateLimit, clearRateLimitStore } from "@/lib/rate-limit";

const mockPrisma = vi.hoisted(() => ({
  $transaction: vi.fn(),
  adminUser: {
    findUnique: vi.fn(),
  },
  adminOtpCode: {
    updateMany: vi.fn(),
    create: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
}));

const mockSendOtpEmail = vi.hoisted(() => vi.fn().mockResolvedValue({ sent: true }));

const mockCookies = vi.hoisted(() => ({
  get: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => mockCookies),
}));
vi.mock("@/lib/db", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/mailer", () => ({ sendAdminOtpEmail: mockSendOtpEmail }));

import { startAdminLoginWith2FA, verifyAdmin2FA } from "@/services/admin-auth-service";
import { POST as loginPost } from "@/app/api/admin/auth/login/route";
import { POST as verify2faPost } from "@/app/api/admin/auth/verify-2fa/route";
import { POST as logoutPost } from "@/app/api/admin/auth/logout/route";
import { GET as sessionGet } from "@/app/api/admin/auth/session/route";

const TEST_SECRET = "a9f8c7d6e5b4a392817263544536271890abcdef12345678";

describe("Security, Password & Admin 2FA (60s)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRateLimitStore();
    process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
    mockPrisma.$transaction.mockImplementation(
      async (fn: (tx: typeof mockPrisma) => Promise<unknown>) => fn(mockPrisma)
    );
  });

  it("gera hash scrypt único e valida corretamente senha certa e errada", () => {
    const hash1 = hashPassword("CafeZen#2026!");
    const hash2 = hashPassword("CafeZen#2026!");
    expect(hash1).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(hash1).not.toBe(hash2);
    expect(verifyPassword("CafeZen#2026!", hash1)).toBe(true);
    expect(verifyPassword("SenhaErrada", hash1)).toBe(false);
    expect(verifyPassword("CafeZen#2026!", "formato-invalido")).toBe(false);
  });

  it("rejeita ADMIN_SESSION_SECRET curto ou placeholder", () => {
    expect(getAdminSessionSecret({ ADMIN_SESSION_SECRET: "curto" })).toBeNull();
    expect(
      getAdminSessionSecret({
        ADMIN_SESSION_SECRET: "gere-um-segredo-forte-com-openssl-rand-base64-32",
      })
    ).toBeNull();
    expect(getAdminSessionSecret({ ADMIN_SESSION_SECRET: TEST_SECRET })).toBe(TEST_SECRET);
  });

  it("gera OTP de 6 dígitos, valida hash e assina/verifica token de sessão com expiração", () => {
    const code = generateNumericOtpCode();
    expect(code).toMatch(/^\d{6}$/);
    const hashed = hashOtpCode(code, TEST_SECRET);
    expect(verifyOtpHash(code, hashed, TEST_SECRET)).toBe(true);
    expect(verifyOtpHash("000000", hashed, TEST_SECRET)).toBe(false);
    expect(verifyOtpHash("abc", hashed, TEST_SECRET)).toBe(false);

    const now = 1_700_000_000_000;
    const token = signAdminSessionToken(
      { sub: "adm_1", email: "rcelebrone@gmail.com", sv: 1 },
      TEST_SECRET,
      now
    );
    const decoded = verifyAdminSessionToken(token, TEST_SECRET, now + 1000);
    expect(decoded?.email).toBe("rcelebrone@gmail.com");
    expect(decoded?.sv).toBe(1);

    // Expirado após 9 horas
    expect(verifyAdminSessionToken(token, TEST_SECRET, now + 9 * 3600 * 1000)).toBeNull();
    // Tampering rejeitado
    expect(verifyAdminSessionToken(`${token}x`, TEST_SECRET, now + 1000)).toBeNull();
  });

  it("executa fluxo completo de login + envio de 2FA (expira em 60s) + verificação", async () => {
    const pwdHash = hashPassword("MinhaSenhaForte");
    mockPrisma.adminUser.findUnique.mockResolvedValue({
      id: "adm_1",
      email: "rcelebrone@gmail.com",
      name: "Admin Principal",
      passwordHash: pwdHash,
      active: true,
      isSuperAdmin: true,
      sessionVersion: 1,
    });
    mockPrisma.adminOtpCode.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.adminOtpCode.create.mockResolvedValue({ id: "otp_1" });

    const now = 1_700_000_000_000;
    const start = await startAdminLoginWith2FA({
      email: "rcelebrone@gmail.com",
      password: "MinhaSenhaForte",
      nowMs: now,
    });

    expect(start.challengeToken.length).toBeGreaterThan(20);
    expect(start.maskedEmail).toBe("rc***@gmail.com");
    expect(new Date(start.expiresAt).getTime()).toBe(now + ADMIN_OTP_TTL_MS);
    expect(mockSendOtpEmail).toHaveBeenCalledTimes(1);

    const sentCode = mockSendOtpEmail.mock.calls[0][1] as string;
    const createdCall = mockPrisma.adminOtpCode.create.mock.calls[0][0].data;

    // 1. Código válido dentro de 60s (consumo atômico updateMany)
    mockPrisma.adminOtpCode.findUnique.mockResolvedValue({
      id: "otp_1",
      adminUserId: "adm_1",
      challengeToken: start.challengeToken,
      codeHash: createdCall.codeHash,
      attempts: 0,
      expiresAt: new Date(now + ADMIN_OTP_TTL_MS),
      usedAt: null,
      adminUser: {
        id: "adm_1",
        email: "rcelebrone@gmail.com",
        name: "Admin Principal",
        active: true,
        isSuperAdmin: true,
        sessionVersion: 1,
      },
    });
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 1 });

    const verified = await verifyAdmin2FA({
      challengeToken: start.challengeToken,
      code: sentCode,
      nowMs: now + 30_000,
    });
    expect(verified.admin.email).toBe("rcelebrone@gmail.com");
    expect(verified.admin.isSuperAdmin).toBe(true);
    expect(verified.sessionToken).toContain(".");

    // 1b. Corrida TOCTOU (segunda requisição concorrente encontra count=0 e é bloqueada)
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      verifyAdmin2FA({
        challengeToken: start.challengeToken,
        code: sentCode,
        nowMs: now + 31_000,
      })
    ).rejects.toThrow(/já utilizado/i);

    // 2. Código expirado após 61s
    mockPrisma.adminOtpCode.update.mockResolvedValueOnce({});
    await expect(
      verifyAdmin2FA({
        challengeToken: start.challengeToken,
        code: sentCode,
        nowMs: now + 61_000,
      })
    ).rejects.toThrow(/expirado/i);
  });

  it("rejeita login com senha incorreta e incrementa tentativas no 2FA errado", async () => {
    const pwdHash = hashPassword("SenhaCorreta");
    mockPrisma.adminUser.findUnique.mockResolvedValue({
      id: "adm_1",
      email: "rcelebrone@gmail.com",
      passwordHash: pwdHash,
      active: true,
      isSuperAdmin: true,
      sessionVersion: 1,
    });

    await expect(
      startAdminLoginWith2FA({ email: "rcelebrone@gmail.com", password: "errada" })
    ).rejects.toThrow(/Credenciais inválidas/);

    mockPrisma.adminOtpCode.findUnique.mockResolvedValue({
      id: "otp_2",
      adminUserId: "adm_1",
      challengeToken: "tok_1234567890123456",
      codeHash: hashOtpCode("123456", TEST_SECRET),
      attempts: 0,
      expiresAt: new Date(Date.now() + 30_000),
      usedAt: null,
      adminUser: {
        id: "adm_1",
        email: "rcelebrone@gmail.com",
        active: true,
        isSuperAdmin: true,
        sessionVersion: 1,
      },
    });
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(
      verifyAdmin2FA({ challengeToken: "tok_1234567890123456", code: "654321" })
    ).rejects.toThrow(/incorreto/i);
    expect(mockPrisma.adminOtpCode.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "otp_2", usedAt: null }),
        data: { attempts: { increment: 1 } },
      })
    );

    // Máximo de tentativas excedido -> 429
    mockPrisma.adminOtpCode.findUnique.mockResolvedValueOnce({
      id: "otp_3",
      adminUserId: "adm_1",
      challengeToken: "tok_max_1234567890123",
      codeHash: hashOtpCode("123456", TEST_SECRET),
      attempts: 5,
      expiresAt: new Date(Date.now() + 30_000),
      usedAt: null,
      adminUser: {
        id: "adm_1",
        email: "rcelebrone@gmail.com",
        active: true,
        isSuperAdmin: true,
        sessionVersion: 1,
      },
    });
    await expect(
      verifyAdmin2FA({ challengeToken: "tok_max_1234567890123", code: "123456" })
    ).rejects.toThrow(/Limite de tentativas/i);

    // Sem ADMIN_SESSION_SECRET -> 503
    const prevSecret = process.env.ADMIN_SESSION_SECRET;
    process.env.ADMIN_SESSION_SECRET = "";
    await expect(
      startAdminLoginWith2FA({ email: "rcelebrone@gmail.com", password: "x" })
    ).rejects.toThrow(/não configurado/i);
    await expect(
      verifyAdmin2FA({ challengeToken: "tok_max_1234567890123", code: "123456" })
    ).rejects.toThrow(/não configurado/i);
    process.env.ADMIN_SESSION_SECRET = prevSecret;
  });

  it("valida rotas HTTP /api/admin/auth/login, verify-2fa e logout", async () => {
    const badCtReq = new Request("http://localhost:3000/api/admin/auth/login", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    });
    const res415 = await loginPost(badCtReq);
    expect(res415.status).toBe(415);

    const bad2faReq = new Request("http://localhost:3000/api/admin/auth/verify-2fa", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeToken: "curto", code: "abc" }),
    });
    const res400 = await verify2faPost(bad2faReq);
    expect(res400.status).toBe(400);

    const logoutRes = await logoutPost();
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get("set-cookie")).toContain("cafezen_admin_session=");

    // Login happy path + verify-2fa happy path via HTTP
    const pwdHash = hashPassword("SenhaHttp#2026");
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce({
      id: "adm_http",
      email: "rcelebrone@gmail.com",
      name: "Admin HTTP",
      passwordHash: pwdHash,
      active: true,
      isSuperAdmin: true,
      sessionVersion: 1,
    });
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 0 });
    mockPrisma.adminOtpCode.create.mockResolvedValueOnce({ id: "otp_http" });

    const okLoginRes = await loginPost(
      new Request("http://localhost:3000/api/admin/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "rcelebrone@gmail.com",
          password: "SenhaHttp#2026",
        }),
      })
    );
    expect(okLoginRes.status).toBe(200);
    const loginBody = (await okLoginRes.json()) as { challengeToken: string };
    const sentCode = mockSendOtpEmail.mock.calls.at(-1)?.[1] as string;

    mockPrisma.adminOtpCode.findUnique.mockResolvedValueOnce({
      id: "otp_http",
      adminUserId: "adm_http",
      challengeToken: loginBody.challengeToken,
      codeHash: hashOtpCode(sentCode, TEST_SECRET),
      attempts: 0,
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
      adminUser: {
        id: "adm_http",
        email: "rcelebrone@gmail.com",
        name: "Admin HTTP",
        active: true,
        isSuperAdmin: true,
        sessionVersion: 1,
      },
    });
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 1 });
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce({
      id: "adm_http",
      email: "rcelebrone@gmail.com",
      name: "Admin HTTP",
      active: true,
      isSuperAdmin: true,
      sessionVersion: 1,
    });

    const ok2faRes = await verify2faPost(
      new Request("http://localhost:3000/api/admin/auth/verify-2fa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          challengeToken: loginBody.challengeToken,
          code: sentCode,
        }),
      })
    );
    expect(ok2faRes.status).toBe(200);
    expect(ok2faRes.headers.get("set-cookie")).toContain("HttpOnly");

    // Login 401 + 2FA 401 via HTTP
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(null);
    const badLoginRes = await loginPost(
      new Request("http://localhost:3000/api/admin/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "naoexiste@example.com", password: "123" }),
      })
    );
    expect(badLoginRes.status).toBe(401);

    mockPrisma.adminOtpCode.findUnique.mockResolvedValueOnce(null);
    const badOtpRes = await verify2faPost(
      new Request("http://localhost:3000/api/admin/auth/verify-2fa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          challengeToken: "challenge_inexistente_12345",
          code: "123456",
        }),
      })
    );
    expect(badOtpRes.status).toBe(401);

    // Session GET unauthenticated & authenticated
    mockCookies.get.mockReturnValueOnce(undefined);
    const unauthSession = await sessionGet();
    expect(await unauthSession.json()).toEqual({ authenticated: false });

    const validCookie = signAdminSessionToken(
      { sub: "adm_http", email: "rcelebrone@gmail.com", sv: 1 },
      TEST_SECRET
    );
    mockCookies.get.mockReturnValueOnce({ value: validCookie });
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce({
      id: "adm_http",
      email: "rcelebrone@gmail.com",
      name: "Admin HTTP",
      active: true,
      isSuperAdmin: true,
      sessionVersion: 1,
    });
    const authSession = await sessionGet();
    expect(await authSession.json()).toEqual({
      authenticated: true,
      admin: {
        id: "adm_http",
        email: "rcelebrone@gmail.com",
        name: "Admin HTTP",
        isSuperAdmin: true,
      },
    });
  });

  it("protege utilitários HTTP (limite de payload, HTTPS origin, log hygiene e rate limit)", async () => {
    expect(parseHttpsPublicOrigin("https://cafezen.rcelebrone.com/path")).toBe(
      "https://cafezen.rcelebrone.com"
    );
    expect(parseHttpsPublicOrigin("http://inseguro.com")).toBeNull();
    expect(parseHttpsPublicOrigin("https://user:pass@evil.com")).toBeNull();

    expect(
      resolveAppPublicBaseUrl(new Request("https://loja.local/api/orders"), {})
    ).toBe("https://loja.local");

    expect(
      extractTrustedClientIp(
        new Request("https://loja.local", {
          headers: { "x-vercel-forwarded-for": "1.2.3.4, 5.6.7.8" },
        })
      )
    ).toBe("1.2.3.4");
    expect(
      extractTrustedClientIp(
        new Request("https://loja.local", { headers: { "x-real-ip": "9.9.9.9" } })
      )
    ).toBe("9.9.9.9");
    expect(
      extractTrustedClientIp(
        new Request("https://loja.local", { headers: { "x-forwarded-for": "8.8.8.8" } })
      )
    ).toBe("8.8.8.8");
    expect(extractTrustedClientIp(new Request("https://loja.local"))).toBe("unknown");

    const invalidJsonRes = await readJsonBodyWithLimit(
      new Request("https://loja.local", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad-json",
      }),
      1024,
      { requireJsonContentType: true }
    );
    expect(invalidJsonRes.ok).toBe(false);

    const bigReq = new Request("https://loja.local", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(200) }),
    });
    const limitRes = await readJsonBodyWithLimit(bigReq, 50, {
      requireJsonContentType: true,
    });
    expect(limitRes.ok).toBe(false);

    const sanitized = sanitizeProviderLogText(
      "Erro para rcelebrone@gmail.com com Bearer secret123 e APP_USR-12345"
    );
    expect(sanitized).toContain("[REDACTED_EMAIL]");
    expect(sanitized).toContain("Bearer ***");
    expect(sanitized).toContain("[REDACTED_TOKEN]");

    const r1 = checkRateLimit("k1", 2, 1000, 100);
    const r2 = checkRateLimit("k1", 2, 1000, 200);
    const r3 = checkRateLimit("k1", 2, 1000, 300);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
  });

  it("guardrail determinístico: todos os módulos server-only em src/lib/ estão bloqueados no eslint.config.mjs", () => {
    const eslintSource = fs.readFileSync(
      path.resolve(process.cwd(), "eslint.config.mjs"),
      "utf8"
    );
    const serverOnlyModules = [
      "db",
      "admin-auth",
      "user-auth",
      "password",
      "mailer",
      "mercadopago",
      "melhor-envio",
    ];

    for (const mod of serverOnlyModules) {
      expect(eslintSource).toContain(`"@/lib/${mod}"`);
      expect(eslintSource).toContain(`"../**/lib/${mod}"`);
    }
  });

  it("guardrail determinístico (OM-REV-2): todas as rotas mutáveis /api/admin/** validam assertSameOriginMutation", () => {
    const adminApiDir = path.resolve(process.cwd(), "src/app/api/admin");
    const routeFiles: string[] = [];

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "auth") continue;
          walk(full);
        } else if (entry.name === "route.ts") {
          routeFiles.push(full);
        }
      }
    }

    walk(adminApiDir);
    expect(routeFiles.length).toBeGreaterThanOrEqual(7);

    for (const file of routeFiles) {
      const src = fs.readFileSync(file, "utf8");
      const hasMutation = /export\s+async\s+function\s+(POST|PUT|PATCH|DELETE)\b/.test(src);
      if (hasMutation) {
        expect(src, `Falta assertSameOriginMutation em ${file}`).toContain(
          "assertSameOriginMutation"
        );
      }
    }
  });

  it("guardrail determinístico (OM-SEC-1): check-env.mjs valida APP_PUBLIC_URL HTTPS e obrigatoriedade em produção", () => {
    const scriptPath = path.resolve(process.cwd(), "scripts/check-env.mjs");

    expect(() =>
      execFileSync(process.execPath, [scriptPath], {
        env: {
          NODE_ENV: "development",
          APP_PUBLIC_URL: "http://inseguro.local",
        },
        stdio: "pipe",
      })
    ).toThrow();

    const okOut = execFileSync(process.execPath, [scriptPath], {
      env: {
        NODE_ENV: "production",
        ADMIN_SESSION_SECRET: TEST_SECRET,
        APP_PUBLIC_URL: "https://cafezen.rcelebrone.com",
      },
      encoding: "utf8",
    });
    expect(okOut).toContain("check:env aprovado");
  });
});
