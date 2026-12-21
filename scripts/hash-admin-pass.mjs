#!/usr/bin/env node
/**
 * Gera o hash `scrypt` da senha contida em `pass.md` para colar na variável
 * `ADMIN_INITIAL_PASSWORD_HASH` da Vercel (ou GitHub Secrets) e deleta `pass.md`
 * automaticamente ao concluir.
 *
 * Uso:
 *   npm run admin:hash-pass
 *   npm run admin:hash-pass -- --keep   (mantém pass.md no disco, se desejar)
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;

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

function main() {
  const keepFile = process.argv.includes("--keep");
  const passFilePath = path.resolve(process.cwd(), "pass.md");

  if (!fs.existsSync(passFilePath)) {
    console.error("❌ Arquivo pass.md não encontrado na raiz do projeto.");
    process.exit(1);
  }

  const rawPassword = fs.readFileSync(passFilePath, "utf8").trim();
  if (!rawPassword) {
    console.error("❌ Arquivo pass.md está vazio.");
    process.exit(1);
  }

  const hash = hashPasswordScrypt(rawPassword);

  if (!keepFile) {
    fs.unlinkSync(passFilePath);
  }

  console.log("\n✅ Hash scrypt gerado com sucesso!");
  if (!keepFile) {
    console.log("🗑️  Arquivo pass.md deletado com segurança.\n");
  }
  console.log("Cole o valor abaixo na variável ADMIN_INITIAL_PASSWORD_HASH na Vercel:\n");
  console.log(hash);
  console.log("");
}

main();
