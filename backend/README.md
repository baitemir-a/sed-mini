# SED Mini API

Минимальный API на Node.js, TypeScript и Express. Для работы с PostgreSQL используется драйвер `pg` и параметризованные SQL-запросы. Миграции схемы хранятся в каталоге `sql`.

## Подключение PostgreSQL

Понадобится Node.js 24.12 или новее. Команды ниже выполняются из корня проекта. Для варианта с контейнером понадобится Docker Compose.

```bash
cp backend/.env.example backend/.env
node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
```

Впиши результат второй команды в `JWT_SECRET` в файле `backend/.env`.

### PostgreSQL в Docker

В `backend/.env.example` уже согласованы параметры Docker и `DATABASE_URL`. Если меняешь `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` или `POSTGRES_PORT`, обнови и `DATABASE_URL`. Если порт 5432 уже занят, укажи свободный порт, например 5433, в обоих местах.

```bash
docker compose --env-file backend/.env up -d --wait postgres
```

Docker сохраняет данные в томе `postgres_data`. Контейнер читает начальные имя базы, пользователя и пароль при первом запуске с пустым томом.

### Уже установленный PostgreSQL

Создай отдельные роль и базу. Например, подключись к PostgreSQL через `psql -U postgres -d postgres` под администратором. На Linux при локальной аутентификации через системную учётную запись можно использовать `sudo -u postgres psql`. Выполни в `psql`:

```sql
CREATE ROLE sed_mini LOGIN;
\password sed_mini
CREATE DATABASE sed_mini OWNER sed_mini;
```

Укажи адрес, порт и пароль подключения в `backend/.env`:

```dotenv
DATABASE_URL=postgresql://sed_mini:YOUR_PASSWORD@127.0.0.1:5432/sed_mini
```

Если пароль содержит специальные символы URL, например `@` или `#`, закодируй их в `DATABASE_URL` как `%40` и `%23`. При подключении к готовой базе приложению достаточно `DATABASE_URL`. Переменные `POSTGRES_*` из примера используются контейнером.

### Запуск API

```bash
npm --prefix backend ci
npm --prefix backend run db:migrate
npm --prefix backend start
```

В отдельном терминале проверь API и соединение с базой:

```bash
curl -fsS http://127.0.0.1:3001/health
```

Ожидаемый ответ — `{"status":"ok"}`. Для разработки с перезапуском при изменениях используй `npm --prefix backend run dev`. Для проверки типов запусти `npm --prefix backend run typecheck`.

## Демо-данные

После запуска локальной базы и применения миграций выполни из корня проекта:

```bash
npm --prefix backend run db:seed
```

Команда добавит 3 аккаунта и 5 проектов с разными статусами, владельцами и участниками. Общий пароль для локальных демо-аккаунтов — `sed-demo-2026`.

| Почта | Что можно проверить |
|---|---|
| `owner@sed-mini.test` | Управление четырьмя проектами и просмотр проекта «Адаптация сотрудников» |
| `member@sed-mini.test` | Управление проектом «Адаптация сотрудников» и просмотр двух проектов другого владельца |
| `viewer@sed-mini.test` | Просмотр проектов «База инструкций» и «Архив шаблонов документов» |

Повторный запуск сохраняет правки и права доступа у существующих проектов и заново создаёт удалённые демо-проекты. Если демо-почта или код нового демо-проекта уже заняты другой записью, вся операция откатывается.

## Модель данных и права

Таблица `project_members` связывает `users` и `projects`. Пользователь может состоять в нескольких проектах, а у одного проекта может быть несколько участников. Создатель получает роль `owner` и может редактировать и удалять проект, смотреть список участников, выдавать и отзывать доступ. Участник с ролью `member` может просматривать проект. Доступ проверяется по текущим данным PostgreSQL при каждом запросе. JWT действует один час и передаётся в заголовке `Authorization: Bearer <token>`.

У проекта 11 полей помимо `id`, `created_at` и `updated_at`.

| Поле | Формат |
|---|---|
| `name` | Название, обязательное |
| `code` | Уникальный код, обязательный. До 32 символов из `A–Z`, `0–9`, `_`, `-`. Начинается с буквы или цифры |
| `description` | Описание |
| `status` | `draft` по умолчанию, также `active`, `completed`, `archived` |
| `priority` | `medium` по умолчанию, также `low`, `high` |
| `start_date` | Начало в формате `YYYY-MM-DD` |
| `due_date` | Срок в формате `YYYY-MM-DD`. Если указано начало, срок должен быть таким же или более поздним |
| `budget` | Неотрицательная десятичная строка, например `"125000.00"`. До 10 цифр до точки и до 2 после |
| `currency` | Трёхбуквенный код валюты, по умолчанию `KGS` |
| `client_name` | Название клиента |
| `repository_url` | HTTP(S)-адрес репозитория |

В `PATCH` передавай только изменяемые поля. Чтобы очистить описание, дату, бюджет, название клиента или адрес репозитория, передай `null`.

## Запросы API

Swagger UI доступен по пути `/docs/` на порту API. Например, при `PORT=8000` открой `http://127.0.0.1:8000/docs/`. Спецификация OpenAPI доступна по пути `/openapi.json`.

В Swagger UI выполни `POST /auth/register` или `POST /auth/login` через **Try it out**. Скопируй `token` из ответа и вставь его в **Authorize** без префикса `Bearer`. После этого можно отправлять запросы к защищённым маршрутам из браузера.

| Метод и путь | Тело запроса или действие |
|---|---|
| `GET /health` | Проверить подключение к базе |
| `POST /auth/register` | Поля `email`, `name` и `password` → пользователь и JWT. Пароль от 8 до 128 символов |
| `POST /auth/login` | Поля `email` и `password` → пользователь и JWT |
| `GET /auth/me` | Текущий пользователь |
| `GET /projects` | Список проектов текущего пользователя |
| `POST /projects` | Создать проект. Достаточно `name` и `code` |
| `GET /projects/:id` | Получить проект |
| `PATCH /projects/:id` | Изменить поля проекта |
| `DELETE /projects/:id` | Удалить проект |
| `GET /projects/:id/members` | Список участников с их ID |
| `POST /projects/:id/members` | `{ "email": "member@example.com" }` → добавить зарегистрированного участника |
| `DELETE /projects/:id/members/:userId` | Отозвать доступ участника |

`/auth/me` и все маршруты `/projects` требуют JWT. При отсутствии нужного доступа к проекту API возвращает `404`.

### Пример

```bash
curl -sS http://127.0.0.1:3001/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"owner@example.com","name":"Owner","password":"demo-password-123"}'
```

Скопируй поле `token` из ответа в `TOKEN`:

```bash
TOKEN='вставь-свой-токен'
curl -sS http://127.0.0.1:3001/projects \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "База инструкций",
    "code": "SED-1",
    "description": "Учебный проект",
    "status": "active",
    "priority": "high",
    "start_date": "2026-12-07",
    "due_date": "2027-01-15",
    "budget": "125000.00",
    "currency": "KGS",
    "client_name": "Учебный отдел",
    "repository_url": "https://example.com/sed"
  }'
```

## PDF проектов в MinIO

Для локальной разработки MinIO запускается в Docker Compose рядом с PostgreSQL. Из корня проекта:

```bash
docker compose --env-file backend/.env up -d --build --wait postgres minio
npm --prefix backend ci
npm --prefix backend run db:migrate
npm --prefix backend start
```

При первом запуске Docker собирает образ MinIO из исходников. S3 API слушает `127.0.0.1:9000`, [консоль MinIO](http://127.0.0.1:9001) — `127.0.0.1:9001`. Настройки подключения и локальные реквизиты есть в `backend/.env.example`. Если меняешь порт API хранилища через `MINIO_PORT`, укажи тот же порт в `MINIO_ENDPOINT`. Данные MinIO хранятся в томе `minio_data`.

Бэкенд создаёт закрытый бакет `sed-mini-pdfs` при первой загрузке. PostgreSQL хранит метаданные файлов и их связь с проектом, MinIO — содержимое PDF. У проекта может быть один официальный PDF и любое количество PDF-приложений. Владелец может добавить или заменить официальный файл, добавлять и удалять приложения. Участники проекта могут скачивать его файлы через API. Лимит одного PDF — 20 МБ.

| Метод и путь | Действие |
|---|---|
| `GET /projects/:id/files` | Список PDF проекта |
| `PUT /projects/:id/files/official?filename=guide.pdf` | Загрузить или заменить официальный PDF |
| `POST /projects/:id/files/attachments?filename=appendix.pdf` | Добавить PDF-приложение |
| `GET /projects/:id/files/:fileId` | Скачать PDF |
| `DELETE /projects/:id/files/:fileId` | Удалить приложение |

Для загрузки передавай бинарное содержимое и заголовок `Content-Type: application/pdf`. Все методы требуют JWT. При замене официального файла или удалении приложения либо проекта API убирает связанные метаданные сразу и удаляет старый объект из MinIO в фоне.

## Elasticsearch для локального стенда

Из корня проекта:

```bash
docker compose --env-file backend/.env up -d --wait elasticsearch
curl -fsS 'http://127.0.0.1:9200/_cluster/health?pretty'
```

Elasticsearch работает в режиме одного узла без аутентификации. HTTP-порт доступен с хоста только через `127.0.0.1`. Если порт 9200 занят, задай `ELASTICSEARCH_PORT` в `backend/.env` и используй этот порт в запросах. Другие контейнеры этого Compose-проекта обращаются к сервису по `http://elasticsearch:9200`. Индексы сохраняются в томе `elasticsearch_data`.

По [ТЗ](../TZ.md) загрузкой PDF в индекс будет заниматься отдельный Python-сервис.
