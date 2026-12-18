import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import pg from "pg";
import { chromium } from "playwright";

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("Alur superadmin dan lisensi merchant", { timeout: 180000 }, async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), "pos-admin-"));
  const data = join(tmp, "data");
  const dbPort = await freePort();
  const dbPassword = randomBytes(24).toString("hex");
  const password = randomBytes(24).toString("hex");
  const email = "penguji@example.test";
  const connectionString =
    "postgresql://tester:" + dbPassword + "@127.0.0.1:" + dbPort + "/postgres";
  const env = {
    ...process.env,
    DATABASE_URL: connectionString,
    COOKIE_SECURE: "false",
    REFRESH_MINUTES: "15",
    OFFLINE_MINUTES: "1440",
    ACTIVATION_TTL_MINUTES: "1440",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  const pgBin = execFileSync("pg_config", ["--bindir"], {
    encoding: "utf8",
  }).trim();
  const exec = (bin, args, extra = {}) =>
    execFileSync(bin, args, { env, stdio: ["pipe", "pipe", "pipe"], ...extra });
  let started = false,
    browser,
    server,
    db;
  t.after(async () => {
    try {
      await browser?.close();
      if (server && server.exitCode === null && !server.signalCode) {
        const stopped = new Promise((resolve) => server.once("exit", resolve));
        server.kill("SIGTERM");
        await stopped;
      }
      await db?.end();
    } finally {
      if (started)
        exec(join(pgBin, "pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"]);
      await rm(tmp, { force: true, recursive: true });
    }
  });
  await writeFile(join(tmp, "pw"), dbPassword, { mode: 0o600 });
  exec(join(pgBin, "initdb"), [
    "-D",
    data,
    "-U",
    "tester",
    "-A",
    "scram-sha-256",
    "--pwfile",
    join(tmp, "pw"),
    "--no-locale",
    "-E",
    "UTF8",
  ]);
  exec(join(pgBin, "pg_ctl"), [
    "-D",
    data,
    "-l",
    join(tmp, "pg.log"),
    "-o",
    "-h 127.0.0.1 -k '' -p " + dbPort,
    "-w",
    "start",
  ]);
  started = true;
  for (let i = 0; i < 2; i++) exec("node", ["scripts/migrate.ts"]);
  exec("node", ["scripts/create-admin.ts", email], { input: password });
  db = new pg.Pool({ connectionString });
  const port = await freePort();
  const base = "http://127.0.0.1:" + port;
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    { env, stdio: "ignore" },
  );
  for (let i = 0; i < 100; i++) {
    if ((await fetch(base + "/login").catch(() => null))?.ok) break;
    if (server.exitCode !== null)
      throw new Error("Build dahulu dengan npm run build.");
    await pause(100);
  }
  const macChrome =
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_BIN || (existsSync(macChrome) ? macChrome : undefined),
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  const btn = (name, root = page) =>
    root.getByRole("button", { name, exact: true });
  const form = (name) => page.locator("form").filter({ has: btn(name) });
  const saved = async (label) => {
    const f = form(label);
    await btn(label, f).click();
    await f.getByRole("status").waitFor();
  };
  const open = async (summary, root = page) => {
    const element = root.locator("summary").filter({ hasText: summary });
    if (!(await element.evaluate((el) => el.closest("details").open)))
      await element.click();
  };
  const create = async (name) => {
    await page.goto(base + "/clients");
    await page.getByLabel("Nama bisnis").fill(name);
    await page.getByLabel("Kontak owner").fill("owner@example.test");
    await btn("Buat klien").click();
    await page.getByRole("heading", { name, exact: true }).waitFor();
    return page.url().split("/").pop();
  };
  const subscribe = async (version, end) => {
    await open("Tetapkan atau ganti paket");
    await page
      .getByLabel("Versi paket")
      .selectOption({ label: "Usaha · v" + version });
    if (end) await page.locator("input[name=end]").fill(end);
    await btn("Tetapkan paket").click();
    await page
      .locator(".records strong")
      .filter({ hasText: "Usaha · v" + version })
      .first()
      .waitFor();
  };
  const issue = async () => {
    await btn("Terbitkan kode").click();
    const node = page.getByTestId("issued-code");
    await node.waitFor();
    const code = await node.innerText();
    await btn("Saya sudah menyalin kode").click();
    return code;
  };
  const post = (code) =>
    fetch(base + "/api/v1/merchant/activate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activation_code: code, app_version: "1.0.0" }),
    });
  const sync = (token) =>
    fetch(base + "/api/v1/merchant/entitlements", {
      headers: {
        Authorization: "Bearer " + token,
        "X-Merchant-Version": "1.1.0",
      },
    });
  let client, other, code, token, install, otherToken;
  await t.test("Login, katalog dan penerbitan paket awal", async () => {
    await page.goto(base + "/clients");
    assert.equal(new URL(page.url()).pathname, "/login");
    await page.getByLabel("Email admin").fill(email);
    await page.getByLabel("Kata sandi").fill(password);
    await btn("Masuk").click();
    await page.getByRole("heading", { name: "Ringkasan platform" }).waitFor();
    await page.goto(base + "/catalog");
    await page.getByLabel("Nama paket").fill("Usaha");
    await page.getByLabel("Kode paket").fill("usaha");
    await saved("Buat paket");
    await page.getByLabel("Cabang", { exact: true }).fill("1");
    await page.getByLabel("Pembayaran QRIS", { exact: true }).check();
    await btn("Simpan versi").click();
    await page.getByText("Riwayat versi (1)", { exact: true }).waitFor();
    assert.equal(
      (await db.query("SELECT published_at FROM plan_versions")).rows[0]
        .published_at,
      null,
    );
    await page.getByLabel("Penyimpanan").selectOption("publish");
    await btn("Simpan versi").click();
    await page.getByText("Susun versi 2", { exact: true }).waitFor();
  });
  await t.test(
    "Dua klien, aktivasi serentak dan sinkronisasi token",
    async () => {
      client = await create("Kopi Sore");
      await subscribe(1);
      code = await issue();
      const requests = await Promise.all([post(code), post(code)]);
      assert.deepEqual(requests.map((r) => r.status).sort(), [201, 400]);
      const activation = await requests.find((r) => r.status === 201).json();
      assert.equal(activation.client_id, client);
      token = activation.installation_token;
      install = activation.installation_id;
      assert.equal(activation.entitlements.limits.branches, 1);
      const response = await sync(token);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const rights = await response.json();
      assert.deepEqual(rights.features, {
        "sales.qris": true,
        "fnb.tables": false,
      });
      assert.deepEqual(rights.limits, { branches: 1, terminals: 0 });
      assert.equal(rights.plan.version, 1);
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM installations WHERE client_id=$1",
            [client],
          )
        ).rows[0].n,
        1,
      );
      other = await create("Mitra Lama");
      await subscribe(1);
      const activated = await post(await issue());
      assert.equal(activated.status, 201);
      otherToken = (await activated.json()).installation_token;
    },
  );
  await t.test(
    "Versi tetap dan penggantian paket tanpa aktivasi ulang",
    async () => {
      await page.goto(base + "/catalog");
      await open("Susun versi 2");
      await page.getByLabel("Cabang", { exact: true }).fill("3");
      await page.getByLabel("Penyimpanan").selectOption("publish");
      await btn("Simpan versi").click();
      await page.getByText("Susun versi 3", { exact: true }).waitFor();
      assert.equal((await (await sync(token)).json()).limits.branches, 1);
      await page.goto(base + "/clients/" + client);
      const end = new Date(Date.now() + 40 * 60000 + 7 * 3600000)
        .toISOString()
        .slice(0, 16);
      await subscribe(2, end);
      const rights = await (await sync(token)).json();
      assert.equal(rights.limits.branches, 3);
      assert.equal(rights.installation_id, install);
      assert.equal(rights.valid_until, new Date(end + "+07:00").toISOString());
      assert.ok(
        Date.parse(rights.refresh_after) <= Date.parse(rights.valid_until),
      );
      assert.equal((await (await sync(otherToken)).json()).limits.branches, 1);
      await assert.rejects(
        db.query(
          "UPDATE plan_feature_values SET int_value=8 WHERE int_value IS NOT NULL",
        ),
        { code: "23514" },
      );
      await assert.rejects(
        db.query(`INSERT INTO subscriptions(client_id,version_id,starts_at,created_by)
      SELECT client_id,version_id,starts_at,created_by FROM subscriptions LIMIT 1`),
        { code: "23P01" },
      );
    },
  );
  await t.test(
    "Kode kedaluwarsa dan dicabut, penangguhan dan penolakan tanpa konsumsi",
    async () => {
      const expired = await issue();
      await db.query(
        "UPDATE activation_codes SET expires_at=now()-interval '1 minute' WHERE client_id=$1 AND used_at IS NULL",
        [client],
      );
      assert.equal((await post(expired)).status, 400);
      const revoked = await issue();
      await open("Cabut kode");
      await form("Cabut kode aktivasi")
        .getByLabel("Alasan pencabutan")
        .fill("Setup dibatalkan");
      await btn("Cabut kode aktivasi").click();
      await page.getByText("Dicabut", { exact: true }).first().waitFor();
      assert.equal((await post(revoked)).status, 400);
      const waiting = await issue();
      const conflict = await post(waiting);
      assert.equal(conflict.status, 409);
      await open("Kelola status klien");
      await page.getByLabel("Alasan penangguhan").fill("Permintaan owner");
      await btn("Tangguhkan klien").click();
      await page.getByText("Ditangguhkan", { exact: true }).waitFor();
      const denied = await sync(token);
      assert.equal(denied.status, 200);
      const rights = await denied.json();
      assert.equal(rights.access_status, "suspended");
      assert.equal(rights.plan, null);
      assert.equal(rights.limits.branches, 0);
      assert.equal(rights.features["sales.qris"], false);
      assert.equal((await post(waiting)).status, 403);
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM activation_codes WHERE client_id=$1 AND used_at IS NOT NULL",
            [client],
          )
        ).rows[0].n,
        1,
      );
    },
  );
  await t.test(
    "Pindah server dengan ID bisnis tetap, token lama tetap dicabut",
    async () => {
      await open("Cabut instalasi");
      await form("Cabut instalasi aktif")
        .getByLabel("Alasan pencabutan")
        .fill("Pindah server");
      page.once("dialog", (d) => d.accept());
      await btn("Cabut instalasi aktif").click();
      await page.getByText("Instalasi dicabut", { exact: true }).waitFor();
      await open("Kelola status klien");
      await btn("Aktifkan kembali").click();
      await page
        .getByText("Klien diaktifkan kembali", { exact: true })
        .waitFor();
      assert.equal((await sync(token)).status, 401);
      const res = await post(await issue());
      assert.equal(res.status, 201);
      const replacement = await res.json();
      assert.equal(replacement.client_id, client);
      assert.notEqual(replacement.installation_id, install);
      token = replacement.installation_token;
      assert.equal((await sync(token)).status, 200);
      await page.reload();
      await page.getByText(install, { exact: true }).waitFor();
      await page
        .getByText(replacement.installation_id, { exact: true })
        .waitFor();
      // Move just the active period into the past without touching the archived period.
      await db.query(
        "UPDATE subscriptions SET ends_at=clock_timestamp() WHERE client_id=$1 AND ends_at>now()",
        [client],
      );
      const expired = await (await sync(token)).json();
      assert.equal(expired.access_status, "expired");
      assert.equal(expired.plan, null);
      assert.equal(expired.limits.branches, 0);
      assert.ok(Date.parse(expired.valid_until) <= Date.now());
      await open("Kelola status klien");
      page.once("dialog", (d) => d.accept());
      await btn("Arsipkan klien").click();
      await page.getByText("Diarsipkan", { exact: true }).waitFor();
      assert.equal(
        (await (await sync(token)).json()).access_status,
        "archived",
      );
      const audit = (
        await db.query("SELECT * FROM audit_logs WHERE client_id=$1", [client])
      ).rows;
      assert.ok(
        audit.some(
          (l) =>
            l.metadata.reason === "Pindah server" && l.target_id === install,
        ),
      );
      assert.ok(!JSON.stringify(audit).match(/act_|ins_|Bearer /));
      assert.equal((await sync("invalid")).status, 401);
    },
  );
  await t.test(
    "Hak default, akhir offline, arsip paket dan jadwal bersamaan",
    async () => {
      await page.goto(base + "/catalog");
      await page.getByLabel("Key stabil").fill("limits.staff");
      await page.getByLabel("Nama fitur").fill("Pegawai");
      await page.getByLabel("Deskripsi").fill("Kuota pegawai bisnis");
      await page.getByLabel("Tipe nilai").selectOption("integer");
      await saved("Simpan fitur");
      const rights = await (await sync(otherToken)).json();
      assert.equal(rights.limits.staff, 0);
      const seen = (
        await db.query(
          "SELECT last_seen_at,app_version FROM installations WHERE client_id=$1",
          [other],
        )
      ).rows[0];
      assert.equal(seen.app_version, "1.1.0");
      assert.equal(
        Date.parse(rights.refresh_after) - seen.last_seen_at.getTime(),
        15 * 60000,
      );
      assert.equal(
        Date.parse(rights.valid_until) - seen.last_seen_at.getTime(),
        24 * 3600000,
      );
      await open("Arsipkan paket");
      page.once("dialog", (d) => d.accept());
      await btn("Arsipkan paket").click();
      await page.getByText("Diarsipkan", { exact: true }).waitFor();
      assert.equal((await (await sync(otherToken)).json()).limits.branches, 1);
      await page.goto(base + "/clients/" + other);
      await open("Ubah kontak");
      await form("Simpan kontak")
        .getByLabel("Kontak owner")
        .fill("owner-baru@example.test");
      await saved("Simpan kontak");
      // Simulate a business with a future-only period while retaining its valid token.
      await db.query(
        "UPDATE subscriptions SET starts_at=now()+interval '2 days' WHERE client_id=$1",
        [other],
      );
      const future = await (await sync(otherToken)).json();
      assert.equal(future.access_status, "no_subscription");
      assert.equal(future.plan, null);
      // Both independent database connections attempt the same unused interval.
      const insert = () =>
        db.query(
          `INSERT INTO subscriptions(client_id,version_id,starts_at,ends_at,created_by)
      SELECT client_id,version_id,current_date,current_date+1,created_by FROM subscriptions WHERE client_id=$1 LIMIT 1`,
          [other],
        );
      const contenders = await Promise.allSettled([insert(), insert()]);
      assert.equal(
        contenders.filter((x) => x.status === "fulfilled").length,
        1,
      );
      assert.equal(
        contenders.find((x) => x.status === "rejected").reason.code,
        "23P01",
      );
    },
  );
  await t.test("Pembatasan percobaan dan logout", async () => {
    let response;
    for (let i = 0; i < 121; i++) {
      response = await post("invalid");
      if (response.status === 429) break;
      assert.equal(response.status, 400);
    }
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error.code, "RATE_LIMITED");
    assert.equal(response.headers.get("retry-after"), "60");
    await btn("Keluar").click();
    await page.waitForURL("**/login");
    await page.goto(base + "/catalog");
    assert.equal(new URL(page.url()).pathname, "/login");
  });
});
