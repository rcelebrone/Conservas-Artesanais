#!/usr/bin/env node
/**
 * Seed seguro e idempotente do administrador inicial do Conservas Artesanais.
 *
 * Ordem de resolução:
 * 1. Variável `ADMIN_INITIAL_PASSWORD_HASH` (formato `scrypt$<32hex>$<128hex>`) — modo Vercel/CI.
 * 2. Arquivo local `pass.md` na raiz — lê, gera hash `scrypt`, persiste e deleta `pass.md`.
 * 3. Se nenhum dos dois existir, verifica se o admin já existe no banco (skip seguro em deploys futuros).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SCRYPT_HASH_REGEX = /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/i;

function hashPasswordScrypt(plainPassword) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto
    .scryptSync(plainPassword, salt, KEY_LENGTH, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    })
    .toString("hex");
  return `scrypt$${salt}$${derivedKey}`;
}

async function main() {
  const rawAdminEmail = (process.env.ADMIN_EMAIL ?? "")
    .replace(/\\[rn]/g, "")
    .replace(/^["']|["']$/g, "")
    .trim()
    .toLowerCase();
  const adminEmail =
    rawAdminEmail && rawAdminEmail !== "[sensitive]" && rawAdminEmail.includes("@")
      ? rawAdminEmail
      : "contato@conservasartesanais.com.br";
  const rawEnvHash = (process.env.ADMIN_INITIAL_PASSWORD_HASH ?? "")
    .replace(/\\[rn]/g, "")
    .replace(/^["']|["']$/g, "")
    .replace(/\\\$/g, "$")
    .trim();
  const envHash = rawEnvHash === "[SENSITIVE]" ? "" : rawEnvHash;
  const passFilePath = path.resolve(process.cwd(), "pass.md");

  let passwordHash = null;
  let shouldDeletePassFile = false;

  if (envHash) {
    if (!SCRYPT_HASH_REGEX.test(envHash)) {
      const parts = envHash.split("$");
      console.error(
        `❌ ADMIN_INITIAL_PASSWORD_HASH inválido (len=${envHash.length}, parts=${parts.length}, partLens=${parts.map((p) => p.length).join(",")}). Esperado: scrypt$<32hex>$<128hex> (3 partes: 6,32,128).`
      );
      process.exit(1);
    }
    passwordHash = envHash;
  } else if (fs.existsSync(passFilePath)) {
    const rawPassword = fs.readFileSync(passFilePath, "utf8").trim();
    if (!rawPassword) {
      console.error("❌ Arquivo pass.md está vazio.");
      process.exit(1);
    }
    passwordHash = hashPasswordScrypt(rawPassword);
    shouldDeletePassFile = true;
  }

  const prisma = new PrismaClient();

  try {
    await prisma.adminUser.deleteMany({
      where: { email: "[sensitive]" },
    });

    if (!passwordHash) {
      const existing = await prisma.adminUser.findUnique({
        where: { email: adminEmail },
        select: { id: true, isSuperAdmin: true, active: true },
      });
      if (existing) {
        if (!existing.isSuperAdmin || !existing.active) {
          await prisma.adminUser.update({
            where: { id: existing.id },
            data: { isSuperAdmin: true, active: true },
          });
          console.log(`✅ Admin ${adminEmail} garantido como super-admin ativo.`);
        } else {
          console.log(`ℹ️  Admin ${adminEmail} já provisionado no banco. Nenhuma alteração necessária.`);
        }
        return;
      }
      console.warn(
        `⚠️  ADMIN_INITIAL_PASSWORD_HASH e pass.md ausentes e admin ${adminEmail} ainda não existe. Defina ADMIN_INITIAL_PASSWORD_HASH na Vercel para provisionar.`
      );
      return;
    }

    await prisma.adminUser.upsert({
      where: { email: adminEmail },
      update: {
        passwordHash,
        active: true,
        isSuperAdmin: true,
        sessionVersion: { increment: 1 },
      },
      create: {
        email: adminEmail,
        name: "Administrador Conservas Artesanais",
        passwordHash,
        active: true,
        isSuperAdmin: true,
      },
    });

    if (shouldDeletePassFile && fs.existsSync(passFilePath)) {
      fs.unlinkSync(passFilePath);
      console.log(`🔒 Senha inicial aplicada a ${adminEmail} e pass.md removido com segurança.`);
    } else {
      console.log(`✅ Super-admin ${adminEmail} provisionado/atualizado via ADMIN_INITIAL_PASSWORD_HASH.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("❌ Erro ao provisionar administrador:", err instanceof Error ? err.message : err);
  process.exit(1);
});
