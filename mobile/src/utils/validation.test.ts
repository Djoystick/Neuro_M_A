import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeLogin,
  validateClientCity,
  validateClientIndustry,
  validateClientName,
  validateClientNotes,
  validateLogin,
  validatePassword,
  validatePasswordConfirmation,
  validateProfileName,
  validateProjectName,
  validateRole,
} from "./validation";

test("login is normalized and validated", () => {
  assert.equal(normalizeLogin("  User.Name_01 "), "user.name_01");
  assert.equal(validateLogin("user.name_01"), null);
  assert.equal(validateLogin("ab"), "Логин: от 3 до 32 символов");
  assert.equal(
    validateLogin("Иван"),
    "Логин: латиница, цифры, точка, дефис или подчёркивание",
  );
});

test("password validation enforces length bounds and confirmation", () => {
  assert.equal(validatePassword(""), "Введите пароль");
  assert.equal(validatePassword("short"), "Пароль: минимум 8 символов");
  assert.equal(validatePassword("x".repeat(129)), "Пароль: максимум 128 символов");
  assert.equal(validatePassword("correct horse"), null);
  assert.equal(validatePasswordConfirmation("a", "b"), "Пароли не совпадают");
  assert.equal(validatePasswordConfirmation("a", "a"), null);
});

test("profile validation trims required name and bounds role", () => {
  assert.equal(validateProfileName("   "), "Введите имя");
  assert.equal(validateProfileName("Анна"), null);
  assert.equal(validateProfileName("x".repeat(61)), "Имя: максимум 60 символов");
  assert.equal(validateRole(""), null);
  assert.equal(validateRole("x".repeat(81)), "Сфера: максимум 80 символов");
  assert.equal(validateRole("SMM-агентство"), null);
});

test("client and project validation trims names and bounds optional fields", () => {
  assert.equal(validateClientName(" "), "Введите название клиента");
  assert.equal(validateClientName("Кофейня"), null);
  assert.equal(validateClientName("x".repeat(81)), "Название: максимум 80 символов");
  assert.equal(validateClientIndustry("x".repeat(241)), "Сфера: максимум 240 символов");
  assert.equal(validateClientIndustry("Кофейня"), null);
  assert.equal(validateClientCity("x".repeat(121)), "Город: максимум 120 символов");
  assert.equal(validateClientCity("Москва"), null);
  assert.equal(validateClientNotes("x".repeat(1001)), "Заметки: максимум 1000 символов");
  assert.equal(validateClientNotes("Важное"), null);
  assert.equal(validateProjectName(" "), "Введите название проекта");
  assert.equal(validateProjectName("Сайт"), null);
  assert.equal(
    validateProjectName("x".repeat(81)),
    "Название проекта: максимум 80 символов",
  );
});
