import crypto from "node:crypto";
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  generateTemporaryPassword,
  hashPassword,
  verifyPassword,
} from "@/lib/password";
import {
  getAdminSession,
  requireSuperAdminSession,
  signAdminSessionToken,
  verifyAdminSessionToken,
  hashOtpCode,
} from "@/lib/admin-auth";
import { assertSameOriginMutation, sanitizeProviderLogText } from "@/lib/http";
import { clearRateLimitStore } from "@/lib/rate-limit";

const mockPrisma = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $executeRaw: vi.fn(),
  adminUser: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    count: vi.fn(),
  },
  adminOtpCode: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

const mockSendTemporaryPasswordEmail = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ sent: true })
);
const mockSendOtpEmail = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ sent: true })
);
const mockCookies = vi.hoisted(() => ({
  get: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => mockCookies),
}));
vi.mock("@/lib/db", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/mailer", () => ({
  sendAdminTemporaryPasswordEmail: mockSendTemporaryPasswordEmail,
  sendAdminOtpEmail: mockSendOtpEmail,
}));

import {
  AdminUsersError,
  createAdminUser,
  listAdminUsers,
  resetAdminUserPassword,
  setAdminUserActive,
} from "@/services/admin-users-service";
import { startAdminLoginWith2FA, verifyAdmin2FA } from "@/services/admin-auth-service";
import { GET as usersGet, POST as usersPost } from "@/app/api/admin/users/route";
import { PATCH as userPatch } from "@/app/api/admin/users/[id]/route";
import { AdminPortal } from "@/components/admin/AdminPortal";
import { AdminUsersManager } from "@/components/admin/AdminUsersManager";

const TEST_SECRET = "a9f8c7d6e5b4a392817263544536271890abcdef12345678";

const SUPER_ADMIN_ROW = {
  id: "adm_super",
  email: "super@cafezen.com",
  name: "Super Admin",
  active: true,
  isSuperAdmin: true,
  sessionVersion: 1,
  createdAt: new Date("2026-11-25T10:00:00.000Z"),
  updatedAt: new Date("2026-11-25T10:00:00.000Z"),
};

const REGULAR_ADMIN_ROW = {
  id: "adm_regular",
  email: "operador@cafezen.com",
  name: "Operador Zen",
  active: true,
  isSuperAdmin: false,
  sessionVersion: 1,
  createdAt: new Date("2026-11-28T10:00:00.000Z"),
  updatedAt: new Date("2026-11-28T10:00:00.000Z"),
};

function setSessionCookieFor(admin: typeof SUPER_ADMIN_ROW, svOverride?: number) {
  const token = signAdminSessionToken(
    {
      sub: admin.id,
      email: admin.email,
      sv: svOverride ?? admin.sessionVersion,
    },
    TEST_SECRET
  );
  mockCookies.get.mockReturnValue({ value: token });
  mockPrisma.adminUser.findUnique.mockResolvedValueOnce({
    id: admin.id,
    email: admin.email,
    name: admin.name,
    active: admin.active,
    isSuperAdmin: admin.isSuperAdmin,
    sessionVersion: admin.sessionVersion,
  });
}

describe("Task 005 — Módulo de Gestão de Usuários Admin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRateLimitStore();
    process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
    mockPrisma.$executeRaw.mockResolvedValue(1);
    mockPrisma.$transaction.mockImplementation(
      async (fn: (tx: typeof mockPrisma) => Promise<unknown>) => fn(mockPrisma)
    );
  });

  it("gera senha temporária forte com entropia alta e sem caracteres HTML perigosos (TM-04, TM-06)", () => {
    const p1 = generateTemporaryPassword();
    const p2 = generateTemporaryPassword(20);
    const pNan = generateTemporaryPassword(Number.NaN);
    expect(p1.length).toBe(16);
    expect(p2.length).toBe(20);
    expect(pNan.length).toBe(16);
    expect(p1).not.toBe(p2);
    expect(p1).toMatch(/[A-Z]/);
    expect(p1).toMatch(/[a-z]/);
    expect(p1).toMatch(/[0-9]/);
    expect(p1).toMatch(/[!@#$%*\-_=+?]/);
    expect(p1).not.toMatch(/[<>&"']/);

    // Log sanitization redige hashes scrypt
    const hash = hashPassword(p1);
    expect(sanitizeProviderLogText(`falha com ${hash}`)).toContain("[REDACTED_HASH]");
  });

  it("rejeita tokens legados sem sv ou com sv <= 0 (com assinatura HMAC válida) e revoga sessão imediatamente (TM-01, TM-03)", async () => {
    const signRawPayload = (obj: Record<string, unknown>) => {
      const encoded = Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
      const sig = crypto
        .createHmac("sha256", TEST_SECRET)
        .update(encoded)
        .digest("base64url");
      return `${encoded}.${sig}`;
    };

    // Token legado assinado corretamente, porém sem campo sv -> rejeitado
    const legacyToken = signRawPayload({
      sub: "adm_1",
      email: "a@b.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    expect(verifyAdminSessionToken(legacyToken, TEST_SECRET)).toBeNull();

    // Token assinado corretamente com sv = 0 -> rejeitado
    const zeroSvToken = signRawPayload({
      sub: "adm_1",
      email: "a@b.com",
      sv: 0,
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    expect(verifyAdminSessionToken(zeroSvToken, TEST_SECRET)).toBeNull();

    // Sessão válida mas admin desativado no banco -> null (401)
    setSessionCookieFor({ ...REGULAR_ADMIN_ROW, active: false });
    expect(await getAdminSession()).toBeNull();

    // Sessão válida mas sessionVersion mudou no banco (reset de senha) -> null (401)
    setSessionCookieFor({ ...REGULAR_ADMIN_ROW, sessionVersion: 2 }, 1);
    expect(await getAdminSession()).toBeNull();

    // Admin comum ativo -> 403 em requireSuperAdminSession
    setSessionCookieFor(REGULAR_ADMIN_ROW);
    const forbidden = await requireSuperAdminSession();
    expect(forbidden).toEqual({
      ok: false,
      status: 403,
      error: "Acesso restrito ao administrador principal.",
    });

    // Super-admin ativo -> ok
    setSessionCookieFor(SUPER_ADMIN_ROW);
    const allowed = await requireSuperAdminSession();
    expect(allowed.ok).toBe(true);
  });

  it("bloqueia login e 2FA de administrador desativado sem revelar existência da conta (CA-4, TM-07)", async () => {
    const pwdHash = hashPassword("SenhaValida#2026");
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce({
      ...REGULAR_ADMIN_ROW,
      passwordHash: pwdHash,
      active: false,
    });

    await expect(
      startAdminLoginWith2FA({
        email: REGULAR_ADMIN_ROW.email,
        password: "SenhaValida#2026",
      })
    ).rejects.toThrow("Credenciais inválidas.");
    expect(mockSendOtpEmail).not.toHaveBeenCalled();

    // Admin desativado durante a janela de 60s do OTP
    mockPrisma.adminOtpCode.findUnique.mockResolvedValueOnce({
      id: "otp_inativo",
      adminUserId: REGULAR_ADMIN_ROW.id,
      challengeToken: "tok_1234567890123456",
      codeHash: hashOtpCode("123456", TEST_SECRET),
      attempts: 0,
      expiresAt: new Date(Date.now() + 30_000),
      usedAt: null,
      adminUser: { ...REGULAR_ADMIN_ROW, active: false },
    });

    await expect(
      verifyAdmin2FA({
        challengeToken: "tok_1234567890123456",
        code: "123456",
      })
    ).rejects.toThrow(/inválido ou já utilizado/i);
  });

  it("valida assertSameOriginMutation contra requisições cross-site e origem divergente (TM-10)", () => {
    const crossSite = assertSameOriginMutation(
      new Request("https://cafezen.com/api/admin/users", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      })
    );
    expect(crossSite?.status).toBe(403);

    const wrongOrigin = assertSameOriginMutation(
      new Request("https://cafezen.com/api/admin/users", {
        method: "POST",
        headers: { origin: "https://evil.example.com" },
      }),
      { APP_PUBLIC_URL: "https://cafezen.com" }
    );
    expect(wrongOrigin?.status).toBe(403);

    const sameOrigin = assertSameOriginMutation(
      new Request("https://cafezen.com/api/admin/users", {
        method: "POST",
        headers: { origin: "https://cafezen.com", "sec-fetch-site": "same-origin" },
      }),
      { APP_PUBLIC_URL: "https://cafezen.com" }
    );
    expect(sameOrigin).toBeNull();
  });

  it("lista, cria admin com senha temporária enviada por e-mail e rejeita duplicado ou falha SMTP (CA-1, CA-2, CA-3, CA-7)", async () => {
    mockPrisma.adminUser.findMany.mockResolvedValueOnce([
      SUPER_ADMIN_ROW,
      REGULAR_ADMIN_ROW,
    ]);
    const list = await listAdminUsers();
    expect(list).toHaveLength(2);
    expect("passwordHash" in list[0]!).toBe(false);

    // Criação com sucesso
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(null);
    mockPrisma.adminUser.create.mockResolvedValueOnce({
      id: "adm_new",
      email: "maria@cafezen.com",
      name: "Maria",
      active: true,
      isSuperAdmin: false,
      createdAt: new Date("2026-11-30T10:00:00.000Z"),
      updatedAt: new Date("2026-11-30T10:00:00.000Z"),
    });

    const created = await createAdminUser({
      email: "  Maria@CafeZen.com ",
      name: "Maria",
      loginUrl: "https://cafezen.com/gerenciar-cafeina",
    });
    expect(created.user.email).toBe("maria@cafezen.com");
    expect(created.user.isSuperAdmin).toBe(false);
    expect(mockSendTemporaryPasswordEmail).toHaveBeenCalledTimes(1);

    // Verifica que a senha enviada bate com o hash scrypt salvo no banco
    const sentTempPass = mockSendTemporaryPasswordEmail.mock.calls[0]?.[0]
      ?.temporaryPassword as string;
    const savedHash = mockPrisma.adminUser.create.mock.calls[0]?.[0]?.data
      ?.passwordHash as string;
    expect(verifyPassword(sentTempPass, savedHash)).toBe(true);

    // Duplicado -> 409
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce({ id: "adm_new" });
    await expect(
      createAdminUser({
        email: "maria@cafezen.com",
        loginUrl: "https://cafezen.com/gerenciar-cafeina",
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    // Falha SMTP -> 502 (rollback transacional)
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(null);
    mockPrisma.adminUser.create.mockResolvedValueOnce({
      id: "adm_fail",
      email: "falha@cafezen.com",
      name: null,
      active: true,
      isSuperAdmin: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockSendTemporaryPasswordEmail.mockRejectedValueOnce(new Error("SMTP timeout"));
    await expect(
      createAdminUser({
        email: "falha@cafezen.com",
        loginUrl: "https://cafezen.com/gerenciar-cafeina",
      })
    ).rejects.toMatchObject({ statusCode: 502 });
  });

  it("desativa/reativa admin, incrementa sessionVersion, invalida OTPs e bloqueia auto-desativação ou super-admin (CA-4, CA-5, TM-08)", async () => {
    // Auto-desativação -> 400
    await expect(
      setAdminUserActive({
        actorId: SUPER_ADMIN_ROW.id,
        targetId: SUPER_ADMIN_ROW.id,
        active: false,
      })
    ).rejects.toBeInstanceOf(AdminUsersError);

    // Super-admin alvo -> 400
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(SUPER_ADMIN_ROW);
    await expect(
      setAdminUserActive({
        actorId: "outro_super",
        targetId: SUPER_ADMIN_ROW.id,
        active: false,
      })
    ).rejects.toMatchObject({ statusCode: 400 });

    // Inexistente -> 404
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(null);
    await expect(
      setAdminUserActive({
        actorId: SUPER_ADMIN_ROW.id,
        targetId: "adm_inexistente",
        active: false,
      })
    ).rejects.toMatchObject({ statusCode: 404 });

    // Desativação válida de admin comum
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(REGULAR_ADMIN_ROW);
    mockPrisma.adminUser.count.mockResolvedValueOnce(1);
    mockPrisma.adminUser.update.mockResolvedValueOnce({
      ...REGULAR_ADMIN_ROW,
      active: false,
    });
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 1 });

    const deactivated = await setAdminUserActive({
      actorId: SUPER_ADMIN_ROW.id,
      targetId: REGULAR_ADMIN_ROW.id,
      active: false,
    });
    expect(deactivated.active).toBe(false);
    expect(mockPrisma.adminUser.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          active: false,
          sessionVersion: { increment: 1 },
        }),
      })
    );
    expect(mockPrisma.adminOtpCode.updateMany).toHaveBeenCalledTimes(1);

    // Reativação válida de admin comum (active: true) -> permite novo login
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce({
      ...REGULAR_ADMIN_ROW,
      active: false,
    });
    mockPrisma.adminUser.update.mockResolvedValueOnce({
      ...REGULAR_ADMIN_ROW,
      active: true,
    });
    const reactivated = await setAdminUserActive({
      actorId: SUPER_ADMIN_ROW.id,
      targetId: REGULAR_ADMIN_ROW.id,
      active: true,
    });
    expect(reactivated.active).toBe(true);
  });

  it("redefine senha de admin comum, incrementa sessionVersion, invalida OTPs e faz rollback em erro SMTP (CA-6, CA-7)", async () => {
    // Auto-reset -> 400
    await expect(
      resetAdminUserPassword({
        actorId: SUPER_ADMIN_ROW.id,
        targetId: SUPER_ADMIN_ROW.id,
        loginUrl: "https://cafezen.com/gerenciar-cafeina",
      })
    ).rejects.toMatchObject({ statusCode: 400 });

    // Reset válido
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(REGULAR_ADMIN_ROW);
    mockPrisma.adminUser.update.mockResolvedValueOnce(REGULAR_ADMIN_ROW);
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 2 });

    const res = await resetAdminUserPassword({
      actorId: SUPER_ADMIN_ROW.id,
      targetId: REGULAR_ADMIN_ROW.id,
      loginUrl: "https://cafezen.com/gerenciar-cafeina",
    });
    expect(res.user.id).toBe(REGULAR_ADMIN_ROW.id);
    expect(mockSendTemporaryPasswordEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: REGULAR_ADMIN_ROW.email,
        mode: "reset",
      })
    );

    // Falha SMTP -> 502
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(REGULAR_ADMIN_ROW);
    mockPrisma.adminUser.update.mockResolvedValueOnce(REGULAR_ADMIN_ROW);
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 0 });
    mockSendTemporaryPasswordEmail.mockRejectedValueOnce(new Error("SMTP down"));

    await expect(
      resetAdminUserPassword({
        actorId: SUPER_ADMIN_ROW.id,
        targetId: REGULAR_ADMIN_ROW.id,
        loginUrl: "https://cafezen.com/gerenciar-cafeina",
      })
    ).rejects.toMatchObject({ statusCode: 502 });
  });

  it("valida Route Handlers HTTP /api/admin/users e /api/admin/users/[id] (CA-1..CA-8, TM-01..TM-10)", async () => {
    // 1. Sem sessão -> 401
    mockCookies.get.mockReturnValueOnce(undefined);
    const unauthGet = await usersGet(
      new Request("http://localhost:3000/api/admin/users")
    );
    expect(unauthGet.status).toBe(401);
    expect(unauthGet.headers.get("cache-control")).toBe("no-store, private");

    // 2. Admin comum -> 403 em GET, POST e PATCH (CA-8)
    setSessionCookieFor(REGULAR_ADMIN_ROW);
    const forbiddenGet = await usersGet(
      new Request("http://localhost:3000/api/admin/users")
    );
    expect(forbiddenGet.status).toBe(403);

    setSessionCookieFor(REGULAR_ADMIN_ROW);
    const forbiddenPost = await usersPost(
      new Request("http://localhost:3000/api/admin/users", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email: "outro@cafezen.com" }),
      })
    );
    expect(forbiddenPost.status).toBe(403);

    setSessionCookieFor(REGULAR_ADMIN_ROW);
    const forbiddenPatch = await userPatch(
      new Request(`http://localhost:3000/api/admin/users/${SUPER_ADMIN_ROW.id}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ action: "reset_password" }),
      }),
      { params: Promise.resolve({ id: SUPER_ADMIN_ROW.id }) }
    );
    expect(forbiddenPatch.status).toBe(403);

    // 2b. POST com e-mail inválido -> 400 (CA-3)
    setSessionCookieFor(SUPER_ADMIN_ROW);
    const invalidEmailPost = await usersPost(
      new Request("http://localhost:3000/api/admin/users", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email: "nao-e-um-email" }),
      })
    );
    expect(invalidEmailPost.status).toBe(400);

    // 3. Super-admin GET -> 200 sem passwordHash
    setSessionCookieFor(SUPER_ADMIN_ROW);
    mockPrisma.adminUser.findMany.mockResolvedValueOnce([
      SUPER_ADMIN_ROW,
      REGULAR_ADMIN_ROW,
    ]);
    const okGet = await usersGet(
      new Request("http://localhost:3000/api/admin/users")
    );
    expect(okGet.status).toBe(200);
    const getBody = (await okGet.json()) as {
      users: Array<Record<string, unknown>>;
      currentAdminId: string;
    };
    expect(getBody.users).toHaveLength(2);
    expect(getBody.currentAdminId).toBe(SUPER_ADMIN_ROW.id);
    expect(getBody.users[0]?.passwordHash).toBeUndefined();

    // 4. POST com campo extra (mass assignment isSuperAdmin) -> 400 (.strict())
    setSessionCookieFor(SUPER_ADMIN_ROW);
    const massAssignRes = await usersPost(
      new Request("http://localhost:3000/api/admin/users", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          email: "hacker@cafezen.com",
          isSuperAdmin: true,
        }),
      })
    );
    expect(massAssignRes.status).toBe(400);

    // 5. POST válido -> 201 sem expor senha na resposta
    setSessionCookieFor(SUPER_ADMIN_ROW);
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(null);
    mockPrisma.adminUser.create.mockResolvedValueOnce({
      id: "adm_http_new",
      email: "joao@cafezen.com",
      name: "João",
      active: true,
      isSuperAdmin: false,
      createdAt: new Date("2026-11-30T10:00:00.000Z"),
      updatedAt: new Date("2026-11-30T10:00:00.000Z"),
    });
    const okPost = await usersPost(
      new Request("http://localhost:3000/api/admin/users", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email: "joao@cafezen.com", name: "João" }),
      })
    );
    expect(okPost.status).toBe(201);
    const postJson = await okPost.text();
    expect(postJson).not.toContain("passwordHash");
    expect(postJson).not.toContain("temporaryPassword");

    // 6. PATCH set_active -> 200
    setSessionCookieFor(SUPER_ADMIN_ROW);
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(REGULAR_ADMIN_ROW);
    mockPrisma.adminUser.count.mockResolvedValueOnce(1);
    mockPrisma.adminUser.update.mockResolvedValueOnce({
      ...REGULAR_ADMIN_ROW,
      active: false,
    });
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 0 });
    const okPatchActive = await userPatch(
      new Request(`http://localhost:3000/api/admin/users/${REGULAR_ADMIN_ROW.id}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ action: "set_active", active: false }),
      }),
      { params: Promise.resolve({ id: REGULAR_ADMIN_ROW.id }) }
    );
    expect(okPatchActive.status).toBe(200);

    // 7. PATCH reset_password -> 200
    setSessionCookieFor(SUPER_ADMIN_ROW);
    mockPrisma.adminUser.findUnique.mockResolvedValueOnce(REGULAR_ADMIN_ROW);
    mockPrisma.adminUser.update.mockResolvedValueOnce(REGULAR_ADMIN_ROW);
    mockPrisma.adminOtpCode.updateMany.mockResolvedValueOnce({ count: 0 });
    const okPatchReset = await userPatch(
      new Request(`http://localhost:3000/api/admin/users/${REGULAR_ADMIN_ROW.id}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ action: "reset_password" }),
      }),
      { params: Promise.resolve({ id: REGULAR_ADMIN_ROW.id }) }
    );
    expect(okPatchReset.status).toBe(200);

    // 8. PATCH com ID malformado -> 400
    setSessionCookieFor(SUPER_ADMIN_ROW);
    const badIdPatch = await userPatch(
      new Request("http://localhost:3000/api/admin/users/bad$id!", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ action: "reset_password" }),
      }),
      { params: Promise.resolve({ id: "bad$id!" }) }
    );
    expect(badIdPatch.status).toBe(400);
  });

  afterEach(() => {
    cleanup();
  });

  it("exibe aba Administradores no AdminPortal somente para super-admin (CA-8)", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ orders: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    render(
      <AdminPortal
        initialAuthenticated={true}
        initialAdminId={REGULAR_ADMIN_ROW.id}
        initialAdminEmail={REGULAR_ADMIN_ROW.email}
        initialIsSuperAdmin={false}
      />
    );
    expect(screen.queryByRole("button", { name: /Administradores/i })).toBeNull();
    fetchSpy.mockRestore();
  });

  it("monta AdminPortal com aba Administradores visível para super-admin (CA-1, CA-8)", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ orders: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    render(
      <AdminPortal
        initialAuthenticated={true}
        initialAdminId={SUPER_ADMIN_ROW.id}
        initialAdminEmail={SUPER_ADMIN_ROW.email}
        initialIsSuperAdmin={true}
      />
    );
    expect(screen.getByRole("button", { name: /Administradores/i })).toBeTruthy();
    fetchSpy.mockRestore();
  });

  it("AdminUsersManager lista admins, protege conta própria/super-admin, cria, desativa e redefine senha (CA-1..CA-6)", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      // 1. GET inicial
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            currentAdminId: SUPER_ADMIN_ROW.id,
            users: [
              {
                ...SUPER_ADMIN_ROW,
                createdAt: SUPER_ADMIN_ROW.createdAt.toISOString(),
                updatedAt: SUPER_ADMIN_ROW.updatedAt.toISOString(),
              },
              {
                ...REGULAR_ADMIN_ROW,
                createdAt: REGULAR_ADMIN_ROW.createdAt.toISOString(),
                updatedAt: REGULAR_ADMIN_ROW.updatedAt.toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
      // 2. POST criação (simulando emailDeliverySkipped em ambiente local)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: {
              id: "adm_new_ui",
              email: "ana@cafezen.com",
              name: "Ana",
              active: true,
              isSuperAdmin: false,
              createdAt: "2026-11-30T10:00:00.000Z",
              updatedAt: "2026-11-30T10:00:00.000Z",
            },
            emailDeliverySkipped: true,
          }),
          { status: 201, headers: { "content-type": "application/json" } }
        )
      )
      // 3. PATCH set_active (desativar)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: {
              ...REGULAR_ADMIN_ROW,
              active: false,
              createdAt: REGULAR_ADMIN_ROW.createdAt.toISOString(),
              updatedAt: REGULAR_ADMIN_ROW.updatedAt.toISOString(),
            },
            message: "Administrador desativado e sessões revogadas.",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
      // 4. PATCH reset_password
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: {
              ...REGULAR_ADMIN_ROW,
              active: false,
              createdAt: REGULAR_ADMIN_ROW.createdAt.toISOString(),
              updatedAt: REGULAR_ADMIN_ROW.updatedAt.toISOString(),
            },
            emailDeliverySkipped: false,
            message: "Nova senha temporária gerada e enviada por e-mail.",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );

    render(<AdminUsersManager currentAdminId={SUPER_ADMIN_ROW.id} />);

    await waitFor(() => {
      expect(screen.getByText("super@cafezen.com")).toBeTruthy();
      expect(screen.getByText("operador@cafezen.com")).toBeTruthy();
    });

    // Conta própria protegida (apenas 1 botão Desativar — do admin comum)
    expect(screen.getByText("Sua conta (protegida)")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Desativar/i })).toHaveLength(1);

    // Cadastro de novo admin
    fireEvent.change(screen.getByLabelText(/E-mail/i), {
      target: { value: "ana@cafezen.com" },
    });
    fireEvent.change(screen.getByLabelText(/Nome/i), {
      target: { value: "Ana" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar e Enviar Senha/i }));

    await waitFor(() => {
      expect(screen.getByText("ana@cafezen.com")).toBeTruthy();
      expect(screen.getByRole("status").textContent).toContain("sem SMTP configurado");
    });

    // Desativar admin comum
    const deactivateButtons = screen.getAllByRole("button", { name: /Desativar/i });
    fireEvent.click(deactivateButtons[0]!);

    await waitFor(() => {
      expect(screen.getByText("Inativo")).toBeTruthy();
    });

    // Redefinir senha
    const resetButtons = screen.getAllByRole("button", { name: /Redefinir senha/i });
    fireEvent.click(resetButtons[0]!);

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("Nova senha temporária");
    });

    confirmSpy.mockRestore();
    fetchSpy.mockRestore();
  });
});
