import { spawn, type ChildProcess } from "child_process";
import path from "path";
import fs from "fs";
import { prisma } from "../db/prisma";
import { logger } from "../utils/logger";
import { boundedListArgs, type ListPageParams } from "./listBounds";

const RELAY_DIR = path.resolve(__dirname, "../../../relay-server");
const STATE_DIR = path.join(RELAY_DIR, ".state");
const PROCESSES_FILE = path.join(STATE_DIR, "processes.json");

const runningProcesses = new Map<string, ChildProcess>();

function loadRelayState(): Record<string, any> {
  try {
    if (fs.existsSync(PROCESSES_FILE)) {
      return JSON.parse(fs.readFileSync(PROCESSES_FILE, "utf-8"));
    }
  } catch {
    return {};
  }
  return {};
}

function saveRelayState(state: Record<string, any>) {
  if (!fs.existsSync(STATE_DIR)) fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(
    PROCESSES_FILE,
    JSON.stringify(state, (key, value) => (key === "password" ? undefined : value), 2)
  );
}

function updateMediamtxConfig(cameras: Record<string, any>) {
  const baseConfigPath = path.join(RELAY_DIR, "mediamtx.base.yml");
  const configPath = path.join(RELAY_DIR, "mediamtx.yml");

  if (!fs.existsSync(baseConfigPath)) return;

  const baseConfig = fs.readFileSync(baseConfigPath, "utf-8");
  const ids = Object.keys(cameras);

  const pathsYaml = ids
    .map((id) => {
      const port = Number(cameras[id].localPort);
      return [
        `  camera_${id}:`,
        `    source: rtsp://127.0.0.1:${port}/`,
        "    sourceProtocol: tcp",
        "    sourceOnDemand: true",
      ].join("\n");
    })
    .join("\n");

  const config = baseConfig.replace("paths: {}", `paths:\n${pathsYaml || "  {}"}`);
  fs.writeFileSync(configPath, config);
}

export async function listCameras(page: ListPageParams = {}) {
  const { take, skip } = boundedListArgs(page);
  return prisma.camera.findMany({
    omit: { password: true },
    orderBy: { createdAt: "desc" },
    take,
    skip,
  });
}

export async function getCamera(id: string) {
  return prisma.camera.findUnique({ omit: { password: true }, where: { id } });
}

export async function addCamera(data: { name: string; serialNumber: string; username?: string }) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(data.serialNumber) || data.serialNumber.startsWith("-"))
    throw new Error("Invalid camera serial number");
  const existing = await prisma.camera.findFirst({
    select: { id: true },
    where: { serialNumber: data.serialNumber },
  });
  if (existing) throw new Error("Camera with this serial number already exists");

  const camera = await prisma.camera.create({
    select: { id: true },
    data: {
      name: data.name,
      serialNumber: data.serialNumber,
      username: data.username || "admin",
      status: "connecting",
    },
  });

  const updated = await prisma.camera.update({
    omit: { password: true },
    where: { id: camera.id },
    data: { streamPath: `camera_${camera.id}` },
  });

  await startRelay(camera.id, updated.serialNumber, updated.username);

  return prisma.camera.findUniqueOrThrow({ where: { id: camera.id }, omit: { password: true } });
}

export async function updateCamera(
  id: string,
  data: {
    name?: string;
    username?: string;
  }
) {
  const camera = await prisma.camera.findUnique({ omit: { password: true }, where: { id } });
  if (!camera) throw new Error("Camera not found");

  const updated = await prisma.camera.update({
    omit: { password: true },
    where: { id },
    data: {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.username !== undefined && { username: data.username }),
    },
  });

  return updated;
}

export async function removeCamera(id: string) {
  await stopRelay(id);
  await prisma.camera.delete({ where: { id } });
}

export async function getCameraStatus(id: string) {
  const camera = await prisma.camera.findUnique({ omit: { password: true }, where: { id } });
  if (!camera) throw new Error("Camera not found");

  const state = loadRelayState();
  const relayInfo = state[id];

  return {
    ...camera,
    relayActive: !!relayInfo?.pid,
    localPort: relayInfo?.localPort,
  };
}

async function startRelay(cameraId: string, serialNumber: string, username: string) {
  try {
    if (process.env.CAMERA_RELAY_ENABLED === "false" || !fs.existsSync(RELAY_DIR)) {
      await prisma.camera.update({
        where: { id: cameraId },
        data: { status: "offline", lastError: "Relay unavailable" },
      });
      return;
    }
    const state = loadRelayState();
    let localPort = 8554;
    const used = new Set(Object.values(state).map((entry) => entry.localPort));
    while (used.has(localPort)) localPort++;

    const dhP2pPath = path.join(RELAY_DIR, "dh-p2p");

    let proc: ChildProcess;
    if (fs.existsSync(dhP2pPath) || fs.existsSync(dhP2pPath + ".exe")) {
      proc = spawn(dhP2pPath, [serialNumber, "-p", `127.0.0.1:${localPort}:554`], {
        stdio: ["ignore", "pipe", "pipe"],
      });
    } else {
      logger.info(`[camera-relay] dh-p2p not found at ${dhP2pPath}, skipping relay start`);
      await prisma.camera.update({
        where: { id: cameraId },
        data: { status: "offline", lastError: "dh-p2p binary not found" },
      });
      return;
    }

    proc.stdout?.on("data", (data) => {
      logger.info(`[dh-p2p:${cameraId}] ${data.toString().trim()}`);
    });
    proc.stderr?.on("data", (data) => {
      logger.error(`[dh-p2p:${cameraId}] ERR: ${data.toString().trim()}`);
    });

    proc.on("error", () => logger.error("camera.relay.failed", { cameraId }));
    proc.on("close", async (code) => {
      if (runningProcesses.get(cameraId) !== proc) return;
      logger.info(`[dh-p2p:${cameraId}] Exited with code ${code}`);
      runningProcesses.delete(cameraId);
      await prisma.camera
        .update({
          where: { id: cameraId },
          data: {
            status: code === 0 ? "offline" : "error",
            lastError: code === 0 ? "" : `Process exited with code ${code}`,
          },
        })
        .catch(() => {});
    });

    runningProcesses.set(cameraId, proc);

    state[cameraId] = {
      serialNumber,
      username,
      pid: proc.pid,
      localPort,
      startedAt: new Date().toISOString(),
    };

    saveRelayState(state);
    updateMediamtxConfig(state);

    await prisma.camera.update({ where: { id: cameraId }, data: { status: "online" } });

    logger.info(
      `[camera-relay] Started relay for camera ${cameraId} (SN: ${serialNumber}, port: ${localPort})`
    );
  } catch (error: any) {
    logger.error(`[camera-relay] Failed to start relay for ${cameraId}: ${error.message}`);
    await prisma.camera
      .update({
        where: { id: cameraId },
        data: { status: "error", lastError: error.message },
      })
      .catch(() => {});
  }
}

async function stopRelay(cameraId: string) {
  const proc = runningProcesses.get(cameraId);
  if (proc) {
    proc.kill("SIGTERM");
    runningProcesses.delete(cameraId);
  }

  const state = loadRelayState();
  if (state[cameraId]) {
    delete state[cameraId];
    saveRelayState(state);
    updateMediamtxConfig(state);
  }
}

export async function restartAllRelays() {
  const cameras = await prisma.camera.findMany({ omit: { password: true } });
  for (const cam of cameras) {
    await startRelay(cam.id, cam.serialNumber, cam.username);
  }
}
