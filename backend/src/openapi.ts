import { z } from "zod";
import { credentials, registration, uuid } from "./auth.ts";
import { fileMetadata } from "./project-files.ts";
import { createProject, memberInput, projectFields, updateProject } from "./projects.ts";

function schema(shape: z.ZodType, io: "input" | "output" = "output") {
  const { $schema, ...jsonSchema } = z.toJSONSchema(shape, { io });
  return jsonSchema;
}

function ref(name: string) {
  return { $ref: `#/components/schemas/${name}` };
}

function jsonResponse(description: string, schema: object) {
  return { description, content: { "application/json": { schema } } };
}

function jsonBody(name: string, example: object) {
  return {
    required: true,
    content: { "application/json": { schema: ref(name), example } },
  };
}

function pathId(name: string, description: string) {
  return { name, description, in: "path", required: true, schema: schema(uuid) };
}

const invalid = jsonResponse("Неверный формат или значения запроса", ref("Error"));
const unauthorized = jsonResponse("Требуется действительный JWT", ref("Error"));
const projectMissing = jsonResponse("Проект не найден или доступ закрыт", ref("Error"));
const tooLarge = jsonResponse("Тело запроса превышает 32 КБ", ref("Error"));
const projectResult = jsonResponse("Карточка проекта", ref("ProjectResult"));
const projectId = pathId("id", "ID проекта");

const profile = {
  id: uuid,
  email: z.email(),
  name: z.string(),
};
const role = z.enum(["owner", "member"]);

const fileId = pathId("fileId", "ID PDF");
const fileMissing = jsonResponse("Файл не найден или доступ закрыт", ref("Error"));
const pdfUnavailable = jsonResponse("Хранилище PDF недоступно", ref("Error"));
const pdfContent = { "application/pdf": { schema: { type: "string", format: "binary" } } };
const uploadPDF = {
  tags: ["PDF проекта"],
  description: "Доступно владельцу. Передай PDF целиком в теле запроса. Максимальный размер одного файла — 20 МБ.",
  parameters: [{
    name: "filename", in: "query", required: true,
    schema: { type: "string", maxLength: 255 }, example: "инструкция.pdf",
  }],
  requestBody: { required: true, content: pdfContent },
  responses: {
    "201": jsonResponse("PDF сохранён", ref("ProjectFileResult")),
    "400": invalid,
    "401": unauthorized,
    "404": projectMissing,
    "413": jsonResponse("Файл превышает 20 МБ", ref("Error")),
    "415": jsonResponse("Требуется PDF", ref("Error")),
    "503": pdfUnavailable,
  },
};

export const openApi = {
  openapi: "3.1.0",
  info: { title: "SED Mini API", version: "1.0.0" },
  servers: [{ url: "/" }],
  security: [{ bearerAuth: [] }],
  paths: {
    "/health": {
      get: {
        tags: ["Сервис"],
        summary: "Проверить подключение к PostgreSQL",
        security: [],
        responses: {
          "200": jsonResponse("Подключение работает", schema(z.object({ status: z.literal("ok") }))),
          "500": jsonResponse("Ошибка подключения к базе", ref("Error")),
        },
      },
    },
    "/auth/register": {
      post: {
        tags: ["Авторизация"],
        summary: "Зарегистрировать пользователя и получить JWT",
        security: [],
        requestBody: jsonBody("Registration", {
          email: "owner@example.com", name: "Owner", password: "demo-password-123",
        }),
        responses: {
          "201": jsonResponse("Пользователь создан", ref("AuthResult")),
          "400": invalid,
          "409": jsonResponse("Этот email уже зарегистрирован", ref("Error")),
          "413": tooLarge,
        },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Авторизация"],
        summary: "Войти и получить JWT",
        security: [],
        requestBody: jsonBody("Credentials", { email: "owner@example.com", password: "demo-password-123" }),
        responses: {
          "200": jsonResponse("Вход выполнен", ref("AuthResult")),
          "400": invalid,
          "401": jsonResponse("Неверный email или пароль", ref("Error")),
          "413": tooLarge,
        },
      },
    },
    "/auth/me": {
      get: {
        tags: ["Авторизация"],
        summary: "Получить профиль текущего пользователя",
        responses: {
          "200": jsonResponse("Профиль текущего пользователя", ref("ProfileResult")),
          "401": unauthorized,
        },
      },
    },
    "/projects": {
      get: {
        tags: ["Проекты"],
        summary: "Получить доступные проекты",
        responses: {
          "200": jsonResponse("Список проектов", ref("ProjectsResult")),
          "401": unauthorized,
        },
      },
      post: {
        tags: ["Проекты"],
        summary: "Создать проект",
        description: "Создатель получает роль владельца. Срок должен быть не раньше даты начала, если указаны обе даты.",
        requestBody: jsonBody("CreateProject", { name: "База инструкций", code: "SED-1", budget: "125000.00" }),
        responses: {
          "201": projectResult,
          "400": invalid,
          "401": unauthorized,
          "409": jsonResponse("Код проекта уже используется", ref("Error")),
          "413": tooLarge,
        },
      },
    },
    "/projects/{id}": {
      parameters: [projectId],
      get: {
        tags: ["Проекты"],
        summary: "Получить карточку проекта",
        responses: { "200": projectResult, "400": invalid, "401": unauthorized, "404": projectMissing },
      },
      patch: {
        tags: ["Проекты"],
        summary: "Изменить поля проекта",
        description: "Доступно владельцу. Передай только изменяемые поля. Допускающие null поля можно очистить значением null.",
        requestBody: jsonBody("UpdateProject", { status: "active", due_date: "2027-01-15" }),
        responses: {
          "200": projectResult,
          "400": invalid,
          "401": unauthorized,
          "404": projectMissing,
          "409": jsonResponse("Код проекта уже используется", ref("Error")),
          "413": tooLarge,
        },
      },
      delete: {
        tags: ["Проекты"],
        summary: "Удалить проект",
        description: "Доступно владельцу.",
        responses: {
          "204": { description: "Проект удалён" },
          "400": invalid,
          "401": unauthorized,
          "404": projectMissing,
        },
      },
    },
    "/projects/{id}/files": {
      parameters: [projectId],
      get: {
        tags: ["PDF проекта"],
        summary: "Получить список файлов проекта",
        responses: {
          "200": jsonResponse("Список PDF", ref("ProjectFilesResult")),
          "400": invalid, "401": unauthorized, "404": projectMissing,
        },
      },
    },
    "/projects/{id}/files/official": {
      parameters: [projectId],
      put: { ...uploadPDF, summary: "Загрузить или заменить официальный PDF" },
    },
    "/projects/{id}/files/attachments": {
      parameters: [projectId],
      post: { ...uploadPDF, summary: "Добавить PDF-приложение" },
    },
    "/projects/{id}/files/{fileId}": {
      parameters: [projectId, fileId],
      get: {
        tags: ["PDF проекта"],
        summary: "Скачать файл проекта",
        responses: {
          "200": { description: "Содержимое PDF", content: pdfContent },
          "400": invalid, "401": unauthorized, "404": fileMissing, "503": pdfUnavailable,
        },
      },
      delete: {
        tags: ["PDF проекта"],
        summary: "Удалить приложение",
        description: "Доступно владельцу.",
        responses: {
          "204": { description: "Приложение удалено" },
          "400": invalid, "401": unauthorized, "404": fileMissing,
        },
      },
    },
    "/projects/{id}/members": {
      parameters: [projectId],
      get: {
        tags: ["Участники"],
        summary: "Получить список участников",
        description: "Доступно владельцу.",
        responses: {
          "200": jsonResponse("Список участников с их ролями", ref("MembersResult")),
          "400": invalid,
          "401": unauthorized,
          "404": projectMissing,
        },
      },
      post: {
        tags: ["Участники"],
        summary: "Добавить участника по email",
        description: "Доступно владельцу. Пользователь должен быть зарегистрирован.",
        requestBody: jsonBody("MemberInput", { email: "member@example.com" }),
        responses: {
          "201": { description: "Участник добавлен" },
          "204": { description: "Пользователь уже имеет доступ" },
          "400": invalid,
          "401": unauthorized,
          "404": jsonResponse("Пользователь или проект не найден либо доступ закрыт", ref("Error")),
          "413": tooLarge,
        },
      },
    },
    "/projects/{id}/members/{userId}": {
      parameters: [projectId, pathId("userId", "ID участника")],
      delete: {
        tags: ["Участники"],
        summary: "Отозвать доступ участника",
        description: "Доступно владельцу.",
        responses: {
          "204": { description: "Доступ отозван" },
          "400": invalid,
          "401": unauthorized,
          "404": jsonResponse("Участник не найден или доступ закрыт", ref("Error")),
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    schemas: {
      Registration: schema(registration, "input"),
      Credentials: schema(credentials, "input"),
      CreateProject: schema(createProject, "input"),
      UpdateProject: { ...schema(updateProject, "input"), minProperties: 1 },
      MemberInput: schema(memberInput, "input"),
      User: schema(z.object({ ...profile, created_at: z.iso.datetime() })),
      Project: schema(z.object({
        id: uuid,
        ...projectFields,
        created_at: z.iso.datetime(),
        updated_at: z.iso.datetime(),
        role,
      })),
      ProjectFile: schema(fileMetadata),
      ProjectFileResult: { type: "object", required: ["file"], properties: { file: ref("ProjectFile") } },
      ProjectFilesResult: {
        type: "object",
        required: ["files"],
        properties: { files: { type: "array", items: ref("ProjectFile") } },
      },
      Member: schema(z.object({ ...profile, joined_at: z.iso.datetime(), role })),
      Error: schema(z.object({
        error: z.string(),
        details: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
      })),
      ProfileResult: { type: "object", required: ["user"], properties: { user: ref("User") } },
      AuthResult: {
        type: "object",
        required: ["user", "token"],
        properties: { user: ref("User"), token: { type: "string", description: "JWT со сроком действия один час" } },
      },
      ProjectResult: { type: "object", required: ["project"], properties: { project: ref("Project") } },
      ProjectsResult: {
        type: "object",
        required: ["projects"],
        properties: { projects: { type: "array", items: ref("Project") } },
      },
      MembersResult: {
        type: "object",
        required: ["members"],
        properties: { members: { type: "array", items: ref("Member") } },
      },
    },
  },
};
