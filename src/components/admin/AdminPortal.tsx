"use client";

import { useEffect, useState } from "react";
import {
  KeyRound,
  Loader2,
  LogOut,
  Package,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Truck,
  Users,
} from "lucide-react";
import { AdminProductManager } from "@/components/admin/AdminProductManager";
import { AdminOrdersManager } from "@/components/admin/AdminOrdersManager";
import { AdminShippingManager } from "@/components/admin/AdminShippingManager";
import { AdminSettingsManager } from "@/components/admin/AdminSettingsManager";
import { AdminUsersManager } from "@/components/admin/AdminUsersManager";

interface AdminPortalProps {
  initialAuthenticated: boolean;
  initialAdminId?: string | null;
  initialAdminEmail: string | null;
  initialIsSuperAdmin?: boolean;
}

type AdminTab = "products" | "orders" | "shipping" | "settings" | "users";

export function AdminPortal({
  initialAuthenticated,
  initialAdminId = null,
  initialAdminEmail,
  initialIsSuperAdmin = false,
}: AdminPortalProps) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [adminId, setAdminId] = useState<string | null>(initialAdminId);
  const [adminEmail, setAdminEmail] = useState<string | null>(initialAdminEmail);
  const [isSuperAdmin, setIsSuperAdmin] = useState(initialIsSuperAdmin);
  const [activeTab, setActiveTab] = useState<AdminTab>("orders");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [maskedEmail, setMaskedEmail] = useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [otpCode, setOtpCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!expiresAtMs) return;

    const timer = setInterval(() => {
      const diff = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(diff);
    }, 500);
    return () => clearInterval(timer);
  }, [expiresAtMs]);

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as {
        challengeToken?: string;
        expiresAt?: string;
        maskedEmail?: string;
        error?: string;
      };

      if (!res.ok || !data.challengeToken || !data.expiresAt) {
        setError(data.error ?? "Credenciais inválidas.");
        return;
      }

      const expMs = new Date(data.expiresAt).getTime();
      setPassword("");
      setChallengeToken(data.challengeToken);
      setMaskedEmail(data.maskedEmail ?? email);
      setExpiresAtMs(expMs);
      setSecondsLeft(Math.max(0, Math.ceil((expMs - Date.now()) / 1000)));
      setOtpCode("");
    } catch {
      setError("Erro de conexão ao validar credenciais.");
    } finally {
      setLoading(false);
    }
  }

  async function handleOtpSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeToken) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/auth/verify-2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken, code: otpCode }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        admin?: { id?: string; email?: string; isSuperAdmin?: boolean };
        error?: string;
      };

      if (!res.ok || !data.authenticated) {
        setError(data.error ?? "Código 2FA inválido.");
        return;
      }

      setAuthenticated(true);
      setAdminId(data.admin?.id ?? null);
      setAdminEmail(data.admin?.email ?? email);
      setIsSuperAdmin(Boolean(data.admin?.isSuperAdmin));
      setChallengeToken(null);
      setOtpCode("");
    } catch {
      setError("Erro de conexão ao validar código 2FA.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    setAuthenticated(false);
    setAdminId(null);
    setAdminEmail(null);
    setIsSuperAdmin(false);
    setChallengeToken(null);
    setPassword("");
  }

  if (!authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] px-4 py-12">
        <div className="conserva-card w-full max-w-md p-6 sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <img
              src="/images/logo.png"
              alt="Logo Conservas Artesanais"
              className="h-20 w-20 object-contain"
            />
            <h1 className="conserva-heading mt-3 text-2xl font-bold">
              Painel Administrativo
            </h1>
            <p className="mt-1 text-xs text-[#5B6470]">
              Acesso protegido com autenticação em duas etapas (2FA)
            </p>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {!challengeToken ? (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6470]">
                  E-mail administrativo
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="conserva-input"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6470]">Senha</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="conserva-input"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#031C2E] px-4 py-2.5 text-sm font-semibold text-[#FFFEFA] hover:bg-[#9C7225] disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                <span>Continuar para 2FA</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <div className="rounded-lg border border-[#E4D9C5] bg-[#FAF7F2] p-3 text-xs text-[#5B6470]">
                Enviamos um código de 6 dígitos para <strong>{maskedEmail}</strong>.
                <div className="mt-1 font-semibold text-[#031C2E]">
                  Expira em: {Math.floor(secondsLeft / 60)}:
                  {String(secondsLeft % 60).padStart(2, "0")}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6470]">
                  Código 2FA (6 dígitos)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  placeholder="000000"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  className="conserva-input text-center font-mono text-lg tracking-[0.35em]"
                />
              </div>

              <button
                type="submit"
                disabled={loading || secondsLeft === 0}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#031C2E] px-4 py-2.5 text-sm font-semibold text-[#FFFEFA] hover:bg-[#9C7225] disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                <span>Validar e Entrar</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setChallengeToken(null);
                  setOtpCode("");
                  setError(null);
                }}
                className="w-full text-xs font-medium text-[#5B6470] hover:text-[#031C2E]"
              >
                Voltar para login
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#031C2E]">
      <header className="border-b border-[#E4D9C5] bg-[#FFFEFA]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src="/images/logo.png"
              alt="Logo Conservas Artesanais"
              className="h-10 w-10 object-contain"
            />
            <div>
              <h1 className="conserva-heading text-lg font-bold">
                Conservas Artesanais — Gestão
              </h1>
              <p className="text-xs text-[#5B6470]">Conectado como {adminEmail}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("orders")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === "orders"
                  ? "bg-[#031C2E] text-[#FFFEFA]"
                  : "border border-[#E4D9C5] bg-[#FAF7F2] text-[#031C2E]"
              }`}
            >
              <Package className="h-4 w-4" />
              <span>Pedidos</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("products")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === "products"
                  ? "bg-[#031C2E] text-[#FFFEFA]"
                  : "border border-[#E4D9C5] bg-[#FAF7F2] text-[#031C2E]"
              }`}
            >
              <Sparkles className="h-4 w-4" />
              <span>Conservas</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("shipping")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === "shipping"
                  ? "bg-[#031C2E] text-[#FFFEFA]"
                  : "border border-[#E4D9C5] bg-[#FAF7F2] text-[#031C2E]"
              }`}
            >
              <Truck className="h-4 w-4" />
              <span>Frete</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === "settings"
                  ? "bg-[#031C2E] text-[#FFFEFA]"
                  : "border border-[#E4D9C5] bg-[#FAF7F2] text-[#031C2E]"
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Configurações</span>
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab("users")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  activeTab === "users"
                    ? "bg-[#031C2E] text-[#FFFEFA]"
                    : "border border-[#E4D9C5] bg-[#FAF7F2] text-[#031C2E]"
                }`}
              >
                <Users className="h-4 w-4" />
                <span>Administradores</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <LogOut className="h-4 w-4" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === "orders" && <AdminOrdersManager />}
        {activeTab === "products" && <AdminProductManager />}
        {activeTab === "shipping" && <AdminShippingManager />}
        {activeTab === "settings" && <AdminSettingsManager />}
        {activeTab === "users" && isSuperAdmin && (
          <AdminUsersManager currentAdminId={adminId} />
        )}
      </main>
    </div>
  );
}
