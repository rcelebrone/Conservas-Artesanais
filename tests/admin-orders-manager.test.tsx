import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminOrdersManager } from "@/components/admin/AdminOrdersManager";
import type { PublicOrderDTO } from "@/services/order-service";

const MOCK_COFFEES = [
  { id: "cof_1", name: "Catuaí Amarelo", priceCents: 6500, active: true },
  { id: "cof_2", name: "Bourbon Rosa", priceCents: 8000, active: false },
];

const OPEN_ORDER: PublicOrderDTO = {
  id: "ord_open123",
  accessToken: "tok_open",
  status: "PENDING_PAYMENT",
  provider: "MERCADO_PAGO",
  customerName: "Lucas Online",
  customerEmail: "lucas@cafe.com",
  customerWhatsapp: "11999998888",
  shippingCep: "12940000",
  shippingAddress: "Rua das Flores, 10",
  shippingNeighborhood: "Centro",
  shippingCity: "Atibaia",
  shippingUf: "SP",
  subtotalCents: 6500,
  shippingCents: 2000,
  shippingCarrier: "Correios",
  shippingService: "PAC",
  shippingDeliveryDays: 5,
  totalCents: 8500,
  qrCode: "000201",
  qrCodeBase64: null,
  ticketUrl: null,
  pixExpiresAt: null,
  paidAt: null,
  createdAt: "2026-12-17T12:00:00.000Z",
  items: [
    {
      id: "it_1",
      productId: "cof_1",
      productName: "Catuaí Amarelo",
      unitPriceCents: 6500,
      quantity: 1,
    },
  ],
};

const IN_PERSON_PAID_ORDER: PublicOrderDTO = {
  id: "ord_pres456",
  accessToken: "tok_pres",
  status: "PAID",
  provider: "IN_PERSON",
  customerName: "Maria Presencial",
  customerEmail: "maria@cafe.com",
  customerWhatsapp: "",
  shippingCep: "",
  shippingAddress: "Entrega Presencial",
  shippingNeighborhood: "",
  shippingCity: "",
  shippingUf: "",
  subtotalCents: 13000,
  shippingCents: 0,
  shippingCarrier: null,
  shippingService: "Entrega Presencial",
  shippingDeliveryDays: 0,
  totalCents: 13000,
  qrCode: null,
  qrCodeBase64: null,
  ticketUrl: null,
  pixExpiresAt: null,
  paidAt: "2026-12-17T13:00:00.000Z",
  createdAt: "2026-12-17T13:00:00.000Z",
  items: [
    {
      id: "it_2",
      productId: "cof_1",
      productName: "Catuaí Amarelo",
      unitPriceCents: 6500,
      quantity: 2,
    },
  ],
};

describe("AdminOrdersManager — UI de Venda Presencial", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("exibe badge 'Pago Presencialmente', omite ações irrelevantes em pedido presencial e exibe botão de concluir em pedido aberto", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/orders") {
        return new Response(
          JSON.stringify({ orders: [OPEN_ORDER, IN_PERSON_PAID_ORDER] }),
          { status: 200 }
        );
      }
      if (url === "/api/admin/products") {
        return new Response(JSON.stringify({ coffees: MOCK_COFFEES }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    render(<AdminOrdersManager />);

    await waitFor(() => {
      expect(screen.getByText("Pago Presencialmente")).toBeTruthy();
    });

    expect(screen.getByText("Entrega Presencial")).toBeTruthy();
    expect(screen.getAllByText("Concluir Presencialmente")).toHaveLength(1);
    expect(screen.getAllByText("Cancelar")).toHaveLength(1);
  });

  it("permite abrir o formulário, adicionar café e registrar venda presencial manual", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/orders" && (!init || init.method === "GET")) {
        return new Response(JSON.stringify({ orders: [] }), { status: 200 });
      }
      if (url === "/api/admin/products") {
        return new Response(JSON.stringify({ coffees: MOCK_COFFEES }), { status: 200 });
      }
      if (url === "/api/admin/orders/in-person" && init?.method === "POST") {
        return new Response(
          JSON.stringify({ order: IN_PERSON_PAID_ORDER, emailSent: true }),
          { status: 201 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    render(<AdminOrdersManager />);

    await waitFor(() => {
      expect(screen.getByText("Registrar Venda Presencial")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("Registrar Venda Presencial"));

    await waitFor(() => {
      expect(screen.getByLabelText("Conserva 1")).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("E-mail do cliente *"), {
      target: { value: "maria@cafe.com" },
    });
    fireEvent.change(screen.getByLabelText("Nome do cliente (opcional)"), {
      target: { value: "Maria Presencial" },
    });

    // Adiciona uma segunda conserva
    fireEvent.click(screen.getByText("Adicionar conserva"));
    fireEvent.change(screen.getByLabelText("Conserva 2"), {
      target: { value: "cof_2" },
    });
    fireEvent.change(screen.getByLabelText("Quantidade 2"), {
      target: { value: "2" },
    });

    fireEvent.click(screen.getByText("Confirmar Venda Presencial"));

    await waitFor(() => {
      expect(
        screen.getByText("Venda presencial registrada com sucesso! E-mail enviado ao cliente.")
      ).toBeTruthy();
    });

    const postCall = fetchMock.mock.calls.find(
      ([url, init]) => url === "/api/admin/orders/in-person" && init?.method === "POST"
    );
    expect(postCall).toBeTruthy();
    const sentBody = JSON.parse(String(postCall?.[1]?.body)) as {
      customerEmail: string;
      customerName: string;
      items: Array<{ productId: string; quantity: number }>;
    };
    expect(sentBody).toEqual({
      customerEmail: "maria@cafe.com",
      customerName: "Maria Presencial",
      items: [
        { productId: "cof_1", quantity: 1 },
        { productId: "cof_2", quantity: 2 },
      ],
    });
  });

  it("permite concluir pedido aberto presencialmente e exibe aviso se e-mail falhar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/orders") {
        return new Response(JSON.stringify({ orders: [OPEN_ORDER] }), { status: 200 });
      }
      if (url === "/api/admin/products") {
        return new Response(JSON.stringify({ coffees: MOCK_COFFEES }), { status: 200 });
      }
      if (
        url === "/api/admin/orders/ord_open123/complete-in-person" &&
        init?.method === "PATCH"
      ) {
        return new Response(
          JSON.stringify({
            order: { ...OPEN_ORDER, status: "PAID", provider: "IN_PERSON" },
            emailSent: false,
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    render(<AdminOrdersManager />);

    await waitFor(() => {
      expect(screen.getByText("Concluir Presencialmente")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("Concluir Presencialmente"));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Pedido concluído presencialmente! Aviso: não foi possível enviar o e-mail de confirmação ao cliente."
        )
      ).toBeTruthy();
    });

    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          url === "/api/admin/orders/ord_open123/complete-in-person" && init?.method === "PATCH"
      )
    ).toBe(true);
  });
});
