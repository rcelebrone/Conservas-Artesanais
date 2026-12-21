"use client";

import { useCallback, useEffect, useState } from "react";
import {
  KeyRound,
  Loader2,
  RefreshCw,
  Shield,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import type { AdminUserSummary } from "@/services/admin-users-service";
import { fetchAdminJson } from "@/lib/admin-client";

interface AdminUsersListPayload {
  users?: AdminUserSummary[];
  currentAdminId?: string;
}

interface AdminUsersMutationPayload {
  user?: AdminUserSummary;
  emailDeliverySkipped?: boolean;
  message?: string;
}

interface AdminUsersManagerProps {
  currentAdminId?: string | null;
}

function formatDateBr(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AdminUsersManager({ currentAdminId }: AdminUsersManagerProps) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [resolvedCurrentId, setResolvedCurrentId] = useState<string | null>(
    currentAdminId ?? null
  );
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const applyListResult = useCallback(
    (result: Awaited<ReturnType<typeof fetchAdminJson<AdminUsersListPayload>>>) => {
      if (!result.ok) {
        setFeedback({ type: "error", text: result.error });
        return;
      }
      setUsers(result.data.users ?? []);
      if (result.data.currentAdminId) {
        setResolvedCurrentId(result.data.currentAdminId);
      }
    },
    []
  );

  const loadUsers = useCallback(async () => {
    setLoading(true);
    const result = await fetchAdminJson<AdminUsersListPayload>(
      "/api/admin/users",
      {},
      "Não foi possível carregar os administradores."
    );
    applyListResult(result);
    setLoading(false);
  }, [applyListResult]);

  useEffect(() => {
    let active = true;
    fetchAdminJson<AdminUsersListPayload>(
      "/api/admin/users",
      {},
      "Não foi possível carregar os administradores."
    )
      .then((result) => {
        if (!active) return;
        applyListResult(result);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applyListResult]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    const result = await fetchAdminJson<AdminUsersMutationPayload>(
      "/api/admin/users",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          name: name.trim() || null,
        }),
      },
      "Não foi possível cadastrar o administrador."
    );

    if (!result.ok || !result.data.user) {
      setFeedback({
        type: "error",
        text: result.ok
          ? "Não foi possível cadastrar o administrador."
          : result.error,
      });
      setSubmitting(false);
      return;
    }

    setUsers((prev) => [...prev, result.data.user!]);
    setEmail("");
    setName("");
    setFeedback({
      type: "success",
      text: result.data.emailDeliverySkipped
        ? "Administrador cadastrado (envio de e-mail ignorado neste ambiente local sem SMTP configurado)."
        : (result.data.message ??
          "Administrador cadastrado e senha temporária enviada por e-mail."),
    });
    setSubmitting(false);
  }

  async function handleToggleActive(user: AdminUserSummary) {
    const nextActive = !user.active;
    const confirmed = window.confirm(
      nextActive
        ? `Reativar o acesso do administrador ${user.email}?`
        : `Desativar o administrador ${user.email}? Todas as sessões ativas serão revogadas imediatamente.`
    );
    if (!confirmed) return;

    setBusyUserId(user.id);
    setFeedback(null);

    const result = await fetchAdminJson<AdminUsersMutationPayload>(
      `/api/admin/users/${encodeURIComponent(user.id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_active", active: nextActive }),
      },
      "Não foi possível atualizar o status do administrador."
    );

    if (!result.ok || !result.data.user) {
      setFeedback({
        type: "error",
        text: result.ok
          ? "Não foi possível atualizar o status do administrador."
          : result.error,
      });
      setBusyUserId(null);
      return;
    }

    setUsers((prev) =>
      prev.map((item) => (item.id === result.data.user!.id ? result.data.user! : item))
    );
    setFeedback({
      type: "success",
      text: result.data.message ?? "Status atualizado com sucesso.",
    });
    setBusyUserId(null);
  }

  async function handleResetPassword(user: AdminUserSummary) {
    const confirmed = window.confirm(
      `Gerar uma nova senha temporária para ${user.email} e enviar por e-mail? Sessões ativas serão encerradas imediatamente.`
    );
    if (!confirmed) return;

    setBusyUserId(user.id);
    setFeedback(null);

    const result = await fetchAdminJson<AdminUsersMutationPayload>(
      `/api/admin/users/${encodeURIComponent(user.id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_password" }),
      },
      "Não foi possível redefinir a senha."
    );

    if (!result.ok) {
      setFeedback({ type: "error", text: result.error });
      setBusyUserId(null);
      return;
    }

    if (result.data.user) {
      setUsers((prev) =>
        prev.map((item) => (item.id === result.data.user!.id ? result.data.user! : item))
      );
    }
    setFeedback({
      type: "success",
      text: result.data.emailDeliverySkipped
        ? "Senha redefinida e sessões anteriores revogadas (envio de e-mail ignorado neste ambiente local sem SMTP configurado)."
        : (result.data.message ??
          "Nova senha temporária enviada por e-mail e sessões anteriores revogadas."),
    });
    setBusyUserId(null);
  }

  return (
    <div className="space-y-6">
      <section className="conserva-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="conserva-heading flex items-center gap-2 text-base font-bold">
              <UserPlus className="h-4 w-4 text-[#92A38D]" />
              Cadastrar Novo Administrador
            </h2>
            <p className="mt-1 text-xs text-[#8B7A6C]">
              O sistema gera automaticamente uma senha temporária aleatória forte e envia
              para o e-mail informado. O acesso continua protegido por 2FA via e-mail.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleCreate}
          className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          <div>
            <label
              htmlFor="admin-user-email"
              className="mb-1 block text-xs font-semibold text-[#3C2E26]"
            >
              E-mail *
            </label>
            <input
              id="admin-user-email"
              type="email"
              required
              maxLength={160}
              placeholder="novo.admin@exemplo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="conserva-input"
            />
          </div>

          <div>
            <label
              htmlFor="admin-user-name"
              className="mb-1 block text-xs font-semibold text-[#3C2E26]"
            >
              Nome (opcional)
            </label>
            <input
              id="admin-user-name"
              type="text"
              maxLength={120}
              placeholder="Ex.: Maria Silva"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="conserva-input"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3C2E26] px-4 py-2.5 text-xs font-semibold text-[#FFFDF8] hover:bg-[#3C2E26]/90 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              <span>Cadastrar e Enviar Senha</span>
            </button>
          </div>
        </form>

        {feedback && (
          <div
            role="status"
            className={`mt-4 rounded-lg px-3.5 py-2.5 text-xs font-medium ${
              feedback.type === "success"
                ? "border border-[#CBD3C1] bg-[#92A38D]/15 text-[#3C2E26]"
                : "border border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      <section className="conserva-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#92A38D]" />
            <h2 className="conserva-heading text-base font-bold">
              Administradores Cadastrados ({users.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={loadUsers}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD3C1] bg-[#FAF5EE] px-3 py-1.5 text-xs font-semibold text-[#3C2E26] hover:bg-[#CBD3C1]/40 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs text-[#8B7A6C]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Carregando administradores...
          </div>
        ) : users.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#8B7A6C]">
            Nenhum administrador encontrado.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#CBD3C1] text-[11px] uppercase tracking-wider text-[#8B7A6C]">
                  <th className="py-2.5 pr-4">Administrador</th>
                  <th className="py-2.5 pr-4">Papel</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Criado em</th>
                  <th className="py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#CBD3C1]/60">
                {users.map((user) => {
                  const isSelf = resolvedCurrentId === user.id;
                  const isProtected = isSelf || user.isSuperAdmin;
                  const isBusy = busyUserId === user.id;

                  return (
                    <tr key={user.id} className="align-middle">
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-[#3C2E26]">
                          {user.name || user.email}
                        </div>
                        {user.name && (
                          <div className="text-[11px] text-[#8B7A6C]">{user.email}</div>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {user.isSuperAdmin ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#3C2E26] px-2.5 py-0.5 text-[11px] font-semibold text-[#FFFDF8]">
                            <Shield className="h-3 w-3" />
                            Super-admin
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-[#FAF5EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#3C2E26] ring-1 ring-[#CBD3C1]">
                            Admin
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {user.active ? (
                          <span className="inline-flex items-center rounded-full bg-[#92A38D]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#3C2E26]">
                            Ativo
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
                            Inativo
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-[#8B7A6C]">
                        {formatDateBr(user.createdAt)}
                      </td>
                      <td className="py-3 text-right">
                        {isProtected ? (
                          <span className="text-[11px] italic text-[#8B7A6C]">
                            {isSelf ? "Sua conta (protegida)" : "Conta protegida"}
                          </span>
                        ) : (
                          <div className="inline-flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleResetPassword(user)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#CBD3C1] bg-[#FFFDF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#3C2E26] hover:bg-[#FAF5EE] disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <KeyRound className="h-3 w-3" />
                              )}
                              Redefinir senha
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleActive(user)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50 ${
                                user.active
                                  ? "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                                  : "border border-[#92A38D] bg-[#92A38D]/15 text-[#3C2E26] hover:bg-[#92A38D]/25"
                              }`}
                            >
                              {user.active ? (
                                <>
                                  <UserX className="h-3 w-3" />
                                  Desativar
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3 w-3" />
                                  Reativar
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
