// CLI мобильного API: активные устройства и блокировка пользователей.
// Запуск: npm run app:devices -- list [login] | revoke <deviceId> | block <login> | unblock <login>
import { listAdminUsersDevices, normalizeLogin, revokeDeviceByIdAdmin, setUserBlocked } from "../app-auth.ts";

function printUsage(): void {
  console.log("Использование:");
  console.log("  npm run app:devices -- list [login]");
  console.log("  npm run app:devices -- revoke <deviceId>");
  console.log("  npm run app:devices -- block <login>");
  console.log("  npm run app:devices -- unblock <login>");
}

function fmtTime(ms: number): string {
  return new Date(ms).toISOString();
}

const args = process.argv.slice(2);
const command = args[0];
const arg = args[1];

if (!command || command === "-h" || command === "--help") {
  printUsage();
  process.exit(command ? 0 : 2);
}

if (command === "list") {
  const users = listAdminUsersDevices(arg);
  if (arg !== undefined && users.length === 0) {
    console.log(`Пользователь не найден: ${normalizeLogin(arg)}`);
    process.exit(1);
  }
  if (users.length === 0) {
    console.log("Пользователей приложения пока нет.");
    process.exit(0);
  }
  for (const { user, devices } of users) {
    console.log(`Пользователь #${user.id} ${user.login} [${user.status}] создан ${fmtTime(user.created_at)}`);
    if (devices.length === 0) {
      console.log("  активных устройств нет");
      continue;
    }
    for (const device of devices) {
      console.log(
        `  ${device.id} | ${device.name} | ${device.platform} | создано ${fmtTime(device.created_at)} | последняя активность ${fmtTime(device.last_seen_at)}`,
      );
    }
  }
  process.exit(0);
}

if (command === "revoke") {
  if (!arg) {
    console.error("Нужен deviceId: npm run app:devices -- revoke <deviceId>");
    process.exit(2);
  }
  const ok = revokeDeviceByIdAdmin(arg);
  if (!ok) {
    console.error(`Активное устройство не найдено: ${arg}`);
    process.exit(1);
  }
  console.log(`Устройство отозвано: ${arg}`);
  process.exit(0);
}

if (command === "block" || command === "unblock") {
  if (!arg) {
    console.error(`Нужен login: npm run app:devices -- ${command} <login>`);
    process.exit(2);
  }
  const blocked = command === "block";
  const result = setUserBlocked(arg, blocked);
  if (!result.found) {
    console.error(`Пользователь не найден: ${normalizeLogin(arg)}`);
    process.exit(1);
  }
  const login = normalizeLogin(arg);
  if (blocked) {
    console.log(`Пользователь ${login} заблокирован; отозвано устройств: ${result.revokedDevices}.`);
  } else {
    console.log(`Пользователь ${login} разблокирован.`);
  }
  process.exit(0);
}

console.error(`Неизвестная команда: ${command}`);
printUsage();
process.exit(2);
