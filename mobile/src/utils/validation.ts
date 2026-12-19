export const LOGIN_PATTERN = /^[a-z0-9_.-]+$/;

export function normalizeLogin(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateLogin(raw: string): string | null {
  const login = normalizeLogin(raw);
  if (!login) return "Введите логин";
  if (login.length < 3 || login.length > 32) {
    return "Логин: от 3 до 32 символов";
  }
  if (!LOGIN_PATTERN.test(login)) {
    return "Логин: латиница, цифры, точка, дефис или подчёркивание";
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return "Введите пароль";
  if (password.length < 8) return "Пароль: минимум 8 символов";
  if (password.length > 128) return "Пароль: максимум 128 символов";
  return null;
}

export function validatePasswordConfirmation(
  password: string,
  confirmation: string,
): string | null {
  if (!confirmation) return "Повторите пароль";
  if (password !== confirmation) return "Пароли не совпадают";
  return null;
}

export function validateProfileName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "Введите имя";
  if (name.length > 60) return "Имя: максимум 60 символов";
  return null;
}

export function validateRole(raw: string): string | null {
  if (raw.trim().length > 80) return "Сфера: максимум 80 символов";
  return null;
}

export function validateClientName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "Введите название клиента";
  if (name.length > 80) return "Название: максимум 80 символов";
  return null;
}

export function validateClientIndustry(raw: string): string | null {
  if (raw.trim().length > 240) return "Сфера: максимум 240 символов";
  return null;
}

export function validateClientCity(raw: string): string | null {
  if (raw.trim().length > 120) return "Город: максимум 120 символов";
  return null;
}

export function validateClientNotes(raw: string): string | null {
  if (raw.trim().length > 1000) return "Заметки: максимум 1000 символов";
  return null;
}

export function validateProjectName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "Введите название проекта";
  if (name.length > 80) return "Название проекта: максимум 80 символов";
  return null;
}
