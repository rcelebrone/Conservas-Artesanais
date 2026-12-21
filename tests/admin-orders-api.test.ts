import { describe, it, expect, vi, beforeEach } from "vitest";
import { clearRateLimitStore } from "@/lib/rate-limit";

const mockGetAdminSession = vi.hoisted(() => vi.fn());
const mockCreateInPersonOrder = vi.hoisted(() => vi.fn());
const mockCompleteOrderInPersonByAdmin = vi.hoisted(() => vi.fn());

vi.mock("@/lib/admin-auth", () => ({
  getAdminSession: mockGetAdminSession,
}));

vi.mock("@/services/order-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/order-service")>();
  return {
    ...actual,
    createInPersonOrder: mockCreateInPersonOrder,
    completeOrderInPersonByAdmin: mockCompleteOrderInPersonByAdmin,
  };
});

import { OrderServiceError } from "@/services/order-service";
import { POST as createInPersonPost } from "@/app/api/admin/orders/in-person/route";
import { PATCH as completeInPersonPatch } from "@/app/api/admin/orders/[id]/complete-in-person/route";

const ADMIN_SESSION = {
  sub: "adm_1",
  email: "admin@cafezen.com",
  isSuperAdmin: false,
  sv: 1,
};

function makeJsonRequest(
  url: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = {}
) {
  return new Request(url, {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("API Admin de Venda Presencial", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRateLimitStore();
  });

  describe("POST /api/admin/orders/in-person", () => {
    it("bloqueia origem cross-site com 403", async () => {
      const req = makeJsonRequest(
        "http://localhost:3000/api/admin/orders/in-person",
        "POST",
        { customerEmail: "a@b.com", items: [{ productId: "cof_1", quantity: 1 }] },
        { origin: "https://evil.example.com" }
      );
      const res = await createInPersonPost(req);
      expect(res.status).toBe(403);
    });

    it("retorna 401 quando admin não está autenticado", async () => {
      mockGetAdminSession.mockResolvedValue(null);
      const req = makeJsonRequest(
        "http://localhost:3000/api/admin/orders/in-person",
        "POST",
        { customerEmail: "a@b.com", items: [{ productId: "cof_1", quantity: 1 }] }
      );
      const res = await createInPersonPost(req);
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toContain("no-store");
    });

    it("retorna 400 para payload inválido ou campos desconhecidos (.strict)", async () => {
      mockGetAdminSession.mockResolvedValue(ADMIN_SESSION);
      const req = makeJsonRequest(
        "http://localhost:3000/api/admin/orders/in-person",
        "POST",
        {
          customerEmail: "a@b.com",
          items: [{ productId: "cof_1", quantity: 1 }],
          unexpected: "x",
        }
      );
      const res = await createInPersonPost(req);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toContain("no-store");
    });

    it("retorna 201 com order e emailSent no caminho feliz", async () => {
      mockGetAdminSession.mockResolvedValue(ADMIN_SESSION);
      mockCreateInPersonOrder.mockResolvedValue({
        order: { id: "ord_1", status: "PAID", provider: "IN_PERSON" },
        emailSent: true,
      });

      const req = makeJsonRequest(
        "http://localhost:3000/api/admin/orders/in-person",
        "POST",
        {
          customerEmail: "cliente@cafe.com",
          customerName: "João",
          items: [{ productId: "cof_1", quantity: 2 }],
        }
      );
      const res = await createInPersonPost(req);
      expect(res.status).toBe(201);
      expect(res.headers.get("cache-control")).toContain("no-store");
      const json = (await res.json()) as { order: { id: string }; emailSent: boolean };
      expect(json.order.id).toBe("ord_1");
      expect(json.emailSent).toBe(true);
    });

    it("propaga OrderServiceError (400) e erro inesperado (500)", async () => {
      mockGetAdminSession.mockResolvedValue(ADMIN_SESSION);
      mockCreateInPersonOrder.mockRejectedValueOnce(
        new OrderServiceError(400, "Café não encontrado.")
      );
      const res400 = await createInPersonPost(
        makeJsonRequest("http://localhost:3000/api/admin/orders/in-person", "POST", {
          customerEmail: "a@b.com",
          items: [{ productId: "cof_x", quantity: 1 }],
        })
      );
      expect(res400.status).toBe(400);

      mockCreateInPersonOrder.mockRejectedValueOnce(new Error("db down"));
      const res500 = await createInPersonPost(
        makeJsonRequest("http://localhost:3000/api/admin/orders/in-person", "POST", {
          customerEmail: "b@b.com",
          items: [{ productId: "cof_x", quantity: 1 }],
        })
      );
      expect(res500.status).toBe(500);
    });

    it("aplica rate limit por e-mail destinatário (429)", async () => {
      mockGetAdminSession.mockResolvedValue(ADMIN_SESSION);
      mockCreateInPersonOrder.mockResolvedValue({
        order: { id: "ord_rl", status: "PAID", provider: "IN_PERSON" },
        emailSent: true,
      });

      for (let i = 0; i < 5; i++) {
        const res = await createInPersonPost(
          makeJsonRequest("http://localhost:3000/api/admin/orders/in-person", "POST", {
            customerEmail: "spam@cafe.com",
            items: [{ productId: "cof_1", quantity: 1 }],
          })
        );
        expect(res.status).toBe(201);
      }

      const blocked = await createInPersonPost(
        makeJsonRequest("http://localhost:3000/api/admin/orders/in-person", "POST", {
          customerEmail: "spam@cafe.com",
          items: [{ productId: "cof_1", quantity: 1 }],
        })
      );
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get("retry-after")).toBeTruthy();
    });
  });

  describe("PATCH /api/admin/orders/[id]/complete-in-person", () => {
    it("bloqueia origem cross-site (403) e sessão ausente (401)", async () => {
      const res403 = await completeInPersonPatch(
        makeJsonRequest(
          "http://localhost:3000/api/admin/orders/ord_1/complete-in-person",
          "PATCH",
          undefined,
          { origin: "https://evil.example.com" }
        ),
        { params: Promise.resolve({ id: "ord_1" }) }
      );
      expect(res403.status).toBe(403);

      mockGetAdminSession.mockResolvedValue(null);
      const res401 = await completeInPersonPatch(
        makeJsonRequest(
          "http://localhost:3000/api/admin/orders/ord_1/complete-in-person",
          "PATCH"
        ),
        { params: Promise.resolve({ id: "ord_1" }) }
      );
      expect(res401.status).toBe(401);
    });

    it("retorna 400 para ID de pedido inválido", async () => {
      mockGetAdminSession.mockResolvedValue(ADMIN_SESSION);
      const res = await completeInPersonPatch(
        makeJsonRequest(
          "http://localhost:3000/api/admin/orders/bad/complete-in-person",
          "PATCH"
        ),
        { params: Promise.resolve({ id: "../evil" }) }
      );
      expect(res.status).toBe(400);
    });

    it("retorna 200 ao concluir pedido aberto presencialmente e 409 em conflito", async () => {
      mockGetAdminSession.mockResolvedValue(ADMIN_SESSION);
      mockCompleteOrderInPersonByAdmin.mockResolvedValueOnce({
        order: { id: "ord_1", status: "PAID", provider: "IN_PERSON" },
        emailSent: true,
      });

      const res200 = await completeInPersonPatch(
        makeJsonRequest(
          "http://localhost:3000/api/admin/orders/ord_1/complete-in-person",
          "PATCH"
        ),
        { params: Promise.resolve({ id: "ord_1" }) }
      );
      expect(res200.status).toBe(200);
      expect(res200.headers.get("cache-control")).toContain("no-store");

      mockCompleteOrderInPersonByAdmin.mockRejectedValueOnce(
        new OrderServiceError(409, "Este pedido já está concluído como pago.")
      );
      const res409 = await completeInPersonPatch(
        makeJsonRequest(
          "http://localhost:3000/api/admin/orders/ord_1/complete-in-person",
          "PATCH"
        ),
        { params: Promise.resolve({ id: "ord_1" }) }
      );
      expect(res409.status).toBe(409);
    });
  });
});
